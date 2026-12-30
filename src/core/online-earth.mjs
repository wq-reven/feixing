import * as T from 'three';

// Web Mercator, south-to-north in the shader. Reverse the row only at the
// XYZ boundary. A tag fits in the 24 significant bits of a GPU float.
const root='https://tiles.versatiles.org/tiles/satellite-raster/';
const moonRoot='https://trek.nasa.gov/tiles/Moon/EQ/LRO_WAC_Mosaic_Global_303ppd_v02/1.0.0/default/default028mm/';
const idOf=(z,a,b)=>z*16777216+b*4096+a;
export const xyzURL=({z,a,b,lunar})=>lunar?
  moonRoot+z+'/'+(2**z-1-b)+'/'+a+'.jpg':root+z+'/'+a+'/'+(2**z-1-b);
export const newIndex=()=>new T.DataTexture(new Float32Array(16*64*4),16,64,T.RGBAFormat,T.FloatType);
const address=(z,a,b)=>(z-(z<9?6:9))*256+(b%16)*16+a%16;

// Select ONE zoom level. Count only actual sunlit surface hits and do not
// request surrounding or parent tiles speculatively. Cap request fan-out
// even at grazing angles, on 4K screens and near the poles.
export function visibleOnline(hits,capacity,lunar=false){
  if(!hits.length)return [];
  let best=hits[0];
  for(const h of hits)if(h.rank>best.rank)best=h;
  if(best.density<(lunar?15500:112000))return [];
  const max=capacity>22?(lunar?29:22):11;
  // NASA's geographic WMTS has twice as many columns as rows, with
  // 256px JPEGs. Both grids thus have 512 * 2^z pixels per circumference.
  const min=lunar?6:9;
  const z0=T.MathUtils.clamp(Math.round(Math.log2(best.density/512)+.22),min,lunar?8:12);
  for(let z=z0;z>=min;z--){
    const rows=2**z,cols=lunar?rows*2:rows,items=new Map(),used=new Set();
    for(const hit of hits){
      const a=Math.floor(hit.u*cols),b=Math.min(rows-1,Math.floor(hit.v*rows));
      const id=idOf(z,a,b),old=items.get(id);
      if(old){old.rank=Math.max(old.rank,hit.rank);old.area++}
      else{
        items.set(id,{id,z,a,b,cols,lunar,rank:hit.rank,area:1});
        used.add(address(z,a,b));
      }
      if(items.size>max)break;
    }
    if(items.size<=max&&items.size===used.size)return [...items.values()].sort((a,b)=>b.rank-a.rank||b.area-a.area);
  }
  return [];
}

// Keep the local page table intact. Four 16×16 windows refer to the same
// texture array as the local tiles. Exact tags reject unrelated old slots.
export function updateOnlineIndex(s){
  const data=s.onlineIndex.image.data;
  data.fill(0);
  for(const [id,{tile,slot,weight}] of s.resident){
    const {z,a,b,cols}=tile;
    if(!z)continue;
    const k=address(z,a,b)*4;
    if(data[k]&&!s.wanted.has(id))continue;
    const edge=(x,y)=>Math.round((s.resident.get(idOf(z,(x+cols)%cols,y))?.weight||0)/17);
    data[k]=slot+1;
    data[k+1]=weight/255;
    data[k+2]=b*4096+a;
    data[k+3]=edge(a-1,b)*4096+edge(a+1,b)*256+edge(a,b-1)*16+edge(a,b+1);
  }
  s.onlineIndex.needsUpdate=true;
}

function retryDelay(header){
  if(!header)return 60000;
  const delay=/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now();
  return Number.isFinite(delay)?Math.max(1000,delay):60000;
}

