import {Vector3} from 'three';

// JPL DE440s SPK type 2. SSB -> Sun/planet systems, EMB -> Earth and Moon.
// Positions in km, velocities in km/s. Keep the current polynomial record
// for each target, so a new frame never requires a network request.
const DAY=86400,epoch=Date.UTC(2000,0,1,12);
const first=(Date.UTC(1850,0,1)-epoch)/86400000;
const last=(Date.UTC(2150,0,1)-epoch)/86400000;
let data,segments;
export function loadKernel(buffer){
  const size=new DataView(buffer).getUint32(0,true);
  const meta=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)));
  const source=new Uint8Array(buffer,4+size);
  if(meta.source!=='JPL DE440s'||meta.segments.length!==12||
     meta.segments.some(s=>s.offset+s.stride*3*s.count>source.length))throw Error('星历数据不完整');
  const entries=new Map();
  for(const s of meta.segments){
    entries.set(s.id,{...s,index:-1,coeff:new Float64Array(s.widths.length*3),
      pos:new Vector3(),vel:new Vector3()});
  }
  data=source;segments=entries;
}
export async function openKernel(){
  const response=await fetch(new URL('../../assets/data/de440s.bin',import.meta.url));
  if(!response.ok)throw Error('无法加载本地星历');
  loadKernel(await response.arrayBuffer());
}
export const hasEphemeris=days=>!!data&&days>=first&&days<last;

// NAIF naif0012.tls. Future UTC dates hold the last published offset.
// For dates before leap seconds, treat the input as UT and interpolate ΔT.
const leaps=[1972,1972.5,1973,1974,1975,1976,1977,1978,1979,1980,1981.5,1982.5,1983.5,
  1985.5,1988,1990,1991,1992.5,1993.5,1994.5,1996,1997.5,1999,2006,2009,2012.5,2015.5,2017]
  .map(y=>(Date.UTC(Math.floor(y),y%1?6:0,1)-epoch)/86400000);
const history=[7.1,7.6,1.9,-5.5,-6.1,-2.8,10.4,21.2,24.0,24.3,29.1,33.2,40.2,42.184];
export function tdbSeconds(days){
  let delta;
  if(days<leaps[0]){
    const year=2000+days/365.2425;
    const x=Math.max(0,Math.min(12,(year-1850)/10)+Math.max(0,year-1970)/2);
    const i=Math.min(12,Math.floor(x));
    delta=history[i]+(history[i+1]-history[i])*(x-i);
  }else{
    let i=leaps.length-1;
    while(i>0&&days<leaps[i])i--;
    delta=42.184+i;
  }
  const tt=days*DAY+delta,m=6.239996+1.99096871e-7*tt;
  return tt+.001657*Math.sin(m+.01671*Math.sin(m));
}
function record(s,index){
  let k=s.offset+3*index*s.stride,j=0;
  for(let axis=0;axis<3;axis++)for(const width of s.widths){
    let v=0;
    if(width){
      const end=k+width;
      v=(data[end-1]<<24)>>24;
      for(let b=end-2;b>=k;b--)v=v*256+data[b];
      k=end;
    }
    s.coeff[j++]=v*s.unit;
  }
  s.index=index;
}
const eps=23.439291111111*Math.PI/180,cs=Math.cos(eps),sn=Math.sin(eps);
export function equatorialToScene(v){
  const {x,y,z}=v;
  return v.set(x,cs*z-sn*y,-cs*y-sn*z);
}
function evaluate(id,seconds){
  const s=segments.get(id);
  if(s.time===seconds)return s;
  const t=(seconds-s.begin)/s.step,i=Math.floor(t),x=2*(t-i)-1;
  if(i!==s.index)record(s,i);
  const n=s.widths.length;
  for(let axis=0;axis<3;axis++){
    const base=axis*n;
    // Clenshaw recurrence and its derivative, on the same time interval.
    let b1=0,b2=0,d1=0,d2=0;
    for(let j=n-1;j>0;j--){
      const b=2*x*b1-b2+s.coeff[base+j],d=2*(b1+x*d1)-d2;
      b2=b1;b1=b;d2=d1;d1=d;
    }
    s.pos.setComponent(axis,x*b1-b2+s.coeff[base]);
    s.vel.setComponent(axis,2*(b1+x*d1-d2)/s.step);
  }
  equatorialToScene(s.pos);equatorialToScene(s.vel);
  s.time=seconds;
  return s;
}
const gm=[0,22031.868551,324858.592,403503.235625,42828.375816,126712764.1,37940584.8418,5794556.4,6836527.10058,975.5];
const r=new Vector3(),v=new Vector3(),h=new Vector3(),p=new Vector3(),q=new Vector3();
// Derive the osculating path from the same state as the body. Only the
// path is a two-body ellipse. The next position comes from DE440s again.
export function preciseOrbit(id,days){
  const lunar=id===301,seconds=tdbSeconds(days);
  const body=evaluate(id,seconds),origin=evaluate(lunar?399:10,seconds);
  r.subVectors(body.pos,origin.pos);v.subVectors(body.vel,origin.vel);
  if(id===3){
    const earth=evaluate(399,seconds);
    r.add(earth.pos);v.add(earth.vel);
  }
  const distance=r.length(),mu=lunar?gm[3]:132712440041.27942+gm[id];
  const a=1/(2/distance-v.lengthSq()/mu);
  h.crossVectors(r,v);
  p.crossVectors(v,h).divideScalar(mu).addScaledVector(r,-1/distance);
  const e=p.length();
  p.divideScalar(e);q.crossVectors(h,p).normalize();
  const E=Math.atan2(r.dot(q)/Math.sqrt(1-e*e),r.dot(p)+a*e);
  return {E,e,p:p.toArray(),q:q.toArray(),axisKm:a,distanceKm:distance};
}
