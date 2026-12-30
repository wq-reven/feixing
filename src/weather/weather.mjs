import * as T from 'three';
import bundledDetail from '../../assets/data/earth-ir-4096.jpg?url';

// Both bundled resolutions are the same dated observation from this
// Geo Ring product. Contains modified EUMETSAT data.
export const EMBEDDED=Date.parse('2026-12-29T00:00:00Z');
const BASE='https://view.eumetsat.int/geoserver/mumi/ows?service=WMS&request=';
const CATALOG=BASE+'GetCapabilities&version=1.3.0';
const LAYER='worldcloudmap_ir108';
const MINUTE=60000;
const mapURL=(t,w)=>BASE+'GetMap&version=1.3.0&layers='+LAYER+'&styles=&format=image/jpeg&crs=EPSG:4326&bbox=-90,-180,90,180&width='+w+'&height='+w/2+'&time='+new Date(t).toISOString().replace('.000Z','Z');
const $=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,'0');
function localTime(ms){
  const d=new Date(ms);
  return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes());
}
const weatherCodes={
  0:'晴',1:'晴间多云',2:'多云',3:'阴',45:'雾',48:'雾凇',
  51:'毛毛雨',53:'细雨',55:'浓密细雨',56:'冻毛毛雨',57:'冻毛毛雨',
  61:'小雨',63:'中雨',65:'大雨',66:'冻雨',67:'强冻雨',
  71:'小雪',73:'中雪',75:'大雪',77:'米雪',80:'阵雨',81:'中阵雨',82:'强阵雨',
  85:'阵雪',86:'强阵雪',95:'雷暴',96:'雷暴伴冰雹',99:'强雷暴伴冰雹'
};

// Read the exact observation slot advertised by the service. Never date an
// image with the request time or the simulation clock.
function latestObservation(xml){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  const name=[...doc.getElementsByTagNameNS('*','Name')].find(n=>n.textContent.trim().split(':').pop()===LAYER);
  const time=name&&[...name.parentNode.getElementsByTagNameNS('*','Dimension')].find(n=>n.getAttribute('name')==='time');
  const date=Date.parse(time?.getAttribute('default'));
  if(!Number.isFinite(date)||date>Date.now()+10*MINUTE)throw Error('Invalid observation slot');
  return date;
}
async function get(url,signal){
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal,
    cache:url.includes('GetMap')?'default':'no-cache'});
  if(!response.ok)throw Object.assign(Error('Weather service '+response.status),{status:response.status});
  return response;
}

// A single cached cloud map, no location history. File origins without
// Cache Storage still work with the embedded copy and in-memory updates.
const cacheKey=BASE+'local-cloud-snapshot';
async function cloudCache(frame){
  try{
    if(!window.caches)return;
    const cache=await caches.open('solar-earth-ir-v1');
    if(frame){
      return await cache.put(cacheKey,new Response(frame.blob,{headers:{'X-Observed':String(frame.time)}}));
    }
    const saved=await cache.match(cacheKey);
    if(saved)return {time:Number(saved.headers.get('X-Observed')),blob:await saved.blob()};
  }catch{}
}

