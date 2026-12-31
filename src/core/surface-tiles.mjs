import * as T from 'three';
import {newIndex,onlineSurfaces,updateOnlineIndex,visibleOnline} from './online-earth.mjs';
import {MOON} from '../astronomy/bodies.mjs';

// Same UV convention as the globe shader: longitude wraps, v=0 is south.
// Each level occupies a row range in the lookup texture, from the south.
const side=516,bytes=side*side*4,tau=2*Math.PI;
const levels=[{cols:8,row:0},{cols:16,row:4},{cols:32,row:12},{cols:80,row:28},{cols:160,row:68}];
const stride=160,tableHeight=148;
export const tileCount=profile=>profile.id==='ultra'?44:profile.id==='high'?22:0;
export const tileBudget=profile=>tileCount(profile)*bytes;
export const surfaceRoot='surfaces/v1/';

// The two highest Earth levels group 4x4 neighbouring JPEGs per request.
// Cache a few compressed blocks. Only visible 516px images go to the decoder.
async function packedImage(s,tile,decode,night=false){
  const {a,b,cols}=tile;
  const key=surfaceRoot+(night?'lights/':'earth/')+(cols*512)+'/'+(a>>2)+'-'+(b>>2)+'.bin';
  let pending=s.packs.get(key);
  if(!pending){
    pending=fetch(key).then(async response=>{
      if(!response.ok)throw Error('Earth tile request failed '+response.status);
      const blob=await response.blob();
      const offsets=new DataView(await blob.slice(0,68).arrayBuffer());
      if(offsets.getUint32(0,true)!==68||offsets.getUint32(64,true)!==blob.size)throw Error('Invalid Earth tile directory');
      return {blob,offsets};
    });
  }
  s.packs.delete(key);s.packs.set(key,pending);
  if(s.packs.size>8)s.packs.delete(s.packs.keys().next().value);
  const {blob,offsets}=await pending;
  if(!s.wanted.has(tile.id))return null;
  const offset=4*((b%4)*4+a%4);
  const start=offsets.getUint32(offset,true),end=offsets.getUint32(offset+4,true);
  if(night&&start===end)return null;
  const url=URL.createObjectURL(blob.slice(start,end,'image/jpeg'));
  try{return await decode(url,side)}
  finally{URL.revokeObjectURL(url)}
}

// Encode each neighbour's fade in four bits. The shared edge uses the
// coarser parent until both sides have their high-resolution pixels.
function updateEdges(s){
  const data=s.table.image.data;
  const fade=id=>data[id*4]?Math.round(data[id*4+1]/17):0;
  for(const [id,{tile}] of s.resident){
    if(tile.z)continue;
    const {a,b,cols}=tile;
    const west=fade(a===0?id+cols-1:id-1),east=fade(a===cols-1?id-cols+1:id+1);
    const south=b===0?15:fade(id-stride),north=b===cols/2-1?15:fade(id+stride);
    data[id*4+2]=west*16+east;
    data[id*4+3]=south*16+north;
  }
}

