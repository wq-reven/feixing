import {Vector3,Quaternion,MathUtils} from 'three';
import {AU} from '../astronomy/orbits.mjs';
import {PLUTO} from '../astronomy/bodies.mjs';
import {skyFocal} from './sky.mjs';

// Indices into the physical planet + satellite array, not menu ids.
const moon=PLUTO+1;
const {smoothstep,lerp}=MathUtils;
const xAxis=new Vector3(1,0,0),yAxis=new Vector3(0,1,0),zAxis=new Vector3(0,0,1);
const up=new Vector3(),roll=new Quaternion();
// The Kuiper belt lies in the XZ plane. Align its projected pole with
// screen vertical by the shorter roll, without changing the sight line.
export function levelKuiper(view){
  up.copy(yAxis).applyQuaternion(roll.copy(view).invert());
  const angle=Math.atan2(up.y<0?up.x:-up.x,Math.abs(up.y));
  return view.multiply(roll.setFromAxisAngle(zAxis,angle));
}
const sunArrival=9.8,sunHold=12,approach=21.5,between=13,exit=13;
export const flybyDuration=route=>approach+between*route.length+exit;

// Drive the existing camera path more slowly over Shanghai. Keep the
// lens, climb and first turn on the same clock so the ground can't fall
// away faster than the camera rises. Reach normal pace at the Sun.
const climbRate=t=>lerp(.28,1,Math.min(1,t/sunArrival)**2);
export function flybyStep(departure,elapsed,dt){
  const scale=18/flybyDuration(departure.route);
  const t=elapsed/scale;
  if(departure.city==='shanghai'&&t<sunArrival){
    // Sample the midpoint for consistent timing at 0.5x, 1x and 2x.
    return dt*scale*climbRate(t+.5*dt*climbRate(t));
  }
  return dt*lerp(scale,1,smoothstep(elapsed,18,22));
}

// Ease in and out of a long turn without a fast mid-shot whip at new Moon.
function pan(t,start,end){
  const u=MathUtils.clamp((t-start)/(end-start),0,1);
  return (u<.2?2.5*u*u:u>.8?.8-2.5*(1-u)**2:u-.1)/.8;
}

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