function satellite(earth,redraw,cloudMaps){
  const u=earth.u;
  let observed=EMBEDDED,checked=0,confirmed=false,failed=false,pending=null;
  const stamp=$('cloudStamp'),status=$('cloudStatus'),switcher=$('cloudSwitch');
  function render(){
    const on=u.showClouds.value;
    const hidden=u.cloudOpacity.value===0;
    $('refreshWeather').disabled=!!pending;
    switcher.setAttribute('aria-pressed',String(on));
    const fresh=Date.now()-observed<6*60*MINUTE;
    let label=!navigator.onLine?'离线快照':pending?'同步中…':failed?'上次云图':
      !confirmed?'本地快照':fresh?'最新观测':'数据延迟';
    status.textContent=!on?'云图已隐藏':hidden?'云图自动隐藏':label;
    stamp.textContent=!on?'按 C 显示':hidden?'缩小后恢复':localTime(observed);
    stamp.dataset.observed=new Date(observed).toISOString();
    $('cloudInfo').dataset.current=String(on&&!hidden&&confirmed&&fresh&&!failed&&navigator.onLine);
    $('cloudInfo').title='EUMETSAT · '+new Date(observed).toLocaleString('zh-CN')+'（本机时间） · 约每 3 小时发布';
    $('refreshWeather').classList.toggle('busy',!!pending);
    $('refreshWeather').setAttribute('aria-busy',String(!!pending));
  }
  async function apply({time,blob}){
    if(!Number.isFinite(time)||time<observed||time>Date.now()+10*MINUTE||blob&&(blob.size<10000||blob.size>6000000))throw Error('Invalid frame');
    const url=blob?URL.createObjectURL(blob):bundledDetail;
    try{
      const tex=await cloudMaps.load(url,()=>time>=observed);
      if(!tex)return;
      const old=u.clouds.value;
      if(time<observed||time===observed&&old.image.width>tex.image.width){tex.dispose();return}
      tex.name=LAYER;
      u.clouds.value=tex;observed=time;
      old.dispose();redraw();render();
    }finally{if(blob)URL.revokeObjectURL(url)}
  }
  async function refresh(manual=false){
    if(!u.showClouds.value||!navigator.onLine||document.hidden||pending||
       !manual&&Date.now()-checked<(failed?5:15)*MINUTE){render();return}
    const controller=new AbortController();
    pending=controller;
    const limit=setTimeout(()=>controller.abort(),55000);
    render();
    try{
      const response=await get(CATALOG,controller.signal);
      const time=latestObservation(await response.text());
      if(time<observed)throw Error('Older than saved map');
      if(time>observed||manual||cloudMaps.width>u.clouds.value.image.width&&time!==EMBEDDED){
        for(const width of cloudMaps.width===4096?[4096,2048]:[2048]){
          try{
            const image=await get(mapURL(time,width),controller.signal);
            if(!image.headers.get('content-type')?.startsWith('image/jpeg'))throw Error('Invalid map');
            const frame={time,blob:await image.blob()};
            if(controller.signal.aborted)return;
            await apply(frame);
            if(time===observed)void cloudCache(frame);
            break;
          }catch(error){
            if(width===2048||controller.signal.aborted||error.status===429||error.status===503)throw error;
          }
        }
      }
      failed=false;confirmed=true;
    }catch{
      if(controller.signal.reason!=='hidden')failed=true;
    }
    finally{
      clearTimeout(limit);pending=null;
      if(controller.signal.reason!=='hidden')checked=Date.now();
      else if(u.showClouds.value)void refresh();
      render();
    }
  }
  switcher.onclick=()=>{
    u.showClouds.value=!u.showClouds.value;
    if(u.showClouds.value)void refresh();
    else pending?.abort('hidden');
    render();redraw();
  };
  async function start(){
    render();
    const frame=await cloudCache();
    if(frame?.time>observed){
      try{await apply(frame)}catch{}
    }
    await refresh();
  }
  // The user's cloud switch and the close-up fade are independent. Only
  // update the status line when crossing the fully hidden boundary.
  let triedDetail=false;
  function zoom(magnification){
    // Load the larger snapshot only for a visible Earth. A live or cached
    // newer observation always takes precedence over either bundled map.
    if(!triedDetail&&cloudMaps.width===4096&&observed===EMBEDDED&&u.showClouds.value&&
       u.screenRadius.value>72&&magnification<8){
      triedDetail=true;
      void apply({time:EMBEDDED}).catch(()=>{});
    }
    const opacity=u.cloudOpacity,hidden=opacity.value===0;
    opacity.value=1-T.MathUtils.smoothstep(magnification,4,8);
    if(hidden!==(opacity.value===0))render();
  }
  function reconnect(){checked=0;void refresh()}
  return {start,refresh,render,reconnect,zoom};
}

