import * as T from 'three';
import {AU,AU_KM,RAD} from '../astronomy/orbits.mjs';
import {galacticFrame} from '../astronomy/frames.mjs';
import {localGroup} from '../astronomy/local-group.mjs';
import {needleCentre,virgoCentre} from '../astronomy/galaxy-field.mjs';
import {mpcLy,basinFocus,webFocus} from '../astronomy/cosmic-web.mjs';
import {bodies} from '../astronomy/bodies.mjs';
import {skyFocal} from './sky.mjs';
import {freeCamera,copyFreeCamera,validFreeCamera} from './free-camera.mjs';
import {planDeparture,solarDeparture,solarLandmarks,validDeparture} from './solar-departure.mjs';
import {outboundPlanets,flybyStep,levelKuiper,solarFlybys} from './solar-flyby.mjs';

const {lerp,smoothstep,clamp}=T.MathUtils;
export const LY=299792.458*31557600/AU_KM;
export const solarDiameter=2*bodies[0].km/AU_KM;
const m31=localGroup[0].pos;
// Frame the local neighbourhood relative to the Sun–M31 baseline.
const right=m31.clone().normalize().negate();
const back=new T.Vector3(0,1,0).projectOnPlane(right).normalize();
const up=new T.Vector3().crossVectors(back,right);
const broadside=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(right,up,back));
// Express the shallow, landscape Milky Way shot in the same axes used
// to frame Andromeda, so the transition can start at exactly this pose.
const discView=new T.Quaternion().setFromEuler(new T.Euler(-.665,1.706,-.22,'YXZ'));
const discAngles=new T.Euler().setFromQuaternion(broadside.clone().invert().multiply(discView),'YXZ');
// Ease to the neighbourhood heading by the time the disc is framed.
// The Local Group uses this same heading for the full withdrawal.
const virgoTurn=.50;
function discHeading(angles,seconds,portrait){
  const arc=portrait?smoothstep(85,82.5,100)*smoothstep(seconds,82.5,85):
    smoothstep(85,77,100)*(rampArea(seconds-77,2)-rampArea(seconds-83,2))/6;
  const bearing=(portrait?1.15:discAngles.y)*(1-arc);
  const tilt=portrait?-.06*(1-smoothstep(seconds,76,87)):
    lerp(discAngles.x,.71,smoothstep(seconds,77,85));
  const roll=portrait?1.49:lerp(discAngles.z,.235,arc);
  return angles.set(tilt,bearing,roll,'YXZ');
}
// Eye positions in millions of light years along the Local Group axes.
const trackPoint=([x,y,z])=>right.clone().multiplyScalar(x).addScaledVector(up,y).addScaledVector(back,z).multiplyScalar(1e6);
// The dedicated ?explore=needle close-up has its own camera track.
const needleTrack=new T.CatmullRomCurve3([
  [5.96,2.47,32.22],[14.99,-2.04,35.74],
  [21.36,-2.52,39.38],[28.22,-3.71,41.16],[31.8,-5.19,44.36],[35.27,-6.13,48.55],
  [38.45,-5.92,51.85],[41.58,-5.53,55.4],[44.41,-5.25,58.53],[47,-5,61.2]
].map(trackPoint));
// Rigidly reorient the eye path about NGC 4565. The closest approach
// (t=.4671) is along the apparent major axis, and at t=.49 the eye is
// about one degree below the disc. The view orientation does not turn.
const needlePass=new T.Quaternion(.00106718,-.36727918,.31543887,.87498753).normalize();
function needleFlyby(t,eye,turn){
  needleTrack.getPoint((15*t-6)/9,eye);
  const skim=1-smoothstep(t,.50,.595);
  if(skim>0)eye.sub(needleCentre).applyQuaternion(turn.identity().slerp(needlePass,skim)).add(needleCentre);
  return eye;
}
// A single line between the two map views. Ramp up the logarithmic
// zoom over six seconds, then ease into the Virgo overview.
function retreat(seconds,start,end,eye,finish,shot,plane){
  eye.copy(m31).multiplyScalar(groupPivot(shot,start)).addScaledVector(shot.back,start);
  finish.copy(virgoCentre).addScaledVector(shot.exit,end);
  // Freeze the boundary at departure. Stars already behind the eye
  // belong to the faint background for the entire trip.
  plane.normal.subVectors(finish,eye).normalize();
  plane.constant=-plane.normal.dot(eye);
  const depth=start+finish.dot(shot.back)-eye.dot(shot.back);
  const t=clamp(seconds-journey[8][0],0,29);
  const progress=(rampArea(t,6)-.78*rampArea(t-12,14))/(rampArea(29,6)-.78*rampArea(17,14));
  const ratio=(depth-start)/start;
  const u=Math.expm1(Math.log1p(ratio)*progress)/ratio;
  eye.lerp(finish,u);
  // Change heading just once in proportion to the apparent zoom.
  const angle=u*depth/lerp(start,depth,u);
  return angle+.16*angle*(1-angle);
}
const axisX=new T.Vector3(1,0,0),axisZ=new T.Vector3(0,0,1);
const galacticNorth=new T.Vector3(0,1,0).applyQuaternion(galacticFrame);
// SDSS stellar thin-disc scale height and length (Jurić et al. 2008).
// These set the scale for replacing the Sun's sky with the 3D disc, not
// a physical edge. The sight line and the lens do not change this weight.
const pcLy=3.26156;
export const R0=8160*pcLy; // kpc scale of the ESA reconstruction, Sun at (0.5, 0.704).
export function solarSkyWeight(heightLy,inPlaneLy){
  const separation=Math.hypot(heightLy/(300*pcLy),inPlaneLy/(2600*pcLy));
  // Even on an in-plane course the Sun's fixed panorama becomes inaccurate
  // once displacement is appreciable relative to the Galactic centre.
  const baseline=Math.hypot(heightLy,inPlaneLy)/R0;
  return (1-smoothstep(separation,.08,1.8))*(1-smoothstep(baseline,.04,.16));
}
// Keep the flight path independent of the gentle pan past the nearby
// stars. The miss distance controls how quickly Proxima enters the field.
const centauri=new T.Quaternion().setFromEuler(new T.Euler(.024,2.344,-.68,'YXZ')).premultiply(galacticFrame);
const nearView=centauri.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(-.106,-.102,0,'YXZ')));
const sirius=centauri.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(-.05,-.12,0,'YXZ')));
// Pan slightly toward the receding Sun, with no roll about the optical axis.
const stellarPanAxis=new T.Vector3(.4,-1,0).normalize();
const beltView=levelKuiper(nearView.clone());
// Look out of the plane toward the next leg. Swing about a transverse
// camera axis, so the exit has no roll and no independent sky animation.
const exitAxis=new T.Vector3(-Math.sin(25*RAD),-Math.cos(25*RAD),0);
// Start the dedicated Sun route with the same horizon as the belt.
export const sunDeparture=levelKuiper(centauri.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(-.09,.048,0,'YXZ'))));
export const horizonLy=46.5e9;
export const stages=[
  ['earth','地球','日地平均距离约 1 AU'],
  ['solar','太阳系','海王星轨道半径约 30 AU'],
  ['kuiper','柯伊伯带','距太阳约 30 至 50 AU'],
  ['oort','奥尔特云','冰质小天体分布示意 · 最远约 1.6 光年'],
  ['nearby','太阳附近的恒星','最近的恒星比邻星距太阳约 4.2 光年'],
  ['orion','猎户座旋臂','太阳在英仙臂与人马臂之间'],
  ['galaxy','银河系','银盘直径约 10 万光年 · 约为太阳直径的 6800 亿倍'],
  ['local','银河系近邻','距离从太阳量起 · 拖动可换角度观察'],
  ['group','本星系群','太阳到仙女座星系约 248 万光年 · 约 25 个银盘直径'],
  ['virgo','室女座星系团','距太阳约 5380 万光年 · 部分暗弱星系为模拟'],
  ['laniakea','拉尼亚凯亚超星系团','跨度约 5.2 亿光年 · 暖色标示本超星系团所在区域'],
  ['web','宇宙网','近邻宇宙 · 星系巡天与密度重建，细丝为模拟'],
  ['universe','可观测宇宙','今天的直径约 930 亿光年']
];
export const lastStop=stages.length-1;
const localStart=6.55;
const upper=lastStop+.35;
// Elapsed seconds, waypoint and incoming/outgoing velocity in stops/sec.
// Keep a nonzero log-distance velocity across both galactic waypoints.
// One stop covers less log distance here than on the approach to Orion.
const journey=[
  [0,0,.048],[18,1,.07],[22,2,.095],[35,3,.075],[43,4,.052],
  [66,5,.048],[77,6,.117],[85,7,.106],[92,8,.052],[112,8.75,.030],[121,9,.044],
  [143,10,.055],[161,11,.042],[191,12,0]
];
// Camera-space baseline at the local stop, before the pivot leaves the disc.
const localPan=smoothstep(7,6.85,7.63);
function groupShot(portrait){
  const angles=discHeading(new T.Euler(),journey[7][0],portrait);
  const q=new T.Quaternion().setFromEuler(angles).premultiply(broadside);
  const back=axisZ.clone().applyQuaternion(q);
  const from=m31.clone().add(new T.Vector3(0,0,R0)).applyQuaternion(q.clone().invert());
  const delta=new T.Quaternion().setFromUnitVectors(back,virgoCentre.clone().normalize());
  const bend=Math.acos(clamp(delta.w,-1,1))*2;
  const finish=q.clone().premultiply(new T.Quaternion().slerp(delta,Math.min(1,virgoTurn/bend)));
  const z=m31.dot(back);
  return {q,back,from,z,flat:Math.sqrt(m31.lengthSq()-z*z),finish,exit:axisZ.clone().applyQuaternion(finish)};
}
// Equal screen offsets even though M31 lies farther along the sightline.
// Project each endpoint and the ruler ticks at their own depths.
function groupPivot(shot,dist){
  return .5*(1+shot.z/(dist+Math.hypot(dist,shot.z)));
}
const localWide=groupShot(false),localTall=groupShot(true);
// Ease down to 40% through the Sun, Centauri and the nearby catalogue.
// Integrating smoothstep keeps the same camera path on playback, seek
// and resume. By Orion the original speed is restored, 18 seconds later.
function rampArea(time,length){
  if(time<=0)return 0;
  if(time>=length)return time-length/2;
  const u=time/length;
  return length*u**3*(1-u/2);
}
// Spend the eight seconds saved at the Local Group in the populated
// part of the crossing. Integrating the speed leaves the first nine
// seconds, the last seven seconds and the separate Needle pass intact.
const previewDuration=journey.at(-1)[0]+18;
const crossingExtra=8;
export const tourDuration=previewDuration+crossingExtra;
const virgoArrival=8.81;
function pathTime(seconds,preview){
  const time=seconds-.6*(rampArea(seconds-31,4)-rampArea(seconds-60,6));
  if(preview)return time;
  const t=time-journey[8][0]-9;
  return time-crossingExtra*(rampArea(t,4)-rampArea(t-17,4))/17;
}
function levelAt(seconds,preview){
  const time=pathTime(seconds,preview);
  for(let j=1;j<journey.length;j++){
    const [t1,b,v1]=journey[j];
    if(time>t1)continue;
    const [t0,a,v0]=journey[j-1],dt=t1-t0,u=(time-t0)/dt;
    return lerp(a,b,u*u*(3-2*u))+dt*u*(1-u)*((1-u)*v0-u*v1);
  }
  return lastStop;
}
function timeAt(level,preview){
  let low=0,high=preview?previewDuration:tourDuration;
  for(let k=0;k<28;k++){
    const mid=(low+high)/2;
    if(levelAt(mid,preview)<=level)low=mid;else high=mid;
  }
  return low;
}
const finite=Number.isFinite;
export function validCosmic(v){
  if(v==null)return true;
  return (v.departure?validDeparture(v):[0,3,-1].includes(v.source))&&[v.start,v.level,v.span,v.x,v.y,v.invF,v.sky,v.turn,v.tilt,v.dx,v.dy].every(finite)&&
    v.level>=(v.free?.deep?0:v.start)&&v.start>=0&&v.start<3&&v.level<=upper&&v.span>0&&v.sky>0&&v.invF>=0&&
    Array.isArray(v.q)&&v.q.length===4&&v.q.every(finite)&&Math.abs(Math.hypot(...v.q)-1)<1e-5&&
    Array.isArray(v.offset)&&v.offset.length===3&&v.offset.every(finite)&&validFreeCamera(v.free);
}