// A single shot from Earth through the lunar orbit and a sequence of
// close passes. The ephemeris keeps advancing. Only the ids are fixed at
// departure so a planet moving across the angle cutoff cannot change shots.
export function solarFlybys(beltView){
  const initial=new Quaternion(),sunView=new Quaternion(),moonView=new Quaternion(),turn=new Quaternion();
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
  function pass(out,world,rotation,departure,t,portrait){
    const ring=world.en==='Saturn'?1.68:1;
    const mars=world.en==='Mars',lunar=world.en==='Moon';
    const depth=4.7+1.48*Math.sinh(.82*(MathUtils.clamp(t,-1.77,9)-2.3));
    const z=Math.max(0,depth);
    const x=lunar?2.22+.12*z:mars?2.15-.055*z:1.50+.04*z;
    const y=lunar?.15:mars?1.58-.11*z:1.87-.22*z;
    // Rotate the impact parameter towards the long axis on a phone.
    // The eye clears the surface by exactly the same distance.
    const tilt=lunar?.54+.72*portrait:portrait*(mars?.63:.37);
    const c=Math.cos(tilt),s=Math.sin(tilt);
    // Select the sunlit side of the limb once. The lunar phase and the
    // light on Earth remain those of the running ephemeris.
    if(lunar&&!departure.limb){
      const fromSun=tmp.copy(world.pos).applyQuaternion(turn.copy(rotation).invert());
      departure.limb=[fromSun.x>0?-1:1,fromSun.y>0?-1:1];
    }
    const sx=lunar?departure.limb[0]:-departure.sunSide,sy=lunar?departure.limb[1]:1;
    return out.set(sx*(x*c-y*s),sy*(x*s+y*c),depth).multiplyScalar(world.rad*ring)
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
    const opening=smoothstep(time,1,sunArrival);
    const lunarTime=time-approach;
    // After the climb, keep the wide lens through the entire lunar pass.
    const f=size*Math.exp(lerp(-Math.log(v.invF),Math.log(lens),opening));
    const focal=lerp(f,regularF,blend);
    radial.copy(earth.pos).normalize();
    initial.fromArray(v.q);
    // Let the Sun drift into view and settle before turning towards the
    // Earth-Moon line. Parallel transport preserves the incoming roll.
    const glide=1-smoothstep(time,8.6,sunHold);
    light.set(side*Math.min(.585,.315*w/(size*lens))*(1+.10*glide),.065-.06*glide-.47*portrait,1).normalize();
    sunView.setFromUnitVectors(tmp.copy(light).applyQuaternion(initial),radial).multiply(initial);
    const lunarRange=bearing.subVectors(luna.pos,earth.pos).length();
    moonView.setFromUnitVectors(axis.copy(zAxis).applyQuaternion(sunView),bearing.normalize()).multiply(sunView);
    let distance=span*AU*focal/size;
    let flyby=null,incoming=null;
    if(time<approach){
      const firstTurn=Math.min(4.2,sunArrival-2.55*initial.angleTo(sunView));
      aim.copy(initial).slerp(sunView,pan(time,firstTurn,sunArrival));
      aim.slerp(moonView,pan(time,sunHold,approach-1.4));
      axis.copy(zAxis).applyQuaternion(aim);
      // Join the offset pass while both points are on the near side.
      const pause=Math.max(d.distance,.165*lunarRange);
      const rise=lerp(Math.log(d.distance),Math.log(pause),smoothstep(time,0,sunArrival));
      const radius=Math.exp(lerp(rise,Math.log(.90*lunarRange),smoothstep(time,sunHold,approach-.5)));
      eye.copy(earth.pos).addScaledVector(axis,radius);
      const swing=smoothstep(lunarTime,-2.65,-1.05);
      if(swing>0){
        pass(next,luna,moonView,d,lunarTime,portrait);
        eye.lerp(next,swing);
      }
      distance=lerp(eye.distanceTo(earth.pos),eye.distanceTo(luna.pos),smoothstep(lunarTime,-2.7,-.2));
    }else{
      const i=Math.min(route.length,Math.floor(lunarTime/between));
      const t=lunarTime-i*between,body=worlds[at(route,i)];
      if(i===0)a.copy(moonView);else viewAt(a,body,side);
      aim.copy(a);
      pass(eye,body,a,d,t,portrait);
      if(t<7.7)flyby=body;
      if(i<route.length){
        const dest=worlds[at(route,i+1)];
        if(t>between-3.6)incoming=dest;
        viewAt(b,dest,side);
        aim.slerp(b,i===0?pan(t,3.6,between-.25):smoothstep(t,3.6,between-.25));
        pass(next,dest,b,d,t-between,portrait);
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
        // Finish turning off the Moon before a long, nearly tangential
        // first leg magnifies its sunward component.
        const arc=smoothstep(delta,0,i===0&&u<.5?.32:.5);
        track.applyQuaternion(b.identity().slerp(turn,arc));
        eye.copy(track).multiplyScalar(lerp(offset*(1-arc),gap,join(delta))).add(from.pos);
      }else{
        // Rejoin the original log-scale tour at the solar-system stop.
        // Follow a continuous outward arc and bring the Sun to centre.
        const settle=exit+.5*duration/18;
        const ease=pan(t,3.8,settle);
        aim.slerp(beltView,ease);
        if(t>=exit)eye.copy(zAxis).applyQuaternion(aim).multiplyScalar(distance);
        else if(t>5.1){
          bearing.copy(body.pos).normalize();
          const radius=eye.sub(body.pos).length();
          const u=(t-5.1)/(exit-5.1);
          turn.setFromUnitVectors(eye.normalize(),bearing);
          // With no planet ahead the lunar offset can point sunward.
          // Bend it outwards before covering interplanetary distances.
          eye.applyQuaternion(b.identity().slerp(turn,smoothstep(u,0,i===0?.46:1)));
          const travel=Math.max(radius,distance-body.pos.length());
          eye.multiplyScalar(lerp(radius,travel,join(u))).add(body.pos);
          // Bend the eye out onto the stellar track at constant solar
          // radius for each sample. Never cut back through the planets.
          b.copy(a).slerp(beltView,pan(exit,3.8,settle));
          turn.setFromUnitVectors(bearing,axis.copy(zAxis).applyQuaternion(b));
          eye.applyQuaternion(b.identity().slerp(turn,smoothstep(u,.24,1)));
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
    // The close pass offsets the eye to clear the Moon. Keep Earth on
    // the optical axis until arrival, then ease out of tracking as the
    // lunar limb enters. Neither the focal length nor the orbit changes.
    const earthLock=1-smoothstep(lunarTime,0,3.6);
    if(earthLock>0&&lunarTime>-2.65){
      turn.setFromUnitVectors(axis.copy(zAxis).applyQuaternion(aim),tmp.subVectors(eye,earth.pos).normalize());
      aim.premultiply(a.identity().slerp(turn,earthLock));
    }
    q.copy(aim);
    target.lerp(eye.addScaledVector(axis.copy(zAxis).applyQuaternion(aim),-distance),1-blend);
    const chapter=time<sunArrival-.6?'start':time<sunHold?'sun':lunarTime<6.5?'pair':'outbound';
    return {f:focal,sky:lerp(f,regularSky,blend),distance,flyby,incoming,time,chapter,earthLock};
  };
}
