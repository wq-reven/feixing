import assert from 'node:assert/strict';
import {Euler,PerspectiveCamera,Quaternion,Vector2,Vector3} from 'three';
import {cosmicZoom,LY,validCosmic,sunDeparture,tourDuration} from '../src/core/cosmic-zoom.mjs';
import {navigation} from '../src/core/navigation.mjs';
import {skyFocal} from '../src/core/sky.mjs';
import {galacticFrame} from '../src/astronomy/frames.mjs';
import {AU} from '../src/astronomy/orbits.mjs';
import {stellarFlight} from '../src/core/stellar-flight.mjs';
import {nucleus,coreView,coreSpan} from '../src/core/galactic-core.mjs';

const zero=new Vector3();
const target=new Vector3(3.044,-.139,-2.931);
const proxima=target.clone().applyQuaternion(galacticFrame).multiplyScalar(LY*AU);
// Measure the full rotation, including roll around the optical axis. A
// comparison of the endpoints alone misses a spin followed by a reversal.
for(const [w,h] of [[1536,864],[390,844]]){
  const trip=cosmicZoom(),eye=new PerspectiveCamera(),fps=60;
  eye.quaternion.copy(sunDeparture);
  trip.begin(0,{target:zero,x:.5,y:.47,dist:30},eye,1500,w,h,1,.001);
  const previous=eye.quaternion.clone(),delta=new Quaternion();
  const sky=trip.frame(w,h,zero,zero).skyFocal;
  const pole=new Vector3(0,1,0).applyQuaternion(galacticFrame),normal=new Vector3();
  let opening=0,stellar=0,roll=0,crossing=0,finale=0,peak=0;
  trip.toggle();
  for(let i=1;i<=tourDuration*fps;i++){
    trip.advance(1/fps);
    const pose=trip.frame(w,h,zero,zero),q=pose.camera.quaternion;
    if(pose.skyWeight>0)assert.ok(Math.abs(pose.skyFocal/sky-1)<1e-6,'Backdrop magnified during pullback');
    const angle=previous.angleTo(q)*180/Math.PI;
    delta.copy(previous).invert().multiply(q);
    previous.copy(q);
    peak=Math.max(peak,angle*fps);
    if(pose.belt>.2){
      normal.set(0,1,0).transformDirection(pose.camera.matrixWorldInverse);
      assert.ok(Math.abs(normal.x)<.01,'Kuiper belt is not horizontal');
    }
    if(w>h&&i>=84*fps&&i<=103*fps){
      // The disc's long axis is perpendicular to its projected pole.
      normal.copy(pole).transformDirection(pose.camera.matrixWorldInverse);
      const slope=Math.atan2(Math.abs(normal.x),Math.abs(normal.y));
      assert.ok(slope<Math.PI/10,'Milky Way tilted too far at '+i/fps+'s');
    }
    if(i<=38*fps)opening+=angle;
    else if(i<=58*fps){
      stellar+=angle;
      assert.ok(angle*fps<3.5&&Math.abs(delta.z)<.00001,'The nearby pan sped up or rolled');
    }
    if(i>95*fps)roll+=2*Math.atan2(Math.abs(delta.z),Math.abs(delta.w))*180/Math.PI;
    if(i>103*fps&&i<=110*fps)assert.ok(angle<.00001,'The local camera must hold its orientation');
    if(i>110*fps&&i<=147*fps)crossing+=angle;
    if(i>147*fps)finale+=angle;
  }
  assert.ok(opening>5&&opening<16&&peak<6,'Unexpected turn during the Sun tour');
  assert.ok(stellar>40&&stellar<48,'Expected one steady turn away from the Galactic plane');
  assert.ok(roll<11&&crossing<32&&finale<8,'Excess rotation on the galaxy map');
  trip.seek(4,true);
  const map=trip.frame(w,h,zero,zero).camera;
  const pin=proxima.clone().project(map),sun=zero.clone().project(map);
  assert.ok(Math.hypot((pin.x-sun.x)*w/2,(pin.y-sun.y)*h/2)>12,'Sun captures the Centauri pinch');
  // Match the inspection sky on the first frame even with optical zoom.
  const zoom=.94,lens=1/zoom;
  trip.begin(0,{target:zero,x:.5,y:.47,dist:30,lens},eye,1500*lens,w,h,zoom,.001);
  assert.ok(Math.abs(trip.frame(w,h,zero,zero).skyFocal-skyFocal(w,h,zoom)*lens)<1e-6);
}
{
  const trip=cosmicZoom();
  trip.begin(0,{target:zero,x:.5,y:.5,dist:30},new PerspectiveCamera(),1500,1280,780,1,.001);
  trip.seek(3,true);trip.toggle();
  const level=()=>trip.current.level;
  trip.advance(.12);
  const afterGap=level();
  for(let i=0;i<90;i++)trip.advance(1/60);
  const recovered=level();
  trip.seek(3,true);trip.toggle();
  for(let i=0;i<3;i++)trip.advance(1/60);
  assert.ok(afterGap<level(),'A missed frame caused a camera jump');
  for(let i=0;i<94;i++)trip.advance(1/60);
  trip.advance(.12-7/60);
  assert.ok(Math.abs(level()-recovered)<1e-8,'Playback lost time after a stutter');
}
// A close look at another star can leave the nominal field thousands
// of times smaller than the actual Sun-eye distance.
{
  const trip=cosmicZoom(),eye=new PerspectiveCamera(),w=1280,h=780;
  const frame=()=>trip.frame(w,h,zero,zero);
  trip.begin(-1,{target:zero,x:.55,y:.48,dist:380},eye,2000,w,h,1);
  const base=frame().span;
  trip.seek(4,true);frame();
  trip.adopt(proxima);
  trip.wheel(1e-6);
  for(let i=0;i<500&&trip.moving;i++){trip.advance(1/60);frame()}
  assert.ok(trip.current.free.deep);
  const before=frame().camera.position.clone();
  // Aim at the origin from the new location, with a non-default roll.
  eye.position.copy(before);eye.lookAt(zero);eye.rotateZ(.21);
  const saved=trip.snapshot();
  saved.free.q=eye.quaternion.toArray();
  saved.free.u=saved.free.x;saved.free.v=saved.free.y;
  saved.free.point=before.clone().addScaledVector(eye.getWorldDirection(new Vector3()),frame().dist).toArray();
  trip.restore(saved);frame();
  trip.wheel(.5,false,.55,.48,{point:zero,centre:true,solar:true});
  assert.ok(frame().camera.position.distanceTo(before)<before.length()*1e-9,'Solar pick moved the eye');
  assert.ok(!trip.current.free.deep&&validCosmic(trip.snapshot()));
  trip.wheel(.5*base/frame().span,false,.55,.48);
  let returned=false;
  for(let i=0;i<900&&trip.moving;i++){returned=trip.advance(1/60);frame()}
  assert.ok(returned&&Math.abs(trip.returnFactor-.25)<1e-6,'Solar return stuck at the previous star');
  assert.ok(frame().camera.quaternion.angleTo(eye.quaternion)<1e-6);
}
for(const physical of [false,true]){
  const sun={rad:1,pos:zero,depth:5},nav=navigation([sun]),f=physical?710:2000;
  nav.begin({body:sun,dist:5,target:zero,x:.5,y:.5,roll:0},new PerspectiveCamera(),true,physical?[sun]:null);
  const limit=Math.hypot(1,f/(.86*780));
  for(let i=0;i<16;i++){
    const factor=.8,desired=sun.depth*factor;
    const extra=nav.zoomAt(factor,.5,.5,sun,f,780);
    for(let j=0;j<120&&nav.moving();j++)nav.update(1/60,1280,780,f,0,0);
    sun.depth=nav.view.dist;
    assert.ok(Math.abs(sun.depth-Math.max(limit,desired))<1e-6,'Unsafe free approach');
    assert.ok(Math.abs(sun.depth/(extra||1)-desired)<1e-6,'Dropped wheel at lens boundary');
  }
}
for(const [w,h] of [[1280,780],[390,844],[844,390]]){
  const viewer=cosmicZoom(),eye=new PerspectiveCamera(),size=new Vector2(w,h);
  eye.quaternion.setFromEuler(new Euler(.32,-1.02,.23,'YXZ'));
  viewer.begin(0,{target:zero,x:.57,y:.48,dist:30},eye,1500,w,h,1,.001);
  const frame=()=>viewer.frame(w,h,zero,zero);
  const at=n=>{viewer.seek(n,true);return frame()};
  const project=(cam,p)=>{const v=p.clone().project(cam);return new Vector2((1+v.x)*w/2,(1-v.y)*h/2)};
  let drift=0;
  function verify(p,q,pixel){
    for(let i=0;i<1800&&viewer.moving;i++){
      viewer.advance(1/60);
      const {camera}=frame();
      drift=Math.max(drift,project(camera,p).distanceTo(pixel));
      assert.ok(camera.quaternion.angleTo(q)<1e-6,'unrequested turn');
    }
    assert.ok(!viewer.moving);
  }
  for(let n=0;n<=8;n++){
    const pose=at(n),cam=pose.camera,q=cam.quaternion.clone(),u=.72,v=.31;
    const p=new Vector3((u-pose.x)*w/pose.f,(pose.y-v)*h/pose.f,-1)
      .multiplyScalar(pose.dist).applyQuaternion(q).add(cam.position);
    const point=new Vector2(u*w,v*h);
    const r=n===8?.08:12;
    for(const f of [r,1/r]){
      viewer.wheel(f,false,u,v);
      verify(p,q,point);
    }
  }
  at(5.8);
  viewer.drag(142,-80,w,h,false);
  viewer.drag(360,-175,w,h,true);
  const free=frame(),q=free.camera.quaternion.clone();
  const saved=viewer.snapshot();
  assert.ok(validCosmic(saved));
  assert.equal(validCosmic({...saved,free:{...saved.free,point:[Infinity,0,0]}}),false);
  viewer.drag(20,15,w,h,false);
  assert.notDeepEqual(viewer.snapshot(),saved);
  viewer.restore(saved);
  assert.ok(frame().camera.quaternion.angleTo(q)<1e-6);
  viewer.look();
  const stationary=frame().camera.position.clone();
  viewer.drag(50,25,w,h,false);
  const turned=frame().camera;
  assert.ok(turned.position.distanceTo(stationary)<stationary.length()*1e-10);
  const manualQ=turned.quaternion.clone();
  viewer.key('KeyS',true);
  for(let j=0;j<24;j++){viewer.advance(1/60);frame()}
  viewer.key('KeyS',false);
  assert.ok(turned.position.distanceTo(stationary)>0);
  assert.ok(frame().camera.quaternion.angleTo(manualQ)<1e-6);
  // Descend ten orders of magnitude to the same physical point.
  const wide=at(6),origin=project(wide.camera,nucleus),direction=wide.camera.quaternion.clone();
  viewer.anchor(origin.x/w,origin.y/h,{point:nucleus,centre:true,core:true});
  viewer.flyTo(coreSpan);
  verify(nucleus,direction,origin);
  assert.ok(Math.abs(frame().span*viewer.current.free.ratio-coreSpan)<1e-6);
  assert.ok(drift<.002,'screen drift '+drift);
  viewer.focusCore(nucleus,coreView,coreSpan);
  assert.ok(frame().camera.quaternion.angleTo(coreView)<1e-6);
  const stellar=at(4),start=stellar.camera.quaternion.clone(),pin=project(stellar.camera,proxima);
  const path=stellarFlight();path.lock(null);
  for(let i=0;i<=120;i++){
    const pose=frame();
    path.aim(pose,target,i/120,null,size);
    assert.ok(pose.camera.quaternion.angleTo(start)<1e-6);
    assert.ok(project(pose.camera,proxima).distanceTo(pin)<.001);
  }
  // Test the return manually from a view in which the Sun is visible.
  const homePath=stellarFlight();
  for(let i=0;i<=100;i++)homePath.aim(frame(),target,i/100,null,size);
  const facing=homePath.skyDirection.clone();
  const back=homePath.homeward(size,new Quaternion());back.takeOver();
  for(let i=0;i<=100;i++){
    const pose=at(3-2*i/100);
    back.aim(pose,i/100);
    assert.ok(pose.camera.quaternion.angleTo(facing)<1e-6);
    assert.ok(project(pose.camera,zero).distanceTo(new Vector2(homePath.sun.x,homePath.sun.y))<.001);
  }
  console.log(w+'x'+h,'unchanged orientations, max pixel drift',drift);
}
