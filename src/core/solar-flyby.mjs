import {Vector3,Quaternion,MathUtils} from 'three';
import {AU} from '../astronomy/orbits.mjs';
import {PLUTO} from '../astronomy/bodies.mjs';
import {skyFocal} from './sky.mjs';

// Indices into the physical planet + satellite array, not menu ids.
const moon=PLUTO+1;
const {smoothstep,lerp}=MathUtils;
const xAxis=new Vector3(1,0,0),yAxis=new Vector3(0,1,0),zAxis=new Vector3(0,0,1);
const approach=14,between=13,exit=13;
export const flybyDuration=route=>approach+between*route.length+exit;

// Choose a single outbound sector. Look at the direction of each actual
// leg, not just the order of the orbits. Never cross to the far side of
// the Sun for another shot, or zigzag between opposite sides of Earth.
export function outboundPlanets(worlds){
  const earth=worlds[3].pos,radial=earth.clone().normalize();
  const lunar=worlds[moon].pos.clone().sub(earth).normalize();
  let best=[],score=0;
  function extend(ids,from,heading,initial,total){
    if(total>score){best=ids;score=total}
    if(ids.length===3)return;
    for(let i=(ids.at(-1)??3)+1;i<=8;i++){
      const dest=worlds[i].pos;
      const leg=dest.clone().sub(from).normalize();
      const bearing=dest.clone().sub(earth).normalize();
      if(dest.dot(radial)<.94*earth.length()||leg.dot(radial)<-.04||
         leg.dot(from)<0||heading&&leg.dot(heading)<.58||
         initial&&bearing.dot(initial)<.75)continue;
      const value=1+.35*bearing.dot(radial)+.24*bearing.dot(lunar)+
        (i===5||i===6?.23:0)-(heading?.5*(1-leg.dot(heading)):0);
      extend([...ids,i],dest,leg,initial??bearing,total+value);
    }
  }
  extend([],earth,null,null,0);
  return best;
}

