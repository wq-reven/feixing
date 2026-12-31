import * as T from 'three';
import catalogueURL from '../../assets/data/stars.bin?url';
import centerURL from '../../assets/data/galactic-center.webp?url';
import iceURL from '../../assets/data/polar-ice.webp?url';
import {loadSky} from './sky.mjs';
import {detailCache} from './texture-cache.mjs';
import {detailDecoder,detailUploader} from './detail-textures.mjs';
import {surfaceRoot,surfaceTiles,tileBudget} from './surface-tiles.mjs';
import {MOON} from '../astronomy/bodies.mjs';
import {completePluto} from '../planets/pluto.mjs';

// Eager URL imports produce a small address book. The loader below decides
// when to fetch the actual binary assets.
const originals=import.meta.glob('/assets/textures/**/*.{jpg,jpeg,png,webp}',{eager:true,query:'?url',import:'default'});
const previews=import.meta.glob('/assets/preview/base/*.webp',{eager:true,query:'?url',import:'default'});
const skyVariants=import.meta.glob('/assets/preview/sky/{768,1280}/*.webp',{eager:true,query:'?url',import:'default'});

const key=file=>file.split('/').pop().replace(/^\dk_/,'').split('.')[0];
const low=new Map(Object.entries(previews).map(([path,url])=>[key(path),url]));
// These maps only supply a scalar. Keep granules in RGBA as the moons also
// sample its green channel, and AIA in RGB for the three separate bands.
const scalarMaps=new Set(['umbra','convection','flames','polar_ice']);
const maps=new Map();
for(const [path,url] of Object.entries(originals)){
  if(path.includes('/sky/'))continue;
  maps.set((path.includes('/moons/')?'moon/':'')+key(path),url);
}
// Use a downsample of the same mosaic beneath the local high-resolution layers.
maps.set('earth_daymap',surfaceRoot+'earth/base.webp');
maps.set('mars',surfaceRoot+'mars/base.webp');
function skyURLs(side){
  return Array.from({length:6},(_,i)=>skyVariants['/assets/preview/sky/'+side+'/face'+i+'.webp']||
    originals['/assets/textures/sky/face'+i+'.webp']);
}

async function starData(){
  const res=await fetch(catalogueURL);
  if(!res.ok)throw Error('星表加载失败 '+res.status);
  return new Uint8Array(await res.arrayBuffer());
}

