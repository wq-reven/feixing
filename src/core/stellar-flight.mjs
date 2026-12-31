import {Euler,MathUtils,Quaternion,Vector3} from 'three';
import {galacticFrame} from '../astronomy/frames.mjs';
import {AU} from '../astronomy/orbits.mjs';
import {LY} from './cosmic-zoom.mjs';

const {lerp,smoothstep}=MathUtils;
const axis=new Vector3(0,0,-1);
const unit=AU*LY;
export const localRange=12; // nominal distance from the fictional barycentre, AU
export const logDistance=(start,end,t)=>start*Math.pow(end/start,t);

// The local camera shares the same sky basis as the galaxy renderer. Put
// the Sun in open sky to the left of the orbits by turning the observer.
export function solarRay(width,height,bg){
  const x=width<height?.19:.16,y=width<height?.24:.31;
  return new Vector3((2*x-1)*bg.w+bg.x,(1-2*y)*bg.h+bg.y,-1).normalize();
}
function localLens(w,h){
  const compact=w<=650&&h>500;
  const top=compact?87:Math.max(h<501?58:88,h*.121);
  const bottom=compact?149:Math.max(h<501?63:107,h*.161);
  const extent=MathUtils.clamp(.915*h/w,.46,.86);
  return {w:extent*w/h,h:extent,x:0,y:extent*(top-bottom)/h};
}
function setLens(pose,x,y,f,height){
  const camera=pose.camera;
  pose.x=x;pose.y=y;
  pose.f=pose.skyFocal=f;
  camera.fov=2*Math.atan(height/(2*f))*180/Math.PI;
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[8]=1-2*x;
  camera.projectionMatrix.elements[9]=2*y-1;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld(true);
}
function centred(q,direction){
  const forward=axis.clone().applyQuaternion(q);
  return q.clone().premultiply(new Quaternion().setFromUnitVectors(forward,direction));
}
export function stellarFlight(){
  const destination=new Vector3(),delta=new Vector3(),orbit=new Quaternion();
  const skyDirection=new Quaternion(),inverse=new Quaternion();
  const sun={x:0,y:0,ray:new Vector3(),visible:false};
  let start=0;
  // Freeze the view *actually displayed* when wheel or pinch takes over.
  // Keep camera and sky lenses separate, as in the planet inspection view.
  const seen={eye:new Vector3(),q:new Quaternion()};
  let locked=null,requested=false;
  function remember(pose,size){
    const side=Math.min(size.x,size.y);
    seen.eye.copy(pose.camera.position);seen.q.copy(pose.camera.quaternion);
    seen.x=pose.x;seen.y=pose.y;seen.lens=pose.f/side;seen.sky=pose.skyFocal/side;
  }
  function lock(local){
    if(locked)return;
    requested=true;
    if(!seen.lens)return;
    const dir=seen.eye.clone().sub(destination).normalize().applyQuaternion(seen.q.clone().invert());
    const align=local?seen.q.clone().multiply(local.eye.quaternion.clone().invert()):new Quaternion();
    locked={...seen,q:seen.q.clone(),dir,align,offset:local?{...local.bg}:null};
    skyDirection.copy(seen.q);
  }
  function anchor(width,height){
    if(!locked)return null;
    const {dir,lens,x,y}=locked,f=lens*Math.min(width,height)/dir.z;
    return {x:x-dir.x*f/width,y:y+dir.y*f/height};
  }
  function steer(dx,dy,size,pan,local){
    lock(local);
    if(!locked)return;
    const side=Math.min(size.x,size.y);
    if(pan){
      const d=locked.dir;
      d.x-=dx*d.z/(locked.lens*side);d.y+=dy*d.z/(locked.lens*side);d.normalize();
    }else{
      const change=new Quaternion().setFromEuler(new Euler(-dy*3.35/side,-dx*3.35/side,0,'YXZ'));
      locked.q.copy(seen.q).multiply(change);
      if(local)locked.align.copy(locked.q).multiply(local.eye.quaternion.clone().invert());
      else skyDirection.copy(locked.q);
    }
  }
  function locateSun(camera,size){
    const v=sun.ray.copy(camera.position).negate().normalize().applyQuaternion(inverse.copy(camera.quaternion).invert());
    const m=camera.projectionMatrix.elements;
    sun.x=(1-m[8]+m[0]*v.x/Math.max(.0001,-v.z))*size.x*.5;
    sun.y=(1+m[9]-m[5]*v.y/Math.max(.0001,-v.z))*size.y*.5;
    sun.visible=v.z<0&&sun.x>18&&sun.x<size.x-18&&sun.y>64&&sun.y<size.y-80;
  }
  function aim(pose,star,progress,localSky,size){
    const camera=pose.camera,w=size.x,h=size.y;
    destination.copy(star).applyQuaternion(galacticFrame).multiplyScalar(unit);
    pose.catalogueWeight=lerp(pose.catalogueWeight??1,1,smoothstep(progress,.06,.59));
    delta.subVectors(destination,camera.position);
    start=delta.length()/AU;
    if(requested&&!locked){remember(pose,size);lock(localSky)}
    if(locked){
      if(localSky)camera.quaternion.multiplyQuaternions(locked.align,localSky.eye.quaternion);
      else camera.quaternion.copy(locked.q);
      const d=distance(progress)*AU;
      camera.position.copy(locked.dir).applyQuaternion(camera.quaternion).multiplyScalar(d).add(destination);
      camera.near=d*.0007;
      const bg=localSky?.bg;
      if(bg&&!locked.offset)locked.offset={...bg};
      const b=locked.offset,side=Math.min(w,h);
      const x=locked.x+(bg?b.x/(2*b.w)-bg.x/(2*bg.w):0);
      const y=locked.y+(bg?bg.y/(2*bg.h)-b.y/(2*b.h):0);
      const mag=bg?b.h/bg.h:1;
      setLens(pose,x,y,side*locked.lens*mag,h);
      pose.skyFocal=side*locked.sky*mag;
      pose.skyWeight=lerp(pose.skyWeight,1,smoothstep(progress,.06,.59));
      pose.proximaProgress=progress;
      locateSun(camera,size);remember(pose,size);
      return;
    }
    const facing=centred(camera.quaternion,delta.normalize());
    if(!localSky){
      const ray=solarRay(w,h,localLens(w,h)).applyQuaternion(facing);
      const toSun=destination.clone().negate().normalize();
      skyDirection.copy(facing).premultiply(new Quaternion().setFromUnitVectors(ray,toSun));
    }
    const centre=smoothstep(progress,0,.14),arc=smoothstep(progress,.13,.75);
    const end=localSky?.eye.quaternion??skyDirection;
    orbit.copy(facing).slerp(end,arc);
    camera.quaternion.slerp(orbit,centre);
    const range=distance(progress);
    camera.position.set(0,0,range*AU).applyQuaternion(orbit).add(destination);
    camera.near=range*AU*.0007;
    const bg=localSky?.bg??localLens(w,h);
    const x=lerp(lerp(pose.x,.5,centre),.5-bg.x/(2*bg.w),arc);
    const y=lerp(lerp(pose.y,.5,centre),.5+bg.y/(2*bg.h),arc);
    // Enter with the map and sky lenses exactly as they were on screen.
    const f=lerp(pose.f,h/(2*bg.h),arc);
    const sky=lerp(pose.skyFocal,h/(2*bg.h),arc);
    pose.skyWeight=lerp(pose.skyWeight,1,smoothstep(progress,.06,.59));
    pose.proximaProgress=progress;
    setLens(pose,x,y,f,h);
    pose.skyFocal=sky;
    locateSun(camera,size);
    remember(pose,size);
  }
  function distance(p){return logDistance(start||30*LY,localRange,p)}
  // Initially look from Proxima toward the Sun. Once clear of the local
  // stars, arc into the familiar ecliptic view and meet the normal trip
  // camera exactly at the Solar System stop.
  function homeward(size,arrival){
    const startQ=seen.q.clone(),towards=destination.clone().negate().normalize();
    const facing=centred(startQ,towards);
    const startLens={x:seen.x,y:seen.y,sky:seen.sky};
    const sunDistance=destination.length();
    let fixed=null;
    function takeOver(){
      if(fixed)return;
      const dir=seen.eye.clone().normalize().applyQuaternion(seen.q.clone().invert());
      fixed={...seen,q:seen.q.clone(),dir};
    }
    function aimSun(pose,t){
      const cam=pose.camera;
      const side=Math.min(size.x,size.y);
      if(fixed){
        const f=side*fixed.lens;
        const d=lerp(sunDistance,Math.min(sunDistance,pose.span*AU*fixed.lens/fixed.dir.z),smoothstep(t,.15,.48));
        cam.quaternion.copy(fixed.q);
        cam.position.copy(fixed.dir).applyQuaternion(fixed.q).multiplyScalar(d);
        cam.near=d*.0007;
        pose.dist=pose.mapDist=d*fixed.dir.z;
        pose.skyWeight=1;pose.solarArrival=t;
        setLens(pose,fixed.x,fixed.y,f,size.y);
        pose.skyFocal=side*fixed.sky;
        return;
      }
      const aim=smoothstep(t,0,.22),arc=smoothstep(t,.21,.96);
      const blend=smoothstep(t,.16,.46);
      const d=lerp(sunDistance,Math.min(sunDistance,pose.dist),blend);
      cam.quaternion.copy(startQ).slerp(facing,aim).slerp(arrival,arc);
      cam.position.set(0,0,d).applyQuaternion(orbit.copy(facing).slerp(arrival,arc));
      cam.near=d*.0007;
      pose.dist=pose.mapDist=d;
      pose.skyWeight=1;
      pose.solarArrival=t;
      const f=lerp(side*startLens.sky,pose.f,blend),skyFocal=pose.skyFocal;
      setLens(pose,lerp(startLens.x,pose.x,aim),lerp(startLens.y,pose.y,aim),f,size.y);
      pose.skyFocal=lerp(side*startLens.sky,skyFocal,blend);
      remember(pose,size);
    }
    return {aim:aimSun,takeOver,get manual(){return !!fixed},x:sun.x/size.x,y:sun.y/size.y};
  }
  return {skyDirection,sun,aim,homeward,distance,lock,anchor,steer,destination,get manual(){return !!locked},
    get logSpan(){return Math.log((start||30*LY)/localRange)}};
}