// A single shot from the ice through the lunar orbit and a sequence of
// close passes. The ephemeris keeps advancing. Only the ids are fixed at
// departure so a planet moving across the angle cutoff cannot change shots.
export function solarFlybys(){
  const initial=new Quaternion(),sunView=new Quaternion(),turn=new Quaternion();
  const a=new Quaternion(),b=new Quaternion(),aim=new Quaternion();
  const radial=new Vector3(),bearing=new Vector3(),light=new Vector3();
  const eye=new Vector3(),next=new Vector3(),axis=new Vector3(),tmp=new Vector3();
  const at=(route,i)=>i===0?moon:route[i-1];
  function viewAt(out,body,side){
    out.setFromUnitVectors(radial,bearing.copy(body.pos).normalize()).multiply(sunView);
    // Leave the Sun outside the composition beyond the Moon. This puts
    // the terminator across the surface instead of repeating a thin
    // backlit crescent for each world.
    const mars=body.en==='Mars';
    out.multiply(turn.setFromAxisAngle(yAxis,-side*(mars?.22:.12)))
      .multiply(turn.setFromAxisAngle(xAxis,mars?-.59:-.97));
    const angle=out.angleTo(sunView);
    if(angle>1.24)out.slerp(sunView,1-1.24/angle);
    return out;
  }
  // Depth in equatorial radii. The minimum speed is at the resolved
  // three-quarter framing, a little AFTER the limb enters from the side.
  function pass(out,world,rotation,side,t,portrait){
    const ring=world.en==='Saturn'?1.68:1;
    const depth=4.7+1.48*Math.sinh(.82*(MathUtils.clamp(t,-1.77,9)-2.3));
    const mars=world.en==='Mars',lunar=world.en==='Moon';
    const z=Math.max(0,depth);
    const x=lunar?2.22+.12*z:mars?2.15-.055*z:1.50+.04*z;
    const y=lunar?.15:mars?1.58-.11*z:1.87-.22*z;
    // Rotate the impact parameter towards the long axis on a phone.
    // The eye clears the surface by exactly the same distance.
    const tilt=portrait*(lunar?1.28:mars?.63:.37);
    const c=Math.cos(tilt),s=Math.sin(tilt);
    return out.set(-side*(x*c-y*s),x*s+y*c,depth).multiplyScalar(world.rad*ring)
      .applyQuaternion(rotation).add(world.pos);
  }
  function join(t){
    const u=MathUtils.clamp(t,0,1);
    const near=u**5,far=(1-u)**5;
    return near/(near+far);
  }
  return function sample(v,worlds,seconds,span,w,h,q,target,regularF,regularSky){
    const d=v.departure,route=d.route,earth=worlds[3],luna=worlds[moon];
    const size=Math.min(w,h),duration=flybyDuration(route);
    const portrait=1-smoothstep(w/h,.62,1.1);
    const time=seconds*duration/18;
    const side=d.sunSide;
    const blend=smoothstep(seconds,22,37);
    const lens=Math.min(skyFocal(w,h,1)/size,v.sky);
    const opening=smoothstep(time,1,approach-3);
    const f=size*Math.exp(lerp(-Math.log(v.invF),Math.log(lens),opening));
    const focal=lerp(f,regularF,blend);
    radial.copy(earth.pos).normalize();
    initial.fromArray(v.q);
    // Let the Sun enter on one side and leave the other for the flyby.
    // Transport the existing camera frame, including its roll.
    const glide=1-smoothstep(time,9,18.5);
    light.set(side*Math.min(.585,.315*w/(size*lens))*(1+.18*glide),.065-.09*glide-.47*portrait,1).normalize();
    sunView.setFromUnitVectors(tmp.copy(light).applyQuaternion(initial),radial).multiply(initial);
    let distance=span*AU*focal/size;
    let flyby=null,incoming=null;
    if(time<approach){
      aim.copy(initial).slerp(sunView,smoothstep(time,1,approach-3.3));
      const u=time/approach;
      const lunarRange=tmp.subVectors(luna.pos,earth.pos).length();
      const drift=.19*smoothstep(time,4.6,9);
      const radius=Math.exp(lerp(Math.log(d.distance),Math.log(lunarRange),u*(1-(1-u)**3)-drift));
      axis.copy(zAxis).applyQuaternion(aim);
      // Leave one sphere of influence before bending round the other.
      // Interpolating the eye along a chord can cut straight through the
      // Moon when its phase changes. Interpolate direction and range apart.
      const arc=smoothstep(time,approach-4.05,approach-1.7);
      turn.setFromUnitVectors(axis,tmp.normalize());
      axis.applyQuaternion(a.identity().slerp(turn,arc));
      eye.copy(earth.pos).addScaledVector(axis,radius);
      const swing=smoothstep(time,approach-2.7,approach-1.05);
      if(swing>0){
        pass(next,luna,sunView,side,time-approach,portrait).sub(luna.pos);
        const near=next.length(),far=eye.sub(luna.pos).length();
        turn.setFromUnitVectors(eye.normalize(),next.normalize());
        eye.applyQuaternion(a.identity().slerp(turn,swing));
        const fraction=smoothstep(time,approach-2.25,approach-.21);
        eye.multiplyScalar(Math.exp(lerp(Math.log(far),Math.log(near),fraction))).add(luna.pos);
      }
      distance=lerp(eye.distanceTo(earth.pos),eye.distanceTo(luna.pos),smoothstep(time,10.8,13.8));
    }else{
      const i=Math.min(route.length,Math.floor((time-approach)/between));
      const t=time-approach-i*between,body=worlds[at(route,i)];
      if(i===0)a.copy(sunView);else viewAt(a,body,side);
      aim.copy(a);
      pass(eye,body,a,side,t,portrait);
      if(t<7.7)flyby=body;
      if(i<route.length){
        const dest=worlds[at(route,i+1)];
        if(t>between-3.6)incoming=dest;
        viewAt(b,dest,side);
        aim.slerp(b,smoothstep(t,3.6,between-.25));
        pass(next,dest,b,side,t-between,portrait);
        // Bend the offset continuously before accelerating across an AU.
        // Blending world positions directly would whip a still-resolved
        // Moon across the screen in the first few frames of the transfer.
        const u=MathUtils.clamp((t-5.1)/(between-5.65),0,1);
        const from=u<=.5?body:dest,to=u<=.5?dest:body;
        const delta=u<=.5?u:1-u;
        const track=u<=.5?eye:next;
        const gap=axis.subVectors(to.pos,from.pos).length();
        const offset=track.sub(from.pos).length();
        turn.setFromUnitVectors(track.normalize(),axis.normalize());
        const arc=smoothstep(delta,0,.5);
        track.applyQuaternion(b.identity().slerp(turn,arc));
        eye.copy(track).multiplyScalar(lerp(offset*(1-arc),gap,join(delta))).add(from.pos);
      }else{
        // Rejoin the original log-scale tour at the solar-system stop.
        // Follow a continuous outward arc and bring the Sun to centre.
        const ease=smoothstep(t,3.8,exit);
        b.setFromUnitVectors(tmp.copy(zAxis).applyQuaternion(a),bearing.copy(body.pos).normalize()).multiply(a);
        aim.slerp(b,ease);
        if(ease===1)eye.copy(bearing).multiplyScalar(distance);
        else if(t>5.1){
          const radius=eye.sub(body.pos).length();
          const u=(t-5.1)/(exit-5.1);
          turn.setFromUnitVectors(eye.normalize(),bearing);
          eye.applyQuaternion(b.identity().slerp(turn,smoothstep(u,0,1)));
          const travel=Math.max(radius,distance-body.pos.length());
          eye.multiplyScalar(lerp(radius,travel,join(u))).add(body.pos);
        }
      }
      if(seconds<18){
        // Keep near clipping and the manual camera pivot local to a
        // resolved body even when the Sun is several AU behind it.
        const anchor=eye.distanceTo(body.pos);
        distance=i<route.length?Math.min(anchor,eye.distanceTo(worlds[at(route,i+1)].pos)):
          lerp(anchor,distance,smoothstep(t,7,exit));
      }
    }
    // Finish on the fixed Centauri orientation before the next pan begins.
    q.slerp(aim,1-smoothstep(seconds,22,35));
    target.lerp(eye.addScaledVector(axis.copy(zAxis).applyQuaternion(aim),-distance),1-blend);
    return {f:focal,sky:lerp(f,regularSky,blend),distance,flyby,incoming,time};
  };
}
