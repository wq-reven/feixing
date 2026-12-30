import {MOON} from '../astronomy/bodies.mjs';
import {satellites} from '../astronomy/satellites.mjs';
import {savedRate} from './rates.mjs';
import {validRingZoom} from './ring-zoom.mjs';
import {validCosmic} from './cosmic-zoom.mjs';

// Keep the timeline transient. A wheel burst or a held key is one action,
// and the simulation ticking by itself never adds history entries.
export function viewHistory(capture,restore){
  const past=[],future=[];
  let group='',last=0;
  function record(kind=''){
    const now=performance.now();
    if(kind&&kind===group&&now-last<550){last=now;return}
    const view=capture();
    if(!view)return;
    past.push(view);
    if(past.length>60)past.shift();
    future.length=0;
    group=kind;last=now;
  }
  function move(direction){
    const [from,to]=direction<0?[past,future]:[future,past];
    if(!from.length)return;
    const view=capture();
    if(!view)return;
    to.push(view);group='';
    restore(from.pop());
  }
  return {record,move,capture,open(view){record();restore(view,true)},
    get previous(){return past.length>0},get next(){return future.length>0}};
}

const flags=['galactic','inner','outer','night','daySide','photosphere','backlight','manualAim',
  'satelliteView','localOrbits','rockDetail'];
const fields=['focus','scale','compression','days','seconds','moonView','titanSurface','moonFlight',...flags];
export const sceneSettings=state=>({...Object.fromEntries(fields.map(k=>[k,state[k]])),storm:!!state.storm,zone:state.zone===8?8:0});

const finite=Number.isFinite;
const integer=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
const vector=(x,n)=>Array.isArray(x)&&x.length===n&&x.every(finite);
const optionalId=x=>x===null||integer(x,-12000,100);
export function validView(v){
  const s=v?.scene,n=v?.nav;
  if(!s||!integer(s.focus,-1,MOON+satellites.length-1)||!integer(s.scale,0,2)||!integer(s.compression,1,20)||
    !flags.every(k=>typeof s[k]==='boolean')||!finite(s.days)||Math.abs(s.days)>370000||
    !finite(s.seconds)||!integer(v.rock,0,11999)||!optionalId(v.flightRock)||
    ![v.yaw,v.pitch,v.zoom,v.shiftX,v.shiftY,v.standOff,v.freeLens,v.lensLimit,v.freeEarthFrame,v.travelled].every(finite)||
    v.zoom<=0||v.freeLens<=0||v.freeEarthFrame<=0||savedRate(v)<0||!validRingZoom(v.ringZoom)||!validCosmic(v.cosmic)||
    (v.ground&&(!finite(v.ground.azimuth)||!finite(v.ground.days))))return false;
  if(s.focus===MOON&&!['near','far','sun'].includes(s.moonView))return false;
  if(s.focus>MOON&&(!['sun','parent','far','backlit'].includes(s.moonView)||s.satelliteView))return false;
  if(v.approach){
    const a=v.approach,b=a.prior;
    if(s.focus<=MOON||!b||![a.start,a.f,a.x,a.y,a.sx,a.sy,b.yaw,b.pitch,b.manualRoll,b.zoom,b.shiftX,b.shiftY,b.standOff].every(finite)||
       a.start<=1||a.f<=0||b.zoom<=0||![b.satelliteView,b.localOrbits,b.manualAim].every(x=>typeof x==='boolean'))return false;
  }
  return n===null||(s.focus===-1&&typeof n?.free==='boolean'&&vector(n.target,3)&&
    [n.x,n.y,n.dist,n.roll].every(finite)&&n.dist>0&&optionalId(n.reference)&&optionalId(n.tracked)&&
    (n.base===null?!n.free:vector(n.base,4)&&Math.abs(Math.hypot(...n.base)-1)<1e-5));
}
