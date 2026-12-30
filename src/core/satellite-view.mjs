import {Vector3,Quaternion,Euler,MathUtils} from 'three';
import {satelliteDimensions} from '../astronomy/satellites.mjs';
const {clamp,lerp,smoothstep}=MathUtils;
const rotation=new Quaternion(),angles=new Euler(0,0,0,'YXZ'),offset=new Vector3(),target=new Vector3();

// A moon's local +X points at its primary. Frame the pair by projecting
// the true separation. The lens changes with the orbit, never the radii.
export function moonFrame(m,mode,w,h,frame){
  const pair=mode==='parent',small=w<=700&&h>500;
  const length=m.u.distanceR.value;
  const radius=frame.radius*(pair?.56:.98);
  const x=pair?(small?.749:.766):frame.nx;
  const y=pair?(small?.388:.55):frame.ny;
  const host=(m.parent===6?.112:.205)*Math.min(w,h);
  const f=pair?Math.max(Math.min(w,h)*.57,length*host*1.12):Math.max(h*.99,w*.625);
  const d=Math.hypot(1,f/radius);
  const theta=Math.atan((x-(small?.285:.451))*w/f);
  const turn=theta+Math.asin(clamp(Math.sin(theta)*d*m.u.radiusR.value/length,0,.96));
  return {x,y,radius,f,d,turn};
}

export function moonAngles(m,mode,frame){
  if(mode==='parent')return {yaw:-Math.PI/2-frame.turn,pitch:m.parent===6?.073:.036,roll:-.21};
  if(mode==='far')return {yaw:-Math.PI/2,pitch:.15,roll:0};
  const s=m.u.sunward.value;
  if(mode==='backlit'){
    // Place the Sun just outside the limb, including at high subsolar
    // latitudes, by moving along a great circle normal to the Sun ray.
    const turn=Math.asin(1/frame.d)+.013+1.6*m.u.sunSize.value;
    offset.set(s.z,0,-s.x).normalize().multiplyScalar(Math.sin(turn)).addScaledVector(s,-Math.cos(turn));
    return {yaw:Math.atan2(offset.x,offset.z),pitch:Math.asin(offset.y),roll:0};
  }
  // The initial view is oblique enough to show relief near the terminator.
  const polarJet=m.en==='Enceladus'||m.en==='Triton';
  return {yaw:Math.atan2(s.x,s.z)+.56,pitch:polarJet?-.08:clamp(Math.asin(s.y)+.14,-1.4,1.4),roll:0};
}

// Keep a wheel approach in the rotating local frame. At the original zoom
// the eye, optical axis and off-axis projection coincide with the parent view.
export function captureApproach(m,camera,pose,focal,w,h,frame){
  angles.setFromQuaternion(rotation.copy(m.group.quaternion).invert().multiply(camera.quaternion),'YXZ');
  return {start:frame.radius/m.px,f:focal/h,x:pose.x,y:pose.y,sx:m.screen.x/w,sy:m.screen.y/h,
    yaw:angles.y,pitch:-angles.x,roll:angles.z};
}
// A satellite opened by name has no previous wide shot. Reconstruct the
// parent frame from its current camera basis, including the user's roll.
// Reuse the ordinary approach in reverse, without moving the live camera.
export function parentApproach(m,host,camera,scale,w,h,frame,parent){
  const dims=satelliteDimensions(m,host,scale);
  const r=dims.radius*host.rad;
  const distance=Math.hypot(host.rad,parent.f*host.rad/parent.radius);
  const axis=dims.axis*(m.orbit.axisKm??m.axisKm)/m.axisKm;
  offset.subVectors(m.pos,host.pos).multiplyScalar(axis*host.rad/m.axis)
    .applyQuaternion(rotation.copy(camera.quaternion).invert());
  // A direct near-side lunar view looks straight down the Earth–Moon
  // line. Backing away along it would take the eye through Earth. Clear
  // the limb with the smallest turn that leaves both disks visible.
  const separation=Math.hypot(offset.x,offset.y);
  const clearance=host.rad*1.14+r*1.2;
  const avoid=offset.z<0&&separation<clearance;
  if(avoid){
    const axis=target.set(-offset.y,offset.x,0);
    if(separation<host.rad*1e-5)axis.set(0,1,0);
    const turn=Math.asin(Math.min(.96,clearance/offset.length()))-Math.atan2(separation,-offset.z);
    rotation.setFromAxisAngle(axis.normalize(),turn);
    offset.applyQuaternion(rotation.invert());
    rotation.invert().premultiply(camera.quaternion);
  }else rotation.copy(camera.quaternion);
  const depth=distance-offset.z;
  angles.setFromQuaternion(rotation,'YXZ');
  const start=frame.radius*Math.sqrt(Math.max(0,depth*depth-r*r))/(r*parent.f);
  return {direct:true,avoid,start:Math.max(1.01,start),f:parent.f/h,x:parent.x,y:parent.y,
    sx:parent.x+parent.f*offset.x/(w*depth),sy:parent.y-parent.f*offset.y/(h*depth),
    prior:{yaw:angles.y,pitch:-angles.x,manualRoll:angles.z,zoom:1,shiftX:0,shiftY:0,
      standOff:0,satelliteView:true,localOrbits:true,manualAim:true}};
}
export function approachBlend(entry,zoom){
  return entry?1-smoothstep(Math.log(Math.max(1,zoom)),0,Math.log(entry.start)):1;
}
export function satelliteCamera(camera,m,system,w,h,frame,zoom,yaw,pitch,roll,dx,dy,entry,blend){
  const weight=1-blend;
  const sx=entry&&!entry.direct?entry.sx:frame.x,sy=entry&&!entry.direct?entry.sy:frame.y;
  // Fade local inspection offsets back to the original framing, so the
  // last satellite frame and first parent frame agree even after a pan.
  const x=entry?lerp(sx+dx,entry.x,weight):frame.x+dx;
  const y=entry?lerp(sy+dy,entry.y,weight):frame.y+dy;
  const f0=entry?lerp(frame.f,entry.f*h,weight):frame.f;
  const lens=1/Math.min(1,zoom),f=f0*lens;
  const dist=m.rad*Math.hypot(1,f0*Math.max(1,zoom)/frame.radius);
  camera.quaternion.copy(m.group.quaternion).multiply(rotation.setFromEuler(angles.set(-pitch,yaw,roll)));
  if(entry?.avoid){
    const prior=entry.prior;
    camera.quaternion.slerp(rotation.setFromEuler(angles.set(-prior.pitch,prior.yaw,prior.manualRoll)),smoothstep(weight,0,.72));
  }
  target.copy(m.pos);
  if(entry&&weight>0){
    offset.set((entry.x-entry.sx)*w,(entry.sy-entry.y)*h,0).multiplyScalar(weight*dist/f).applyQuaternion(camera.quaternion);
    target.add(offset);
  }
  camera.position.set(0,0,dist).applyQuaternion(camera.quaternion).add(target).add(system);
  camera.near=Math.max(1e-9,dist*.002);
  camera.far=Math.max(dist*3,dist+12*m.axis);
  camera.aspect=w/h;camera.fov=2*Math.atan(.5*h/f)*180/Math.PI;
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[8]=1-2*x;
  camera.projectionMatrix.elements[9]=2*y-1;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld(true);
  return {dist,mapDist:dist,lens,skyFocal:f,x,y,target,isolation:1,solarCloseup:0,
    azimuth:yaw,pitch,roll,initial:0,planetTransition:false};
}