export async function createResources(renderer,initial,redraw){
  let profile=initial,skyGeneration=0;
  const textures={},loader=new T.TextureLoader();
  const aniso=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const decode=detailDecoder(async(url,limit,pluto)=>{
    const tex=await loader.loadAsync(url);
    const {width,height}=tex.image;
    if(width>limit||pluto){
      const surface=document.createElement('canvas');
      surface.width=Math.min(width,limit);
      surface.height=Math.max(1,Math.round(height*surface.width/width));
      const ctx=surface.getContext('2d');
      if(pluto)ctx.setTransform(1,0,0,-1,0,surface.height);
      ctx.drawImage(tex.image,0,0,surface.width,surface.height);
      if(pluto){
        const pixels=ctx.getImageData(0,0,surface.width,surface.height);
        completePluto(pixels.data,surface.width,surface.height);
        ctx.putImageData(pixels,0,0);
        tex.flipY=false;
      }
      tex.image=surface;
    }
    return tex;
  });
  async function loadTexture(name,url,limit){
    const pluto=name==='pluto';
    const tex=limit||pluto?await decode(url,Math.min(limit??512,renderer.capabilities.maxTextureSize),scalarMaps.has(name),pluto):await loader.loadAsync(url);
    tex.name=name;
    tex.anisotropy=aniso;
    if(name!=='saturn_ring_alpha'&&name!=='polar_ice')tex.wrapS=T.RepeatWrapping;
    if(name==='convection')tex.wrapT=T.RepeatWrapping;
    return tex;
  }
  const makeSky=p=>loadSky(skyURLs(p.sky),renderer,p.sky);
  const upload=detailUploader(renderer);
  textures.coreRadiance={value:null};
  async function galaxyDetail(next,current){
    if(next.sky<2304)return null;
    if(textures.coreRadiance.value)return textures.coreRadiance.value;
    let field;
    try{
      field=await decode(centerURL,Math.min(4096,renderer.capabilities.maxTextureSize),true);
      field.anisotropy=aniso;
      if(current())await upload(field,current);
      if(current())return field;
    }catch(e){console.warn('银心亮度层未载入，保留全天星图',e)}
    field?.dispose();
    return null;
  }
  const cloudMaps={
    get width(){return profile.detail>=4096&&renderer.capabilities.maxTextureSize>=4096?4096:2048},
    async load(url,current){
      const tex=await decode(url,this.width,true);
      try{
        const {width,height}=tex.image;
        if((width!==4096&&width!==2048)||height*2!==width)throw Error('Unexpected cloud map size');
        tex.wrapS=T.RepeatWrapping;
        tex.anisotropy=aniso;
        await upload(tex,current);
        if(current())return tex;
      }catch(error){tex.dispose();throw error}
      tex.dispose();
      return null;
    }
  };
  const tiles=surfaceTiles(decode,upload.turn,redraw);
  const budget=p=>p.cache*1048576-tileBudget(p);
  // Leave room for the full night map and Moon on the smaller high budget.
  const detail=detailCache(name=>loadTexture(name,maps.get(name),
    name==='earth_relief'&&profile.id==='high'?1536:profile.detail),redraw,{
    budget:budget(profile),upload
  });
  const tasks=[starData().then(data=>textures.starCatalogue=data),
    galaxyDetail(profile,()=>true).then(t=>textures.coreRadiance.value=t),
    makeSky(profile).then(cube=>textures.skyFaces={value:cube})];
  for(const [name,url] of maps){
    if(name.startsWith('moon/'))continue;
    tasks.push(loadTexture(name,low.get(name)||url).then(texture=>textures[name]=texture));
  }
  await Promise.all(tasks);
  // No polar atlas request on the ordinary solar-system page.
  maps.set('polar_ice',iceURL);
  const ice=textures.polarIce=new T.DataTexture(new Uint8Array(1),1,1,T.RedFormat);
  ice.name='polar_ice';ice.needsUpdate=true;

  // Register shared uniforms once. A texture can be referenced by several
  // materials, so every binding must be restored before disposal.
  textures.link=uniforms=>{
    for(const slot of Object.values(uniforms)){
      const name=slot.value?.name;
      if(low.has(name)||name==='polar_ice')detail.bind(name,slot);
    }
  };
  textures.moon=(name,uniform)=>{
    const id='moon/'+name.toLowerCase();
    if(maps.has(id))detail.bind(id,uniform);
    return id;
  };
  textures.want=detail.want;
  let iceReady=null;
  function update(objects,focus,belt,flight,camera,screen,dpr,moving,moon,pose){
    const need=(...names)=>names.forEach(detail.want);
    const passing=pose.flybyTime!==undefined&&pose.level<1;
    const earth=objects[3];
    const iceView=pose.passLight&&pose.polarDeparture&&earth.group.visible&&earth.px>145;
    const moonView=pose.passLight&&moon.group.visible&&moon.px>100;
    if(profile.id!=='low'){
      if(iceView)need('polar_ice');
      if(focus>0&&focus<objects.length||passing&&pose.flybyTime>5)need('glare');
      if(focus===MOON||moonView||passing&&pose.flybyTime>7&&pose.flybyTime<21)need('lunar','lunar_slope');
      if(focus>MOON)need('granules','convection','glare');
      if(focus>=4&&focus<objects.length)need('granules');
      objects.forEach((b,i)=>{
        // A planned pass can decode the map before the first large limb
        // appears. Unrelated off-screen bodies keep their previews.
        const approaching=moving&&i>0&&b.px>72&&b.onScreen;
        if(focus!==i&&pose.incoming!==b&&!((focus<0&&!flight||focus>MOON)&&b.group.visible&&(b.px>110||approaching)))return;
        if(i===0){
          need('aia2284',b.u.photosphere.value?'umbra':'flames','convection','granules','glare');
        }
        else if(i===3){
          // Stage the first approach. Avoid decoding several full-size
          // RGBA canvases while the Earth is still just a dot on the map.
          const progress=flight?flight.t/flight.dur:1;
          need('earth_daymap');
          if(progress>=.14)need('earth_lights');
          if(progress>=.30&&b.px<6200)need('earth_relief');
          if(!passing&&progress>=.46)need('lunar');
          if(!passing&&progress>=.61)need('lunar_slope');
        }
        else{
          need(b.map||b.en.toLowerCase());
          if(i===2||i>=5&&i<=8)need('granules');
          if(i===6)need('saturn_ring_alpha');
        }
      });
      if(focus===objects.length||belt.near)need('mercury','lunar_slope','granules');
    }
    detail.commit();
    const u=earth.u;
    if(u.polarIce.value===ice)iceReady=null;
    else if(iceReady===null)iceReady=performance.now();
    u.iceWeight.value=iceView&&iceReady!==null?T.MathUtils.smoothstep(performance.now()-iceReady,0,310):0;
    if(iceView&&iceReady!==null&&u.iceWeight.value<1)redraw();
    tiles.update(objects,profile,camera,screen,dpr,flight,moving,focus,moon,pose.flyby===moon||moonView);
  }
  async function change(next){
    const token=++skyGeneration;
    if(profile.sky!==next.sky){
      const fresh=await makeSky(next);
      if(token!==skyGeneration){fresh.dispose();return false}
      const old=textures.skyFaces.value;
      textures.skyFaces.value=fresh;
      old.dispose();
      const prior=textures.coreRadiance.value;
      const nextField=await galaxyDetail(next,()=>token===skyGeneration);
      if(token!==skyGeneration)return;
      textures.coreRadiance.value=nextField;
      if(prior!==nextField)prior?.dispose();
    }
    profile=next;
    tiles.release();
    detail.reset(budget(next));
    redraw();
    return true;
  }
  // Bind the four shared maps just once. Their high-resolution versions
  // follow the same quality and idle eviction rules as the solar system.
  let stellarMaps;
  function stellarDetail(active){
    if(!stellarMaps){
      stellarMaps={flames:{value:textures.flames},glare:{value:textures.glare},
        grain:{value:textures.granules},slope:{value:textures.lunar_slope}};
      textures.link(stellarMaps);
    }
    if(active&&profile.id!=='low'){
      for(const name of ['flames','glare','granules','lunar_slope'])detail.want(name);
    }
    detail.commit();
    return stellarMaps;
  }
  return {textures,cloudMaps,update,change,stellarDetail,loadTexture,upload};
}
