import {Vector3,Quaternion,Matrix4,MathUtils} from 'three';
import {AU,RAD,TAU} from '../astronomy/orbits.mjs';
import {earthTurns} from '../astronomy/frames.mjs';
import {PLUTO,mapKm} from '../astronomy/bodies.mjs';
import {skyFocal} from './sky.mjs';
import {levelKuiper} from './solar-flyby.mjs';

const {smoothstep,lerp}=MathUtils;
const forward=new Vector3(0,0,1);
const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);

export function validDeparture(v){
  const d=v.departure;
  return v.uniform&&Number.isInteger(v.source)&&v.source>=1&&v.source<=PLUTO&&
    vector(d.ray,3)&&Math.abs(Math.hypot(...d.ray)-1)<1e-5&&vector(d.back,3)&&
    (d.city==null||v.source===3&&d.city==='shanghai')&&
    (d.limb==null||v.source===3&&vector(d.limb,2)&&d.limb.every(x=>Math.abs(x)===1))&&
    (d.route==null||v.source===3&&Math.abs(d.sunSide)===1&&Array.isArray(d.route)&&
      d.route.length<=3&&d.route.every((id,i)=>Number.isInteger(id)&&id>(d.route[i-1]??3)&&id<=8))&&
    (d.lunar==null||v.source===3&&Number.isFinite(d.lunar)&&d.lunar>0)&&
    Number.isFinite(d.distance)&&d.distance>0;
}

// Share the city preview's map coordinates, ellipsoid and rotation.
export const shanghai=[121.49,31.237];
export function cityDirection(earth,days,[lon,lat]){
  const a=TAU*(lon/360+.5+earthTurns(days));
  return new Vector3(-Math.cos(a),Math.tan(lat*RAD)*earth.flat,Math.sin(a))
    .normalize().applyQuaternion(earth.group.quaternion);
}

export function shanghaiStart(view,earth,days,w,h){
  const back=cityDirection(earth,days,shanghai);
  const north=new Vector3(0,1,0).applyQuaternion(earth.group.quaternion);
  const q=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(back,new Vector3(),north));
  // Open north-up over the Yangtze estuary. Keep roughly 425 km across
  // the long axis, within the resolution of the local day and night tiles.
  const lens=Math.min(12,3*Math.max(w,h)/Math.min(w,h));
  const distance=earth.equator*mapKm*1.2;
  const ray=back.clone(),radial=earth.pos.clone().normalize();
  if(ray.dot(radial)<0)ray.projectOnPlane(radial).normalize();
  Object.assign(view,{q:q.toArray(),x:.5,y:.5,invF:1/lens,sky:lens,
    span:distance/(lens*AU),offset:[0,0,0],
    departure:{city:'shanghai',ray:ray.toArray(),back:back.toArray(),distance}});
}

// Preserve the apparent size of the selected planet. An orthographic
// disc needs a finite eye before we can leave it.
export function planDeparture(view,body,orthographic,ratio,moon,w,h){
  let dist=view.span*AU/(view.invF||1);
  if(orthographic){
    // Keep the lunar limb round as it crosses the edge of a wide
    // monitor. Match Earth's apparent diameter with the new focal length.
    if(moon)view.sky=Math.max(view.sky,Math.min(2.8,1.36*w/Math.min(w,h)));
    dist=Math.hypot(body.rad*ratio,view.span*AU*view.sky);
    view.invF=1/view.sky;
    view.span=dist*view.invF/AU;
  }
  const q=new Quaternion().fromArray(view.q);
  let lunar;
  if(moon&&dist<moon.orbit.distanceKm*mapKm*.8){
    // Look back at Earth from BETWEEN Earth and the Moon. The true
    // Moon starts behind the eye. Offset the retreat by several lunar
    // radii so its limb sweeps into the frame without crossing the rock.
    const direction=moon.pos.clone().sub(body.pos).normalize();
    lunar=moon.orbit.distanceKm*mapKm;
    const side=moon.screen.x<view.x*w?-1:1;
    const clearance=moon.km*mapKm*(w<h?4.3:5.9);
    const dx=side*clearance,dy=.16*clearance;
    const axis=new Vector3(dx,dy,Math.sqrt(lunar*lunar-dx*dx-dy*dy));
    q.setFromRotationMatrix(new Matrix4().lookAt(direction,new Vector3(),new Vector3(0,1,0)));
    q.multiply(new Quaternion().setFromUnitVectors(axis.normalize(),forward));
    view.q=q.toArray();
  }
  const back=forward.clone().applyQuaternion(q);
  const outward=body.pos.clone().normalize();
  // If the initial camera faces the day side, continuing backwards
  // along its axis could take it through the Sun. Use the tangent on
  // that same side, with a small outward component when there is room.
  const ray=back.clone();
  if(back.dot(outward)<.035){
    ray.projectOnPlane(outward);
    const tangent=ray.length();
    if(tangent<1e-6)ray.set(1,0,0).applyQuaternion(q).projectOnPlane(outward);
    ray.normalize().addScaledVector(outward,Math.min(.0351,.62*tangent)).normalize();
  }
  view.departure={ray:ray.toArray(),back:back.toArray(),distance:dist,lunar};
}