export function onlineSurfaces(redraw,storeImage){
  const button=document.getElementById('tileSwitch'),credit=document.getElementById('tileCredit');
  const note=button.querySelector('small');
  const jobs=new Map(),missing=new Map();
  const earthSource={enabled:true,pausedUntil:0,ready:false},moonSource={enabled:true,pausedUntil:0,ready:false};
  let source=earthSource,view=null,display='',timer=null,next=0,waiting=true;
  function select(lunar){
    const selected=lunar?moonSource:earthSource;
    if(source===selected)return;
    stop();source=selected;display='';
    const name=lunar?'Moon Trek':'VersaTiles';
    document.getElementById('tileSource').textContent=name;
    document.getElementById('earthCredit').hidden=lunar;
    document.getElementById('moonCredit').hidden=!lunar;
    button.setAttribute('aria-label',name+(lunar?' 在线月面':' 在线地表'));
  }
  function status(mode,text){
    if(display===mode+text)return;
    display=mode+text;
    button.dataset.state=mode;
    button.setAttribute('aria-pressed',String(source.enabled));
    button.title=(source.enabled?'点击切换到本地地表':'点击启用在线地表')+' · '+text;
    note.textContent=text;
  }
  function stop(){
    if(timer!==null)clearTimeout(timer);
    timer=null;waiting=true;
    for(const job of jobs.values())job.abort();
    jobs.clear();view=null;
    if(!credit.hidden)credit.hidden=true;
  }
  function refresh(){
    if(view)view.lastScan=-Infinity;
    stop();redraw();
  }
  button.onclick=()=>{source.enabled=!source.enabled;refresh()};
  window.addEventListener('online',refresh);
  window.addEventListener('offline',refresh);
  document.addEventListener('visibilitychange',refresh);

  async function load(s,tile){
    const controller=new AbortController(),id=tile.id;
    jobs.set(id,controller);
    const timeout=setTimeout(()=>controller.abort(),12000);
    const relevant=()=>view===s&&s.wanted.has(id)&&jobs.get(id)===controller;
    let url;
    try{
      const response=await fetch(xyzURL(tile),{signal:controller.signal,credentials:'omit'});
      if(!relevant())return;
      if(response.status===429||response.status===503){
        source.ready=false;
        source.pausedUntil=Math.max(source.pausedUntil,Date.now()+retryDelay(response.headers.get('Retry-After')));
        return;
      }
      const mime=tile.lunar?'image/jpeg':'image/webp';
      if(!response.ok||!response.headers.get('content-type')?.startsWith(mime))throw Error('No map tile');
      if(Date.now()>=source.pausedUntil)source.ready=true;
      const blob=await response.blob();
      if(!relevant())return;
      if(blob.size>2097152||blob.size<30)throw Error('Unexpected map tile');
      url=URL.createObjectURL(blob);
      await storeImage(s,tile,url,relevant);
    }catch{
      if(relevant()){
        if(missing.size>=96)missing.delete(missing.keys().next().value);
        missing.set(id,Date.now()+60000);
      }
    }finally{
      clearTimeout(timeout);
      if(url)URL.revokeObjectURL(url);
      if(jobs.get(id)===controller){
        jobs.delete(id);
        redraw();
      }
    }
  }

  function wake(ms){
    if(timer!==null)return;
    timer=setTimeout(()=>{timer=null;redraw()},Math.min(ms,2147483000));
  }
  function update(s,profile,moving,canFetch){
    const supported=profile.id==='high'||profile.id==='ultra';
    const surface=s?.body.u.onlineEnabled?s:null;
    const {enabled,pausedUntil}=source;
    const visible=enabled&&navigator.onLine&&surface?.hits.length&&!document.hidden;
    if(surface)surface.body.u.onlineEnabled.value=!!visible&&surface.hasOnline;
    if(!visible){
      if(view)stop();
      if(!enabled)status('local','仅本地');
      else if(!navigator.onLine)status('offline','离线 · 本地');
      else if(!supported)status('quality','需高画质');
      else if(surface?.inspect)status('night','仅日照区');
      else status('idle','放大后加载');
      return;
    }
    if(view!==s){stop();view=s}
    const now=Date.now();
    for(const [id,controller] of jobs)if(!s.wanted.has(id)){
      controller.abort();jobs.delete(id);
    }
    const cells=s.remote;
    let ready=0,first;
    for(const tile of cells){
      if(s.resident.has(tile.id))ready++;
      else if(!first&&!jobs.has(tile.id)&&!(missing.get(tile.id)>now))first=tile;
    }
    const hasMap=s.hasOnline;
    if(credit.hidden===hasMap)credit.hidden=!hasMap;
    if(ready&&ready===cells.length){
      const {b,cols,lunar}=cells[0];
      const cosLat=1/Math.cosh(2*Math.PI*((b+.5)/cols-.5));
      const metres=lunar?Math.max(100,Math.round(2*Math.PI*1737400/(cols*256))):Math.round(40075017*cosLat/(cols*512));
      status('ready','约 '+metres+' 米/像素');
    }
    else if(now<pausedUntil)status('limited','服务限流');
    else if(!canFetch)status('paused','暂停后加载');
    else if(moving)status('moving','停稳后加载');
    else if(!cells.length)status('idle','继续放大');
    else if(first||jobs.size)status('loading','加载 '+ready+'/'+cells.length);
    else status('fallback',ready?'局部已加载':'使用本地');
    if(moving||!canFetch||!cells.length){
      waiting=true;
      if(timer!==null){clearTimeout(timer);timer=null}
      return;
    }
    if(waiting){waiting=false;next=Math.max(next,now+180)}
    if(now<pausedUntil){wake(pausedUntil-now);return}
    // Let the first response from each provider (including after a 429)
    // establish that it is serving tiles before opening the second slot.
    if(!first||jobs.size>=(source.ready?2:1))return;
    if(now<next){wake(next-now);return}
    next=now+180;
    void load(s,first);
    if(jobs.size<2&&cells.length>1)wake(185);
  }
  return {stop,select,update,get enabled(){return source.enabled&&navigator.onLine&&!document.hidden}};
}