// Intersect a sparse screen grid with the spheroid. Both projection modes,
// the offset inspection lens, free look, axial tilt and spin use the very
// same transform as the rendered planet. No framebuffer readback is needed.
const rotation=new T.Quaternion(),ray=new T.Vector3(),eye=new T.Vector3(),point=new T.Vector3();
function visiblePages(body,camera,w,h,dpr,capacity,hits){
  const {x:cx,y:cy}=body.screen;
  const r=body.px,flat=body.flat||1,ortho=camera.isOrthographicCamera;
  const proj=camera.projectionMatrix.elements,f=h*proj[5]/2;
  rotation.copy(body.group.quaternion).invert().multiply(camera.quaternion);
  const spin=body.u.spin?.value??0,lunar=body.en==='Moon';
  const scores=new Map();
  const left=Math.max(0,cx-r*1.4),right=Math.min(w,cx+r*1.4);
  const top=Math.max(0,cy-r*1.4),bottom=Math.min(h,cy+r*1.4);
  const step=Math.max(8,Math.min(50,r/12));
  // Full-screen close-ups must sample the first and last visible pixels.
  // Otherwise a narrow strip of a tile can fall between the grid and edge.
  const nx=Math.ceil((right-left)/step),ny=Math.ceil((bottom-top)/step);
  if(nx<1||ny<1)return [];
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
    const x=left+.5+(right-left-1)*i/nx,y=top+.5+(bottom-top-1)*j/ny;
    if(ortho){
      eye.set((x-cx)/r,(cy-y)/r,2).applyQuaternion(rotation);
      ray.set(0,0,-1).applyQuaternion(rotation);
    }else{
      eye.copy(body.u.eye.value);
      ray.set((2*x/w-1+proj[8])/proj[0],(1-2*y/h+proj[9])/proj[5],-1).applyQuaternion(rotation);
    }
    eye.y/=flat;ray.y/=flat;
    ray.normalize();
    const z=-eye.dot(ray),delta=z*z+1-eye.lengthSq();
    if(delta<=0||z<0)continue;
    const mu=Math.sqrt(delta),range=z-mu;
    point.copy(eye).addScaledVector(ray,range);
    const lat=Math.asin(T.MathUtils.clamp(point.y,-1,1));
    const u=T.MathUtils.euclideanModulo(Math.atan2(point.z,-point.x)/tau-spin,1),v=lat/Math.PI+.5;
    const density=tau*dpr*(ortho?r:f/Math.max(.001,range))*Math.min(1,mu*1.6,Math.cos(lat)*1.6);
    const priority=mu/(1+((x-w*.5)/w)**2+((y-h*.5)/h)**2);
    const daylight=point.dot(body.u.sunward.value);
    // The denser polar projection fully covers this part of the opening.
    // Avoid decoding equirectangular rows hidden beneath it.
    if(body.u.iceWeight?.value===1&&r>410&&point.y<-.925)continue;
    if(hits&&(lunar||Math.abs(lat)<1.48442)&&daylight>-.05){
      // Use the same rays and rotation as the local equirectangular map.
      // Web Mercator has more pixels per kilometre away from the equator.
      const m=lunar?v:.5+Math.asinh(Math.tan(lat))/tau;
      const pixelWidth=tau*dpr*(ortho?r:f/Math.max(.001,range))*Math.cos(lat)*Math.min(1,mu*1.6);
      const rank=mu/(1+4*((x-w*.57)/w)**2+4*((y-h*.48)/h)**2);
      hits.push({u,v:m,density:lunar?density:pixelWidth,rank});
    }
    for(const {cols,row} of levels){
      if(density<cols*128||(cols>32&&body.en!=='Earth'))break;
      const a=Math.floor(u*cols),b=Math.min(cols/2-1,Math.floor(v*cols/2));
      const id=(row+b)*stride+a;
      let item=scores.get(id);
      if(!item){item={id,cols,a,b,score:0};scores.set(id,item)}
      item.score+=priority;
      if(body.en==='Earth'&&cols>=16&&daylight<.06)item.night=true;
    }
  }
  return [...scores.values()].sort((a,b)=>b.score-a.score||a.cols-b.cols).slice(0,capacity);
}