export function earthWeather(earth,moon,redraw,cloudMaps){
  const clouds=satellite(earth,redraw,cloudMaps);
  const details=$('details'),pin=$('weatherPin'),point=$('pointWeather'),note=$('weatherNote');
  const conditions=$('conditions'),hint=$('weatherHint');
  let visible=false,place=null,current=null,forecastRequest=null,lastFetch=0,stale=false;
  const ray=new T.Raycaster(),pointer=new T.Vector2(),normal=new T.Vector3(),world=new T.Vector3();
  const unitSphere=new T.Sphere(new T.Vector3(),1),localRay=new T.Ray(),toLocal=new T.Matrix4();
  const coordinate=(n,a,b)=>Math.abs(n).toFixed(2)+'°'+(n>=0?a:b);
  const valid=n=>typeof n==='number'&&Number.isFinite(n);
  function showReport(){
    const ready=!!current;
    conditions.hidden=!ready;
    note.hidden=ready;
    if(!ready){
      note.textContent=forecastRequest?'正在查询天气…':navigator.onLine?'天气暂不可用，点刷新重试':'已离线，联网后可查询天气';
      return;
    }
    const c=current;
    $('airTemp').textContent=c.temperature_2m.toFixed(1)+'°C';
    $('condition').textContent=weatherCodes[c.weather_code]||'天气未知';
    $('cover').textContent=valid(c.cloud_cover)?Math.round(c.cloud_cover)+'%':'—';
    $('rain').textContent=valid(c.precipitation)?Number(c.precipitation.toFixed(2))+' mm':'—';
    $('rain').parentElement.title='此前 '+Math.round(c.interval/60)+' 分钟累计降水量';
    $('wind').textContent=valid(c.wind_speed_10m)?c.wind_speed_10m.toFixed(1)+' m/s':'—';
    const prefix=stale||!navigator.onLine||Date.now()-c.time*1000>45*MINUTE?'上次数据':'模型';
    $('forecastStamp').textContent=prefix+' · '+localTime(c.time*1000);
  }
  async function query(manual=false){
    if(!visible||!place||document.hidden||forecastRequest)return;
    if(!navigator.onLine){showReport();return}
    if(!manual&&Date.now()-lastFetch<(current?15:5)*MINUTE)return;
    const controller=new AbortController(),limit=setTimeout(()=>controller.abort(),16000);
    forecastRequest=controller;
    showReport();
    const params=new URLSearchParams({
      latitude:place.lat.toFixed(2),longitude:place.lon.toFixed(2),
      current:'temperature_2m,cloud_cover,weather_code,precipitation,wind_speed_10m',
      wind_speed_unit:'ms',timeformat:'unixtime'
    });
    try{
      const result=await get('https://api.open-meteo.com/v1/forecast?'+params,controller.signal);
      const {current:data}=await result.json();
      if(forecastRequest!==controller)return;
      if(!valid(data?.temperature_2m)||!valid(data.time))throw Error('Missing report');
      current=data;stale=false;
    }catch{if(forecastRequest===controller)stale=true}
    finally{
      clearTimeout(limit);
      if(forecastRequest===controller){
        forecastRequest=null;lastFetch=Date.now();showReport();
      }
    }
  }
  function clear(){
    forecastRequest?.abort();forecastRequest=null;
    current=place=null;lastFetch=0;stale=false;
    point.hidden=pin.hidden=true;hint.hidden=false;
    details.classList.remove('weatherSelected');
    redraw();
  }
  function show(active){
    if(visible===active)return;
    visible=active;
    details.classList.toggle('earthView',active);
    $('weatherBar').hidden=!active;
    if(!active)clear();
    else void clouds.refresh();
  }
  function select(x,y,camera,width,height){
    if(!visible||!earth.group.visible)return;
    pointer.set(2*x/width-1,1-2*y/height);
    ray.setFromCamera(pointer,camera);
    // The vertex shader flattens the poles. At high zoom an unmodified
    // sphere raycast can move a pin by several pixels on the latitude axis.
    toLocal.copy(earth.group.matrixWorld).scale(world.set(1,earth.u.polar.value,1)).invert();
    localRay.copy(ray.ray).applyMatrix4(toLocal);
    if(!localRay.intersectSphere(unitSphere,normal))return;
    const distance=world.copy(normal).applyMatrix4(toLocal.invert()).distanceTo(ray.ray.origin);
    if(moon.group.visible&&ray.intersectObject(moon.group,false)[0]?.distance<distance)return;
    clear();
    // Invert precisely the longitude offset used by the surface shader.
    const u=T.MathUtils.euclideanModulo(Math.atan2(normal.z,-normal.x)/(2*Math.PI)-earth.u.spin.value,1);
    place={lat:Math.asin(T.MathUtils.clamp(normal.y,-1,1))*180/Math.PI,lon:360*(u-.5)};
    $('coordinates').textContent=coordinate(place.lat,'N','S')+'  '+coordinate(place.lon,'E','W');
    details.classList.add('weatherSelected');
    point.hidden=false;hint.hidden=true;
    void query(true);
    redraw();
  }
  function draw(camera,width,height){
    if(!place)return;
    const lat=place.lat*Math.PI/180;
    const a=(place.lon/360+.5+earth.u.spin.value)*Math.PI*2;
    normal.set(-Math.cos(a)*Math.cos(lat),Math.sin(lat),Math.sin(a)*Math.cos(lat));
    const eye=earth.u.eye.value;
    if(!earth.group.visible||normal.dot(eye)+normal.y*eye.y*(1/earth.u.polar.value-1)<=1){pin.hidden=true;return}
    world.copy(normal);world.y*=earth.u.polar.value;
    world.applyMatrix4(earth.group.matrixWorld).project(camera);
    const x=(world.x+1)*width*.5,y=(1-world.y)*height*.5;
    const eclipsed=moon.group.visible&&moon.depth<earth.depth&&Math.hypot(x-moon.screen.x,y-moon.screen.y)<moon.px;
    pin.hidden=eclipsed||x<0||y<0||x>width||y>height;
    if(!pin.hidden)pin.style.transform=`translate3d(${x}px,${y}px,0) translate(-50%,-50%)`;
  }
  $('clearWeather').onclick=clear;
  $('refreshWeather').onclick=()=>{void clouds.refresh(true);void query(true)};
  function tick(){if(!document.hidden){void clouds.refresh();if(place)showReport();void query()}}
  window.addEventListener('online',()=>{clouds.reconnect();void query(true)});
  window.addEventListener('offline',()=>{clouds.render();if(place)showReport()});
  document.addEventListener('visibilitychange',tick);
  setInterval(tick,MINUTE);
  void clouds.start();
  return {show,draw,select,cloudZoom:clouds.zoom};
}