export function solarDeparture(){
  const ray=new Vector3(),back=new Vector3(),towards=new Vector3(),pivot=new Vector3();
  const orientation=new Quaternion(),pan=new Quaternion(),belt=new Quaternion();
  return function sample(v,planet,span,size,w,h,seconds,q,target,regularF,regularSky){
    const d=v.departure;
    const t=smoothstep(seconds,22,37);
    const opening=smoothstep(v.level,.015,.79);
    const endLens=Math.min(skyFocal(w,h,1)/size,v.sky);
    // The Sun, moons, planets and background see the very same ray.
    // Open a close inspection lens continuously, never zoom the sky in
    // while the visible Solar System is shrinking.
    const lens=Math.exp(lerp(-Math.log(v.invF),Math.log(endLens),opening));
    const f=lerp(size*lens,regularF,t);
    const distance=span*AU*f/size;
    ray.fromArray(d.ray);
    back.fromArray(d.back);
    // Ease into a tangential departure from a sunlit hemisphere. Aim at
    // the actual receding body, so it cannot slide out of the first shot.
    if(d.lunar||d.city||d.polar){
      // Keep the starting location centred until the globe clears the frame.
      const start=d.lunar?d.lunar*1.85:d.distance*24;
      const bend=smoothstep(Math.log(distance/start),0,Math.log(52));
      pan.setFromUnitVectors(back,ray);
      orientation.identity().slerp(pan,bend);
      towards.copy(back).applyQuaternion(orientation);
      pivot.copy(towards).multiplyScalar(distance);
      orientation.multiply(pan.fromArray(v.q));
    }else{
      const ease=smoothstep(v.level,0,.035+.18*(1-back.dot(ray)));
      const travel=Math.max(0,distance-d.distance)*ease;
      pivot.copy(back).multiplyScalar(d.distance).addScaledVector(ray,travel);
      towards.copy(pivot).normalize();
      orientation.fromArray(v.q).premultiply(pan.setFromUnitVectors(back,towards));
    }
    const ratio=distance/Math.max(planet.length(),.000001);
    const glance=smoothstep(ratio,.09,.89)*(1-smoothstep(ratio,1.,9.));
    ray.copy(planet).normalize().multiplyScalar(.118*glance).add(towards).normalize();
    orientation.premultiply(pan.setFromUnitVectors(towards,ray));
    if(seconds>6){
      belt.setFromUnitVectors(back,ray.fromArray(d.ray)).multiply(pan.fromArray(v.q));
      orientation.slerp(levelKuiper(belt),smoothstep(seconds,6,18));
    }
    // Only the eye retreats. Changing aim must not orbit the camera
    // around the target or translate other planets towards the lens.
    pivot.add(planet)
      .addScaledVector(towards.copy(forward).applyQuaternion(orientation),-distance);
    target.lerp(pivot,1-t);
    q.copy(orientation);
    return {f,sky:lerp(size*lens,regularSky,t),distance};
  };
}

// Slow only the camera clock. Test the current projection, not a list of
// dates: a moon can be occulted and two giant planets can enter together.
export function solarLandmarks(){
  const seen=new Set();
  let age=Infinity,active=null;
  const duration=1.34;
  function reset(){seen.clear();age=Infinity;active=null}
  function tick(dt,pose){
    const mid=age+dt*.5;
    age+=dt;
    if(pose?.polarDeparture)dt*=.35+.65*smoothstep(pose.span,.00009,.00036);
    // The Moon would otherwise cross almost the whole viewport in
    // a few frames. Ease by spatial clearance on both sides of its orbit.
    if(pose?.lunarDeparture){
      const gap=pose.dist/pose.lunarDeparture-1.026;
      dt*=Math.min(1,Math.hypot(.021,gap*(gap<0?5.6:2.2)));
    }
    return dt*(1-.68*smoothstep(mid,0,.27)*(1-smoothstep(mid,duration-.27,duration)));
  }
  function observe(pose,planets,moon,w,h){
    if(!pose.departure||pose.level>1.52)return;
    function visible(b){
      if(!b.onScreen||b.depth<=0)return false;
      const {x,y}=b.screen;
      if(x<w*.085||x>w*.915||y<h*.13||y>h*.87)return false;
      return !planets.some(p=>p!==b&&p.depth>0&&p.depth<b.depth&&
        Math.hypot(p.screen.x-x,p.screen.y-y)<p.px+Math.max(9,b.px));
    }
    if(age>1.63){
      const fraction=pose.span;
      let next=null;
      if(pose.departure===3&&fraction<.013&&visible(moon)&&
         (pose.lunarDeparture?pose.level>.02:fraction>.0013))next=moon;
      else if(fraction>.34&&fraction<3&&visible(planets[0]))next=planets[0];
      else if(fraction>3){
        for(const i of [5,6,8]){
          const b=planets[i];
          if(i===pose.departure||seen.has(b)||!visible(b)||fraction<b.orbit.distanceAU*.75||
            fraction>b.orbit.distanceAU*4.5)continue;
          next=b;break;
        }
      }
      if(next&&!seen.has(next)){
        seen.add(next);active=next;age=0;
      }
    }
    if(age<duration&&visible(active)){
      pose.landmark=active;
      pose.landmarkLight=smoothstep(age,0,.32)*(1-smoothstep(age,duration-.32,duration));
    }
  }
  return {reset,tick,observe};
}
