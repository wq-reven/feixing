import {Vector3,Quaternion,Euler,MathUtils} from 'three';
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
export function approachBlend(entry,zoom){
  return entry?1-smoothstep(Math.log(Math.max(1,zoom)),0,Math.log(entry.start)):1;
}
export function satelliteCamera(camera,m,system,w,h,frame,zoom,yaw,pitch,roll,dx,dy,entry,blend){
  const weight=1-blend;
  const x=entry?lerp(entry.sx,entry.x,weight)+dx:frame.x+dx;
  const y=entry?lerp(entry.sy,entry.y,weight)+dy:frame.y+dy;
  const f0=entry?lerp(frame.f,entry.f*h,weight):frame.f;
  const lens=1/Math.min(1,zoom),f=f0*lens;
  const dist=m.rad*Math.hypot(1,f0*Math.max(1,zoom)/frame.radius);
  camera.quaternion.copy(m.group.quaternion).multiply(rotation.setFromEuler(angles.set(-pitch,yaw,roll)));
  target.copy(m.pos);
  if(entry&&weight>0){
    offset.set((x-entry.sx-dx)*w,(entry.sy+dy-y)*h,0).multiplyScalar(dist/f).applyQuaternion(camera.quaternion);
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