// One bounded texture array is shared by Earth, Mars and the Moon. Every slot
// has a two-pixel guard band. Only a newly decoded layer is sent to WebGL.
export function surfaceTiles(decode,uploadTurn,redraw){
  let active=null,expiry=null;
  const online=onlineSurfaces(redraw,storeImage);
  function release(keepLayers=false){
    clearTimeout(expiry);expiry=null;
    online.stop();
    if(!active)return;
    const {body,table,layers}=active;
    active.packs.clear();active.wanted.clear();
    body.u.surfaceEnabled.value=false;
    body.u.surfaceTable.value=body.u.surfaceLayers.value=null;
    if(active.onlineIndex){
      active.onlineIndex.dispose();
      body.u.onlineEnabled.value=false;body.u.onlineTable.value=null;
    }
    table.dispose();
    if(!keepLayers)layers.dispose();
    active=null;
    return layers;
  }
  function create(body,capacity,previous){
    const table=new T.DataTexture(new Uint8Array(stride*tableHeight*4),stride,tableHeight);
    const layers=previous??new T.DataArrayTexture(new Uint8Array(bytes*capacity),side,side,capacity);
    layers.magFilter=layers.minFilter=T.LinearFilter;
    body.u.surfaceTable.value=table;
    body.u.surfaceLayers.value=layers;
    return {body,table,layers,capacity,packs:new Map(),resident:new Map(),pending:new Set(),failed:new Set(),
      hits:[],remote:[],hasOnline:false,
      wanted:new Map(),lastScan:-Infinity,dirty:true};
  }
  function assign(s,tile,pixels){
    let slot=s.resident.size;
    if(slot===s.capacity){
      let oldest=Infinity,remove;
      for(const [id,item] of s.resident){
        if(!s.wanted.has(id)&&item.last<oldest){remove=id;oldest=item.last;slot=item.slot}
      }
      if(remove===undefined)return;
      if(!s.resident.get(remove).tile.z)s.table.image.data[remove*4]=0;
      s.resident.delete(remove);
    }
    if(tile.z){
      // Retain each service's native pixel grid inside the shared slot.
      const size=tile.lunar?256:512,row=size*4;
      for(let y=0;y<size;y++)s.layers.image.data.set(pixels.subarray(y*row,(y+1)*row),slot*bytes+y*side*4);
    }else s.layers.image.data.set(pixels,slot*bytes);
    s.layers.addLayerUpdate(slot);
    s.layers.needsUpdate=true;
    const now=performance.now();
    s.resident.set(tile.id,{slot,last:now,born:now,tile,weight:0});
    if(!tile.z){
      s.table.image.data[tile.id*4]=slot+1;
      s.table.image.data[tile.id*4+1]=0;
    }
    s.dirty=true;redraw();
  }
  function imageBytes(image,size){
    if(image.image.width!==size||image.image.height!==size)throw Error('Unexpected terrain tile dimensions');
    if(image.image.data)return image.image.data;
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d');
    ctx.setTransform(1,0,0,-1,0,size);
    ctx.drawImage(image.image,0,0);
    return ctx.getImageData(0,0,size,size).data;
  }
  async function storeImage(s,tile,url,relevant){
    const size=tile.lunar?256:tile.z?512:side;
    const packed=!tile.z&&tile.cols>32;
    const image=packed?await packedImage(s,tile,decode):await decode(url,size);
    try{
      if(!image||!relevant())return;
      const pixels=imageBytes(image,size);
      await uploadTurn();
      if(relevant())assign(s,tile,pixels);
    }finally{image?.dispose()}
  }
  // Keep the photographic RGB untouched. Night radiance fits in the unused
  // alpha channel of local Earth pages. Never change a remote map's alpha.
  async function fetchLights(s,tile,item){
    const {id}=tile;
    s.pending.add(id);
    const relevant=()=>active===s&&s.resident.get(id)===item&&s.wanted.get(id)?.night;
    let image;
    try{
      image=await packedImage(s,tile,decode,true);
      if(!relevant())return;
      const lights=image&&imageBytes(image,side);
      await uploadTurn();
      if(!relevant())return;
      const pixels=s.layers.image.data,start=item.slot*bytes;
      for(let j=3;j<bytes;j+=4)pixels[start+j]=lights?lights[j-3]:0;
      s.layers.addLayerUpdate(item.slot);
      s.layers.needsUpdate=true;
      item.litAt=performance.now();
      redraw();
    }catch{
      // A failed night request must not displace a valid terrain tile.
      item.unlit=true;
    }finally{
      image?.dispose();
      s.pending.delete(id);
      if(active===s)pump(s);
    }
  }
  async function fetchTile(s,tile){
    const {id,cols,a,b}=tile;
    s.pending.add(id);
    try{
      const url=surfaceRoot+s.body.en.toLowerCase()+'/'+(cols*512)+'/'+a+'-'+b+'.webp';
      await storeImage(s,tile,url,()=>active===s&&s.wanted.has(id));
    }catch(error){
      // The ordinary map remains available when a tile is missing.
      if(active===s&&!s.failed.size)console.warn('局部影像暂不可用，保留较低分辨率地表',error.message);
      s.failed.add(id);
    }finally{
      s.pending.delete(id);
      if(active===s)pump(s);
    }
  }
  function pump(s){
    for(const [id,tile] of s.wanted){
      if(tile.z)continue;
      if(s.pending.size>=(s.moving?1:3))break;
      if(s.pending.has(id)||s.failed.has(id))continue;
      const item=s.resident.get(id);
      if(!item)void fetchTile(s,tile);
      else if(tile.night&&!item.litAt&&!item.unlit)void fetchLights(s,tile,item);
    }
  }
  function update(objects,profile,camera,screen,dpr,transition,moving,focus,moon,lunarPass=false){
    const capacity=tileCount(profile);
    let body=null;
    const lunar=focus===MOON||lunarPass;
    online.select(lunar);
    if(lunar&&capacity&&!transition&&moon.group.visible&&moon.px*dpr>160)body=moon;
    if(!lunar&&capacity&&!transition)for(const i of [3,4]){
      const b=objects[i];
      // A full rotation per second makes individual tiles obsolete faster
      // than they can settle. Keep the ordinary map at such time scales.
      // The 2048-wide base already resolves a small disk. Allocate the
      // tile array near its sampling limit, retaining it further on exit
      // so a small change in render resolution cannot churn the cache.
      const threshold=active?.body===b?160:286;
      if(b.group.visible&&b.px*dpr>threshold&&b.u.spinStep.value<1/60&&(!body||b.px>body.px))body=b;
    }
    if(!body){
      online.update(null,profile,moving,false);
      if(active){
        active.body.u.surfaceEnabled.value=false;
        if(active.body.u.onlineEnabled)active.body.u.onlineEnabled.value=false;
        active.wanted.clear();active.lastScan=-Infinity;
        if(!expiry)expiry=setTimeout(release,12000);
      }
      return;
    }
    // A fresh page table cannot address any previous surface. Reuse the
    // GPU allocation, and let pending decodes expire against the old state.
    if(active&&active.body!==body){
      const reuse=active.capacity===capacity;
      const previous=release(reuse);
      active=create(body,capacity,reuse?previous:null);
    }
    if(expiry){clearTimeout(expiry);expiry=null}
    const s=active??=create(body,capacity);
    const now=performance.now();
    const inspect=(body===objects[3]||focus===MOON)&&online.enabled&&body.px*dpr>(lunar?750:4000);
    if(now-s.lastScan>(moving?130:65)||s.moving!==moving||s.w!==screen.x||s.h!==screen.y||s.inspect!==inspect){
      s.lastScan=now;s.moving=moving;
      s.w=screen.x;s.h=screen.y;
      s.inspect=inspect;
      s.hits.length=0;
      const pages=visiblePages(body,camera,screen.x,screen.y,dpr,capacity,inspect?s.hits:null);
      const remote=visibleOnline(s.hits,capacity,lunar);
      if(remote.length!==s.remote.length||remote.some((t,i)=>s.remote[i]?.id!==t.id))s.dirty=true;
      s.remote=remote;
      if(s.remote.length){
        if(!s.onlineIndex)body.u.onlineTable.value=s.onlineIndex=newIndex();
        pages.length=Math.min(pages.length,capacity-s.remote.length);
        pages.push(...s.remote);
      }
      s.wanted.clear();
      for(const tile of pages){
        s.wanted.set(tile.id,tile);
        const item=s.resident.get(tile.id);
        if(item)item.last=now;
      }
      pump(s);
    }
    body.u.surfaceEnabled.value=s.resident.size>0;
    s.hasOnline=false;
    for(const [id,item] of s.resident){
      const remote=!!item.tile.z;
      if(remote)s.hasOnline=true;
      const weight=Math.min(255,Math.floor((now-item.born)*255/(remote?300:180)));
      if(item.weight!==weight){
        item.weight=weight;s.dirty=true;
        if(!remote)s.table.image.data[id*4+1]=weight;
      }
      if(weight<255)redraw();
      // Slots use six bits (at most 44 pages). Fade in night detail with
      // the two remaining bits, independently of the colour page.
      if(item.litAt){
        const stage=Math.min(3,Math.floor((now-item.litAt)/60));
        if(item.stage!==stage){
          s.table.image.data[id*4]=item.slot+1+64*stage;
          item.stage=stage;s.dirty=true;
        }
        if(stage<3)redraw();
      }
    }
    if(s.dirty){
      updateEdges(s);s.table.needsUpdate=true;
      if(s.onlineIndex)updateOnlineIndex(s);
      s.dirty=false;
    }
    online.update(s,profile,moving,lunar||focus===3||!body.u.spinStep.value);
  }
  return {update,release};
}
