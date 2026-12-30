import * as T from 'three';
import {MOON,PLUTO} from '../astronomy/bodies.mjs';
import {ringAngle} from '../planets/rings.mjs';

// Relative to the direction of sunlight. The last four pairs give the two
// endpoints for azimuth, elevation, disk radius and horizontal composition.
export const shots=[
  [3, '地球 · 晨昏线', 14, [1.74,.68],[.25,-.14],[.64,.34],[.68,.43]],
  [MOON,'月球 · 环形山', 11, [-.32,-1.45],[.31,.03],[.36,.76],[.37,.61]],
  [4, '火星 · 赤色荒原', 12, [-1.25,-.31],[-.31,.46],[.47,.32],[.42,.57]],
  [5, '木星 · 云带风暴', 15, [.32,-1.1],[-.33,.09],[.81,.38],[.39,.55]],
  [6, '土星 · 卡西尼缝', 14, [-1.12,-.42],[.48,-.01],[.236,.39],[.42,.57]],
  [6, '土星 · 掠过环面', 12],
  [8, '海王星 · 蓝色风暴', 11, [.56,1.7],[-.18,.24],[.42,.51],[.53,.38]],
  [PLUTO,'冥王星 · 冰原', 13, [-.52,.46],[.08,-.02],[.51,.28],[.6,.49]]
];
const {clamp,lerp}=T.MathUtils;
const up=new T.Vector3(0,1,0),v=new T.Vector3(),sun=new T.Vector3(),inv=new T.Quaternion();
export function spaceCamera(camera,b,centre,w,h,shot,time){
  const portrait=w<h,ring=!shot[3];
  const t=clamp(time/shot[2],0,1);
  // Nonzero endpoint velocity keeps the dolly moving through the cut.
  const k=t*(.32+.68*t*(3-2*t));
  const sample=pair=>lerp(pair[0],pair[1],k);
  const f=ring?.755*Math.max(h,w*.67):1.44*Math.max(h,w*.65);
  camera.fov=2*Math.atan(.5*h/f)*180/Math.PI;
  camera.up.copy(up);
  let x=.5,y=.5;
  sun.copy(b.pos).normalize().negate();
  if(ring){
    sun.applyQuaternion(inv.copy(b.group.quaternion).invert());
    const r=1.739;
    const a=Math.atan2(-sun.z,sun.x)+.71+ringAngle(time/1440,r);
    const altitude=lerp(.063,.014,k)+.003*Math.sin(5*k);
    v.set(Math.cos(a)*r,altitude,-Math.sin(a)*r).applyQuaternion(b.group.quaternion);
    camera.position.copy(centre).addScaledVector(v,b.rad);
    camera.quaternion.setFromEuler(new T.Euler(lerp(-.17,-.026,k),
      a+Math.PI/2+lerp(1.03,.42,k),lerp(-.18,.055,k),'YXZ'))
      .premultiply(b.group.quaternion);
  }else{
    if(b.en==='Moon')sun.copy(b.u.sunward.value).applyQuaternion(b.group.quaternion);
    const a=Math.atan2(sun.x,sun.z)+sample(shot[3]);
    const e=sample(shot[4]),r=sample(shot[5])*Math.min(w,h);
    const d=Math.hypot(1,f/r)*b.rad;
    v.set(Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e));
    camera.position.copy(centre).addScaledVector(v,d);
    camera.lookAt(centre);
    camera.rotateZ((.5-k)*.17+Math.sin(t*Math.PI)*.045);
    x=.5+(sample(shot[6])-.5)*(portrait?.7:1);
    y=.502+.058*Math.sin(3.142*(k-.55));
  }
  const dist=camera.position.distanceTo(centre);
  camera.near=b.rad*(ring?.00022:.01);
  camera.far=Math.max(550,dist+500);
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[8]=1-2*x;
  camera.projectionMatrix.elements[9]=2*y-1;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld(true);
  return {dist,mapDist:dist,x,y,skyFocal:f,lens:1,target:b.pos,
    isolation:1,solarCloseup:0,azimuth:0,pitch:0,roll:0,initial:0,planetTransition:false};
}