// A monotone Hermite spline in log distance. Shorter intervals (Neptune
// to the belt) get their own time on the track without a speed discontinuity.
export function logSpan(stops,level){
  const last=stops.length-1,i=Math.min(last-1,Math.floor(level)),u=level-i;
  const slope=j=>{
    const a=stops[j]-stops[j-1],b=stops[j+1]-stops[j];
    return j===0?b:j===last?a:2*a*b/(a+b);
  };
  if(u>1)return stops[last]+(u-1)*slope(last);
  return lerp(stops[i],stops[i+1],u*u*(3-2*u))+
    u*(1-u)*((1-u)*slope(i)-u*slope(i+1));
}
export function cosmicZoom(){
  const camera=new T.PerspectiveCamera();
  const depart=solarDeparture(),landmarks=solarLandmarks(),fly=solarFlybys(beltView);
  const tracking=new T.Vector3(),direction=new T.Vector3(),baseline=new T.Vector3();
  const departurePlane=new T.Plane();
  const target=new T.Vector3(),arm=new T.Vector3(),angles=new T.Euler(0,0,0,'YXZ');
  const base=new T.Quaternion(),extra=new T.Quaternion();
  const north=new T.Vector3();
  const manual=freeCamera(),freeTarget=new T.Vector3(),freeQ=new T.Quaternion();
  const keys=new Set();
  const stop=()=>keys.clear();
  let lastPose=null,joining=null,dolly=false;
  let view=null,goal=0,playing=false,seeking=false,leaving=false,overshoot=0;
  let elapsed=0,pace=1,stops,lastWidth=1,lastHeight=1;
  let frameInterval=1/60,delayed=0;
  function begin(source,pose,eye,f,w,h,zoom,physicalRatio=null,planet=null,moon=null){
    stop();
    landmarks.reset();
    lastPose=joining=null;
    const size=Math.min(w,h),span=pose.dist*size/(f*AU)*(physicalRatio??1);
    const start=source>=0?0:clamp(1+Math.log(span/67)/Math.log(2),1,2.06);
    view={source,uniform:physicalRatio!==null,measuring:false,start,level:start,span,x:pose.x,y:pose.y,invF:eye.isOrthographicCamera?0:size/f,
      sky:(pose.skyFocal??skyFocal(w,h,zoom)*(pose.lens??1))/size,q:eye.quaternion.toArray(),
      offset:pose.target.toArray(),turn:0,tilt:0,dx:0,dy:0};
    if(planet)planDeparture(view,planet,eye.isOrthographicCamera,physicalRatio,moon,w,h);
    stops=scaleStops(w,h,view);
    playing=seeking=leaving=false;goal=start;overshoot=0;
  }
  function reset(){stop();view=stops=lastPose=joining=null;playing=seeking=leaving=dolly=false}
  const copy=data=>({...data,departure:data.departure&&{...data.departure},free:copyFreeCamera(data.free)});
  function restore(data){
    reset();
    landmarks.reset();
    if(data&&validCosmic(data)){
      view=copy(data);goal=data.level;
      stops=scaleStops(lastWidth,lastHeight,view);
    }
  }
  function guided(instant){
    stop();
    if(instant)joining=null;
    else if(view.free)joining={from:view.free,time:0};
    delete view.free;
  }
  function hold(){
    goal=view.level;playing=seeking=leaving=dolly=false;
  }
  function look(){
    const s=take();
    if(s)s.look=!s.look;
    stop();
  }
  function key(code,down){
    if(!down){keys.delete(code);return}
    if(code!=='Shift'){
      const s=take();
      if(s)s.look=true;
    }
    keys.add(code);
  }
  function travel(dt){
    const step=Math.min(dt,.06)*(keys.has('Shift')?3:1),amount=Math.min(lastWidth,lastHeight)*step*.53;
    const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b));
    const forward=axis('KeyW','KeyS'),right=axis('KeyD','KeyA'),up=axis('KeyE','KeyQ');
    if(forward)wheel(Math.exp(-forward*step*1.5),false,.5,.5);
    if(right||up)drag(-right*amount,up*amount,lastWidth,lastHeight,true);
  }
  function adopt(focus){
    hold();joining=null;
    view.free=manual.adopt(lastPose,focus,lastWidth,lastHeight);
    view.free.deep=focus.length()>20000*AU;
  }
  function take(){
    if(!view.free&&lastPose){
      view.free=manual.capture(lastPose,lastWidth,lastHeight);
      // Orthographic entry is represented by a distant perspective eye.
      // Use a finite lens while retaining its exact focal-plane scale.
      if(view.free.lens>16)view.free.lens=2.4;
      joining=null;
    }
    if(playing||seeking||dolly)hold();
    return view.free;
  }
  function seek(n,instant=false){
    landmarks.reset();
    dolly=false;
    guided(instant);
    playing=leaving=false;
    delete view.needlePass;
    goal=clamp(n,view.start,upper);
    if(instant)view.level=goal;
    seeking=goal!==view.level;
  }
  function toggle(){
    if(!view)return;
    if(dolly){hold();return}
    if(view.free?.core&&lastPose?.coreDistance<30000){flyTo(100000*LY);return}
    goal=view.level;playing=!(playing||seeking);seeking=leaving=false;
    if(playing){
      guided(false);elapsed=timeAt(view.level,view.needlePass);
      frameInterval=1/60;delayed=0;
    }
  }
  function anchor(u,v,hit){
    const s=take();
    if(s){
      // Keep the subpixel centre while the pointer stays on the same
      // marker, including the gap between the label and the resolved disc.
      if(s.solar&&s.sunU===u&&s.sunV===v&&(!hit||hit.solar&&hit.centre&&!hit.sunSpan))return;
      const current=scaleAt(view.level);
      manual.anchor(s,Math.exp(current),lastWidth,lastHeight,u,v,hit?.skyOnly?null:hit);
      s.skyOnly=!!hit?.skyOnly;
      s.lockU=u;s.lockV=v;
      if(s.skyOnly){
        s.ice=0;s.solar=s.core=false;
        return;
      }
      s.solar=!!hit?.solar;
      s.sunU=s.solar&&hit.centre?u:null;
      s.sunV=s.solar&&hit.centre?v:null;
      if(hit){
        s.core=!!hit.core;
        if(hit.galaxy){
          s.galaxy=hit.galaxy;
          s.outerLevel=Math.max(view.level,s.outerLevel||0,7);
        }else if(hit.core||hit.solar||hit.ice){
          delete s.galaxy;delete s.outerLevel;
        }
        s.ice=hit.ice||0;
        s.iceIndex=hit.iceIndex;
        s.deep=!s.solar&&(!!s.ice||hit.point.length()>20000*AU||view.level<view.start);
        if(s.solar&&(hit.sunSpan||Math.abs(s.ratio-1)>.00001||view.level<view.start)){
          // The nominal field may still be measured at a different star.
          // Rebase both ends of the pending gesture to the Sun's depth,
          // keeping the eye, pixel ray and unconsumed travel intact.
          const travel=scaleAt(goal)-current+(leaving?overshoot:0);
          if(hit.sunSpan){
            view.source=0;
            delete view.departure;
            view.offset=[0,0,0];
            view.span=hit.sunSpan;
            stops[0]=Math.log(view.span);
          }
          const actual=current+Math.log(s.ratio);
          view.level=levelFor(actual);
          const distance=scaleAt(view.level);
          s.ratio=Math.exp(actual-distance);
          const wanted=distance+travel;
          goal=levelFor(wanted);
          leaving=wanted<scaleAt(view.start);
          overshoot=leaving?wanted-scaleAt(view.start):0;
        }
      }
    }
  }
  function levelFor(logValue){
    let lo=view.free?.deep?0:view.start,hi=upper;
    if(logValue<=scaleAt(lo))return lo;
    if(logValue>=scaleAt(hi))return hi;
    for(let i=0;i<42;i++){
      const mid=(lo+hi)/2;
      if(scaleAt(mid)<logValue)lo=mid;else hi=mid;
    }
    return (lo+hi)/2;
  }
  function focusCore(point,q,span){
    hold();joining=null;
    view.free={q:q.toArray(),point:point.toArray(),x:.5,y:.485,u:.5,v:.485,
      lens:1.9,sky:1.9,ratio:1,core:true,deep:true};
    goal=view.level=levelFor(Math.log(span));
  }
  function focusGalaxy(member){
    hold();joining=null;
    const portrait=lastWidth<lastHeight;
    const point=member.pos.clone().multiplyScalar(LY*AU).applyQuaternion(galacticFrame);
    const lens=Math.max(lastWidth*.94,lastHeight*1.08)/Math.min(lastWidth,lastHeight);
    // Individual previews in the galaxy's own frame. The Needle is
    // just off the plane so the near dust lane silhouettes the bulge.
    const [inclination,roll,extent,outerLevel=7]={
      m31:[1.15,-.31,1.70],m33:[.64,.37,2.31],lmc:[.43,.38,2.38],smc:[.25,-.36,2.38],
      NGC4565:[92*RAD,-.14,3.5,8.5]
    }[member.id];
    const q=galacticFrame.clone().multiply(member.rotation)
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(Math.PI+inclination,0,roll+(portrait?1.57:0),'XYZ')));
    view.free={q:q.toArray(),point:point.toArray(),x:.5,y:.48,u:.5,v:.48,
      lens,sky:lens,ratio:1,deep:true,galaxy:member.id,outerLevel};
    goal=view.level=levelFor(Math.log(extent*member.radius*LY*(portrait?1.13:1)));
  }
  function focusIce({point,ice,iceIndex}){
    hold();joining=null;
    const radial=point.clone().normalize();
    const tangent=new T.Vector3().crossVectors(radial,axisZ).normalize();
    const back=tangent.addScaledVector(radial,-.32).normalize();
    const right=radial.projectOnPlane(back).normalize();
    const up=new T.Vector3().crossVectors(back,right);
    const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(right,up,back));
    q.multiply(new T.Quaternion().setFromAxisAngle(axisZ,.56));
    view.free={q:q.toArray(),point:point.toArray(),x:.5,y:.47,u:.5,v:.47,
      lens:1.45,sky:1.45,ratio:1,ice,iceIndex,deep:true};
    goal=view.level=levelFor(Math.log(3.8*ice/AU));
  }
  function flyTo(span){
    hold();dolly=true;
    goal=levelFor(Math.log(span/view.free.ratio));
  }
  function wheel(factor,decade=false,u,v,hit){
    // A gesture takes over at the current camera, even midway through a
    // multi-stop jump. Subsequent wheel events accumulate their full travel.
    if(playing||seeking||dolly)goal=view.level;
    playing=seeking=dolly=false;
    // Solve for physical scale, not a fraction of the next named waypoint.
    // A 2:1 pinch doubles the field at 1 AU, 100 ly and 100,000 ly alike.
    if(!stops)return;
    if(u!==undefined)anchor(u,v,hit);
    else take();
    let wanted=scaleAt(goal)+(leaving?overshoot:0)+Math.log(factor);
    if(view.free?.core)wanted=Math.max(wanted,Math.log(.31/(view.free.lens*view.free.ratio)));
    if(view.free?.skyOnly&&factor<1){
      wanted=Math.max(wanted,scaleAt(view.level)+Math.log((view.free.scope||1)/64));
    }
    if(view.free?.ice&&factor<1){
      const s=view.free;
      wanted=Math.max(wanted,Math.min(scaleAt(view.level),Math.log(2.35*s.ice/(s.lens*s.ratio*AU))));
    }
    leaving=!view.free?.deep&&!decade&&wanted<scaleAt(view.start);
    // Keep wheel travel received while the camera is still easing back to
    // the local system. A reversed gesture first cancels that travel.
    overshoot=leaving?wanted-scaleAt(view.start):0;
    goal=levelFor(wanted);
  }
  function scaleStops(w,h,v){
    lastWidth=w;lastHeight=h;
    const side=Math.min(w,h),aspect=w/h,compact=w<700&&h>500;
    const shortPhone=1-smoothstep(h,575,750);
    const pitch=clamp((aspect<1?.8:.665)+v.tilt,-1.57,1.57);
    const full=LY*Math.max(139000*side/w,(102000+46000*smoothstep(Math.abs(pitch),.7,1.51))*side/h);
    const nearby=LY*(aspect<1?Math.max(352000+74000*shortPhone,(compact?655000:585000)*aspect):
      Math.max(380000,460000/aspect));
    const group=LY*Math.max(1200000,side/Math.max(w,h)*(aspect<1?4560000+1650000*shortPhone:3680000));
    const virgo=LY*(aspect<1?16300000:15300000);
    const basin=LY*mpcLy*(aspect<1?167:154),web=LY*mpcLy*(aspect<1?466:442);
    // The horizon is a sphere, so frame its tangent cone, not a flat disk.
    const focal=Math.max(w*.87,h*1.09)*(aspect<1?.78-.09*shortPhone:Math.min(.93,.79*aspect));
    const diameter=Math.min(.89*w,h*(h<=500?.62:.68));
    const horizon=LY*horizonLy*Math.hypot(2*side/diameter,side/focal);
    return [v.source>=0?v.span:2.4,67,134,252000,26*LY,18100*LY,full,nearby,group,virgo,basin,web,horizon].map(Math.log);
  }
  function scaleAt(n){
    if(n<view.start&&view.start>0)return lerp(Math.log(.01),Math.log(view.span),n/view.start);
    const entry=1-smoothstep(n,view.start,view.start+.64);
    const correction=view.source>=0?0:Math.log(view.span)-logSpan(stops,view.start);
    // Open the field slightly ahead of the turn. The remap is monotone
    // with unit slope at the two named views, including on wide screens.
    const lead=.16*smoothstep(n,7.13,7.62)*(1-smoothstep(n,7.62,8));
    return logSpan(stops,n+lead)+entry*correction;
  }
  function drag(dx,dy,w,h,pan){
    const s=take();
    if(s){
      s.solar=false;
      delete s.lockU;delete s.lockV;
      manual.drag(s,Math.exp(scaleAt(view.level)),w,h,dx,dy,pan);
      return;
    }
    if(pan){
      view.dx=clamp(view.dx+dx/w,-.4,.4);
      view.dy=clamp(view.dy+dy/h,-.36,.36);
    }else{
      view.turn-=dx*3.35/Math.min(w,h);
      view.tilt=clamp(view.tilt+dy*3.35/Math.min(w,h),-2.2,1.58);
    }
  }
  // There is no dolly destination on the distant sky. Cancel the physical
  // displacement with the lens while keeping the chosen pixel stationary.
  // On reacquiring a body, ease back to normal perspective as it approaches.
  function skyLensStep(s,travel){
    const before=s.scope||1;
    const next=clamp(before*Math.exp(s.skyOnly?travel:-Math.abs(travel)),1,64);
    const ratio=next/before;
    s.x=s.u+(s.x-s.u)*ratio;
    s.y=s.v+(s.y-s.v)*ratio;
    s.lens*=ratio;s.sky*=ratio;
    s.scope=next;
    if(next===1&&travel<0)s.skyOnly=false;
  }
  function advance(dt){
    if(!view)return;
    if(keys.size)travel(dt);
    if(joining){
      joining.time+=dt;
      if(joining.time>=.85)joining=null;
    }
    if(dolly){
      const current=scaleAt(view.level),gap=scaleAt(goal)-current;
      const step=Math.min(dt*2.7,Math.abs(gap)*(1-Math.exp(-dt*9)));
      if(Math.abs(gap)<.001){view.level=goal;dolly=false}
      else view.level=levelFor(current+step*Math.sign(gap));
    }else if(playing){
      // After an isolated missed refresh, avoid a large jump in distance.
      // Recover the time over several frames. A steady lower refresh rate
      // still plays at the selected pace. The simulation clock is separate.
      const step=Math.min(Math.max(1/24,frameInterval*1.65),dt+Math.min(delayed,.09*dt));
      delayed=clamp(delayed+dt-step,0,.12);
      frameInterval+=(dt-frameInterval)*.12;
      let travelTime=step*pace;
      if(view.departure?.route&&elapsed<22){
        travelTime=flybyStep(view.departure,elapsed,travelTime);
      }else if(view.departure&&elapsed<22)travelTime=landmarks.tick(travelTime,lastPose);
      const duration=view.needlePass?previewDuration:tourDuration;
      elapsed=Math.min(duration,elapsed+travelTime);
      if(duration-elapsed<1e-6)elapsed=duration;
      view.level=goal=levelAt(elapsed,view.needlePass);
      if(elapsed>=duration)playing=false;
    }else if(!seeking&&view.level!==goal){
      // The same logarithmic response as local inspection, independent of
      // waypoint spacing. In particular the two belts are very close in
      // log scale compared with the long crossing to the nearby stars.
      const distance=scaleAt(view.level),delta=scaleAt(goal)-distance;
      const limit=Math.min(.23,8*dt);
      view.level=Math.abs(delta)<.00006?goal:levelFor(distance+clamp(delta*(1-Math.exp(-14*dt)),-limit,limit));
      if(view.free?.skyOnly||view.free?.scope>1)skyLensStep(view.free,distance-scaleAt(view.level));
    }else{
      const gap=goal-view.level;
      const step=Math.min((seeking?.45*pace:.98)*dt,Math.abs(gap)*(1-Math.exp(-dt*10)));
      view.level=Math.abs(gap)<.00012?goal:view.level+Math.sign(gap)*step;
      if(view.level===goal)seeking=false;
    }
    if(leaving&&view.level===view.start){
      leaving=false;
      // Reaching a small field elsewhere in space is not an arrival at
      // the Sun. Never teleport to a planet when examining a distant point.
      if(view.free&&lastPose?.environmentSpan>Math.max(16,view.span*4))return false;
      return true;
    }
    return false;
  }
  function frame(w,h,earth,system,planet=earth,worlds){
    const v=view,n=v.level,size=Math.min(w,h),aspect=w/h;
    const entry=1-smoothstep(n,v.start,v.start+(v.source>=0?.99:.64));
    const local=smoothstep(n,1.45,3.7);
    const overview=smoothstep(n,4.95,6);
    const q=camera.quaternion,compact=w<700&&h>500;
    const portrait=aspect<1,neighbours=smoothstep(n,6,7);
    const group=smoothstep(n,7,8);
    const needle=v.needlePass&&n>=8.425&&n<9;
    const pan=localPan*smoothstep(n,6.70,7)*(1-group);
    const shortPhone=portrait?1-smoothstep(h,575,750):0;
    stops=scaleStops(w,h,v);
    const full=Math.exp(stops[6]),span=Math.exp(scaleAt(n));
    const wide=lerp(1,portrait?.72:Math.min(.99,.87*aspect),overview);
    const field=lerp(wide,portrait?.78-.09*shortPhone:Math.min(.93,.79*aspect),neighbours);
    const passage=smoothstep(n,2.07,3)*(1-smoothstep(n,4.29,4.79));
    // Leave room below the horizontal disc for the Magellanic Clouds.
    const mapLens=Math.max(w*.87,h*1.09)*field;
    const localLens=mapLens*(1-.40*localPan-(portrait?.14:.43));
    const framing=n<=7?mapLens*(1-.40*pan-(portrait?.14:.43)*neighbours):
      needle?lerp(Math.max(.62*w,.72*h),mapLens,smoothstep(n,8.74,8.99)):
      lerp(localLens,mapLens,group);
    const lens=lerp(framing,Math.max(w*.71,h*.81),passage);
    const invF=lerp(size/lerp(Math.min(w/226,h*1.16)*380,lens,local),v.invF,entry);
    // Keep the eye just inside Proxima's distance at the Oort waypoint
    // on wide and portrait screens, then recover the original lens.
    const firstPass=smoothstep(n,2.34,3)*(1-smoothstep(n,3.14,3.82));
    let f=lerp(size/Math.max(.0002,invF),size*1.015,firstPass),dist=span*AU*f/size;

    // Make one smooth approach to Centauri from the actual entry pose.
    // Use seconds here since the short Kuiper segment runs through a full
    // level in four seconds. Keep identical poses on pause, seek and replay.
    const seconds=pathTime(playing?elapsed:timeAt(n,v.needlePass),v.needlePass);
    const shot=portrait?localTall:localWide;
    const straight=n>=8&&n<9&&!needle;
    const turn=n>6.96?retreat(n>=9?journey[10][0]:seconds,Math.exp(stops[8])*mapLens/(size*LY),
      Math.exp(stops[9])*mapLens/(size*LY),tracking,baseline,shot,departurePlane):0;
    q.copy(nearView);
    if(n<3&&!v.departure){
      // Choose the horizon once from a fixed pose, not from the changing
      // roll each frame. A rolled entry can otherwise flip at 90 degrees.
      const start=v.start?pathTime(timeAt(v.start)):0;
      const from=base.fromArray(v.q);
      if(v.source===0){
        // The Sun preset already faces the neighbourhood. It only needs
        // one small turn, complete before the first star enters.
        const belt=levelKuiper(extra.copy(nearView).slerp(from,1-smoothstep(22,start,35)));
        q.copy(from).slerp(belt,smoothstep(seconds,start,18));
        q.slerp(nearView,smoothstep(seconds,24.5,33.8));
      }else{
        // Map entries retain the existing Oort sight line and ice crossings.
        const belt=levelKuiper(extra.copy(centauri).slerp(from,1-smoothstep(22,start,35)));
        q.copy(centauri).slerp(from,1-smoothstep(seconds,start,35));
        from.slerp(belt,smoothstep(seconds,start,Math.max(18,start+2)));
        q.slerp(from,1-smoothstep(seconds,24.5,29.8));
        q.slerp(nearView,smoothstep(seconds,30.3,33.8));
      }
    }
    const d=v.departure;
    if(d&&worlds&&v.source===3&&(!d.route||!n)&&d.distance<.0019*AU){
      d.route=outboundPlanets(worlds);
      d.sunSide=direction.copy(earth).applyQuaternion(base.fromArray(v.q).invert()).x>0?1:-1;
    }
    if(seconds>44)q.slerp(sirius,smoothstep(seconds,44,50));

    // Finish the rise before the full disc resolves. Keep it level through
    // the reveal and arc around the Sun–M31 baseline as the field widens.
    if(seconds>44){
      const rise=smoothstep(seconds,44,portrait?76:71);
      if(n<7)base.setFromEuler(discHeading(angles,seconds,portrait)).premultiply(broadside);
      else if(v.needlePass&&n>=8.425){
        const yaw=virgoTurn*smoothstep(n-8,.06,.68);
        base.setFromEuler(angles.set(-.12*smoothstep(n,9,11.5),yaw,portrait?1.49:.235)).premultiply(broadside);
      }else{
        base.copy(shot.q).slerp(shot.finish,turn);
        if(n>9)base.multiply(extra.setFromAxisAngle(axisX,-.12*smoothstep(n,9,11.5)));
      }
      base.premultiply(galacticFrame);
      q.slerp(base,rise);
    }
    // Start after the close pass and clear the field before acceleration.
    // Ease into a nearly uniform angular speed, then meet the existing
    // arm reveal without changing its camera or the disc renderer.
    const rejoin=portrait?70:64;
    if(seconds>36.35&&seconds<rejoin){
      const t=seconds-36.35;
      const lift=(rampArea(t,1.5)-rampArea(t-6,1.5))/6;
      // Almost square fields include more of the upper left sky. Hold
      // the clear direction until the local sky gives way to the disc.
      const margin=3*(1-smoothstep(Math.abs(aspect-1),0,.35));
      extra.setFromAxisAngle(exitAxis,(46.5+margin)*RAD).premultiply(nearView);
      q.slerp(extra,Math.min(1,lift)*(1-smoothstep(seconds,57.5,rejoin)));
    }
    if(v.turn||v.tilt)q.multiply(extra.setFromEuler(angles.set(-v.tilt,v.turn,0)));

    // Centre the full disc before opening space on the left for M31 and M33.
    const reframe=portrait?neighbours:smoothstep(n,6.2,7);
    let x=lerp(.5,v.x,entry)+reframe*(portrait?.032+.025*shortPhone:.165);
    let y=lerp(lerp(compact?.45:.46,compact?.482:.48,local),v.y,entry)
      +overview*(portrait?.058:-.020)+reframe*(portrait?-.06-.015*shortPhone:-.11);
    x=lerp(x,.5,group)+v.dx+(portrait?0:.065)*pan;
    y=lerp(y,.48-(portrait?.035:.023)*smoothstep(n,11,12),group)+v.dy+(portrait?.084:.05)*pan;
    const isolation=v.source>=0?1-smoothstep(n,.12,.78):0;
    if(v.source===3)target.copy(earth).multiplyScalar(1-(v.uniform?smoothstep(span,.9,5.4):smoothstep(span,5,60)*smoothstep(n,.2,.88)));
    else target.fromArray(v.offset).multiplyScalar(entry);
    // The transverse displacement supplies parallax for the nearby stars.
    if(n>3.15&&n<4.55){
      const across=smoothstep(n,3.32,4.2),lift=smoothstep(n,3.15,3.81);
      direction.set((portrait?-6:-7.5)*across,-2.75*lift,0).applyQuaternion(q);
      target.addScaledVector(direction,LY*AU*(1-smoothstep(n,4,4.55)));
    }
    // Move the pivot only when both the star and nucleus can fit. The
    // observer, the marker and all stars move in one common reference frame.
    const toCentre=smoothstep(span/LY,22000,full*.95/LY);
    arm.set(0,0,-R0*toCentre);
    if(straight||needle){
      if(needle)needleFlyby(n-8,tracking,extra);
      direction.set(0,0,1).applyQuaternion(q).applyQuaternion(extra.copy(galacticFrame).invert());
      arm.copy(tracking).addScaledVector(direction,-dist/(LY*AU));
      if(needle)arm.lerp(virgoCentre,smoothstep(n,8.80,9));
    }else if(group>0&&group<1){
      // Ease the apparent separation of the Milky Way and Andromeda.
      // Solve the perspective projection for the distance to the near
      // member and the pivot fraction along the line between them.
      arm.multiplyScalar(1-group);
      const from=shot.from;
      const localSize=localLens*Math.hypot(from.x,from.y)/(localLens*Math.exp(stops[7])/(size*LY)-from.z);
      const depth8=mapLens*Math.exp(stops[8])/(size*LY);
      const near=group*mapLens*shot.flat/(depth8+Math.hypot(depth8,shot.z));
      const far=near+(1-group)*localSize;
      baseline.subVectors(m31,arm).applyQuaternion(galacticFrame).applyQuaternion(extra.copy(q).invert());
      const projected=f*Math.hypot(baseline.x,baseline.y);
      const depth=(projected+far*baseline.z)/(near+far);
      direction.set(0,0,1).applyQuaternion(q).applyQuaternion(extra.copy(galacticFrame).invert());
      const fraction=clamp(near*depth/Math.max(1,projected),0,.5);
      // The pivot moves in depth as well as sideways along this line.
      arm.lerp(m31,fraction).addScaledVector(direction,depth-fraction*baseline.z-dist/(LY*AU));
    }else if(n>=9){
      arm.copy(virgoCentre);
      // Move the pivot only once the field is wide enough. Every galaxy
      // keeps the same heliocentric position on either side of Virgo.
      if(n>9){
        const sizeMpc=span/(LY*mpcLy);
        arm.lerp(basinFocus,smoothstep(sizeMpc,5,149)).lerp(webFocus,smoothstep(n,10,11))
          .multiplyScalar(1-smoothstep(n,11,11.68));
      }
    }
    arm.multiplyScalar(LY*AU).applyQuaternion(galacticFrame);
    target.add(arm);
    // The orbit map changes focal length to frame the planets and ice.
    // Keep that dolly zoom out of the distant sky. Its rays still rotate
    // with the camera, and an explicit telescope gesture can magnify them.
    const sky=Math.min(skyFocal(w,h,1),size*v.sky);
    let skyLens=lerp(sky,size*v.sky,entry);
    let flight;
    if(d&&seconds<37){
      // The solar lens finishes settling after the heading has already
      // joined the stellar path. Don't overwrite its first pan frames.
      const heading=seconds<33.5?q:extra;
      if(worlds&&d.route){
        flight=fly(v,worlds,seconds,span,w,h,heading,target,f,skyLens);
        const reframe=(d.city?1:smoothstep(flight.time,0,8))*(1-smoothstep(n,.7,1));
        x=lerp(x,.5,reframe);y=lerp(y,lerp(.47,.5,flight.earthLock),reframe);
      }
      const path=flight??depart(v,planet,span,size,w,h,seconds,heading,target,f,skyLens);
      f=path.f;skyLens=path.sky;dist=path.distance;
      // One continuous view, including the Sun, ice, sky and nearby stars.
      if(seconds>22&&seconds<33.5)q.slerp(nearView,smoothstep(seconds,22,33.5));
    }
    // Lead into the turn toward Orion. Pivot at the eye so the sky and
    // local stars turn together without changing the Centauri flyby.
    // Blend back into the original turn before the spiral arms resolve.
    if(seconds>33.5&&seconds<40){
      const lead=smoothstep(seconds,33.5,45)*(1-smoothstep(seconds,36.35,40));
      direction.copy(axisZ).applyQuaternion(q);
      q.multiply(extra.setFromAxisAngle(stellarPanAxis,2.4*RAD*lead));
      target.addScaledVector(direction.sub(arm.copy(axisZ).applyQuaternion(q)),dist);
    }
    const s=v.free??joining?.from;
    const weight=joining?1-smoothstep(joining.time,0,.85):1;
    if(s){
      const depth=manual.apply(s,span,w,h,freeTarget,freeQ);
      q.slerp(freeQ,weight);
      if(weight===1)target.copy(freeTarget);else target.lerp(freeTarget,weight);
      dist=lerp(dist,depth,weight);
      x=lerp(x,s.x,weight);y=lerp(y,s.y,weight);
      f=lerp(f,s.lens*size,weight);skyLens=lerp(skyLens,s.sky*size,weight);
    }
    const pitch=Math.asin(clamp(north.set(0,0,1).applyQuaternion(q).dot(galacticNorth),-1,1));
    camera.position.set(0,0,dist).applyQuaternion(q).add(target).add(system);
    const displacement=direction.subVectors(camera.position,system).divideScalar(AU*LY);
    const distanceLy=displacement.length(),here=distanceLy*LY;
    const heightLy=displacement.dot(galacticNorth);
    const inPlaneLy=displacement.addScaledVector(galacticNorth,-heightLy).length();
    const environmentSpan=s?lerp(span,Math.max(span,here/(1.08*f/size))*(s.scope||1),weight):span;
    camera.aspect=aspect;
    camera.fov=2*Math.atan(h/(2*f))/RAD;
    camera.near=dist*.0007;
    camera.far=n<2.25?530+dist:n<4.5?dist*2.5+LY*AU*180000:dist+LY*AU*3150000;
    if(s)camera.far=Math.max(camera.far,here*AU+(environmentSpan>100*LY?LY*AU*3150000:530));
    if(s?.ice||s?.scope>1)camera.far=Math.max(camera.far,(here+100000)*AU);
    // A close inspection of a distant cluster still belongs to the survey,
    // even after the wheel makes the field narrower than the Virgo field.
    const rangeMpc=target.length()/(LY*AU*mpcLy);
    const surveyWeight=s?smoothstep(rangeMpc,30,50)*weight:0;
    const mapLevel=Math.max(s?.outerLevel?lerp(n,Math.max(n,s.outerLevel),weight):n,9.6*surveyWeight);
    const fieldMpc=dist*size/(f*LY*AU*mpcLy);
    if(mapLevel>6.8)camera.far=Math.max(camera.far,(s?here*AU:dist)+LY*AU*(mapLevel>10.95?horizonLy:mapLevel>8.9?620*mpcLy:245000000));
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8]=1-2*x;
    camera.projectionMatrix.elements[9]=2*y-1;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld(true);
    const icy=s?.ice&&dist<here*AU*.8;
    lastPose={camera,f,level:n,span,environmentSpan,x,y,dist,mapDist:dist,lens:1,target,isolation,solarCloseup:v.source===0?isolation:0,pitch,
        mapLevel,fieldMpc,surveyWeight,departurePlane,needlePass:needle,galaxyTarget:weight>.5?s?.galaxy:null,
      departure:v.departure&&n<2.52?v.source:null,
      passLight:!!flight,flyby:s?null:flight?.flyby,flybyTime:s?undefined:flight?.time,incoming:s?null:flight?.incoming,
      flybyChapter:s?null:flight?.chapter,
      lunarDeparture:v.departure?.lunar,
      polarDeparture:!!v.departure?.polar,
      // A map locator and its label fade together beyond the nearby stars.
      // The ruler can temporarily recover the Sun as a distance reference.
      sunMarkerWeight:(v.measuring?1:1-smoothstep(environmentSpan/LY,36,128))*
        (1-smoothstep(mapLevel,localStart-.2,localStart)),
      // A close-up selected on the outer map retains its parent mapLevel.
      neighbourWeight:smoothstep(mapLevel,6.4,6.88),
      galaxyLabelWeight:smoothstep(mapLevel,localStart,localStart+.15),
      iceDetail:!!icy&&dist<18*s.ice*f/size,iceIndex:s?.ice?s.iceIndex:undefined,
      planetTransition:isolation>0,skyFocal:skyLens,skyWeight:solarSkyWeight(heightLy,inPlaneLy),
      catalogueWeight:1-smoothstep(Math.log(distanceLy),Math.log(1.8),Math.log(620)),
      paths:1-smoothstep(span,151,535),belt:smoothstep(span,59,127)*(1-smoothstep(span,164,630))*Math.min(1,174/span),
      stage:icy||s?.skyOnly?3:n<.56&&v.source>=0?0:n<1.52?1:n<2.49&&span<960?2:n<3.51?3:n<4.8?4:n<5.51?5:n<localStart?6:mapLevel<7.6?7:mapLevel<virgoArrival?8:9};
    if(lastPose.flybyChapter&&n<1)lastPose.stage=lastPose.flybyChapter==='outbound'?1:0;
    if(s?.galaxy&&weight>.5)lastPose.stage=mapLevel<7.6?7:mapLevel<virgoArrival?8:9;
    if(mapLevel>8.9&&(fieldMpc>18||surveyWeight>.1))lastPose.stage=fieldMpc<275?10:fieldMpc<5000?11:12;
    // The Sun is the only locator once the planets contract into a
    // cluster. Keep this choice on pause and on manual camera takeover.
    lastPose.solarOverview=lastPose.stage===1||lastPose.stage===2;
    return lastPose;
  }
  function observe(planets,moon,w,h){
    if(playing&&!joining&&lastPose?.departure&&!view.departure.route)landmarks.observe(lastPose,planets,moon,w,h);
  }
  return {begin,frame,observe,seek,wheel,drag,advance,reset,toggle,restore,hold,anchor,take,adopt,focusCore,focusIce,focusGalaxy,flyTo,look,key,stop,
    get touring(){return playing},
    get returnFactor(){return Math.exp(overshoot)},
    get pace(){return pace},cyclePace(){pace=pace===1?.5:pace===.5?2:1;return pace},
    snapshot:()=>view&&copy(view),get current(){return view},get playing(){return playing||seeking||dolly},
    get moving(){return !!view&&(playing||dolly||leaving||!!joining||view.level!==goal||keys.size>Number(keys.has('Shift')))}};
}
