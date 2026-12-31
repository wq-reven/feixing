import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {Group,PerspectiveCamera,SphereGeometry,Vector2,Vector3} from 'three';
import {openViewer} from './viewer.mjs';
import {cosmicZoom,LY,validCosmic} from '../src/core/cosmic-zoom.mjs';
import {AU} from '../src/astronomy/orbits.mjs';
import {buildFields} from '../src/core/star-fields.mjs';
import {oortCloud} from '../src/core/oort-cloud.mjs';

const width=1360,height=820;
const {ice}=await buildFields({LY});
assert.equal(ice.pos.length,36400*3);
// The outer population must occupy the whole sphere, independently of
// the inner flattened component and the observer's viewing direction.
const moments=[0,0,0];
let outer=0;
for(let i=0;i<ice.pos.length/3;i++){
  const r=ice.light[i*4];
  if(r*LY<24000)continue;
  for(let k=0;k<3;k++)moments[k]+=(ice.pos[i*3+k]/r)**2;
  outer++;
}
assert.ok(outer>15000&&moments.every(v=>Math.abs(v/outer-1/3)<.01));
const origin=new Vector3(),size=new Vector2(width,height),group=new Group();
const stub=new SphereGeometry();
const cloud=oortCloud(group,ice,{value:size},{value:1},{link(){}},()=>stub);
const trip=cosmicZoom();
trip.begin(3,{target:origin,x:.5,y:.5,dist:25},new PerspectiveCamera(),1700,width,height,1,.0001);
const frame=()=>{
  const pose=trip.frame(width,height,origin,origin);
  cloud.update(pose,origin,1,1);
  return pose;
};
trip.seek(3,true);
frame();
assert.equal(group.children.filter(a=>a.visible).length,1,'Only the distant cloud is needed here');
// This sample passes close to the Sun on the eased approach to Centauri.
// Project the rock itself so the picking and occultation tests share a ray.
trip.seek(2.64,true);
const initial=frame();
const q=initial.camera.quaternion.clone();
const rock=33302;
const ndc=new Vector3().fromArray(ice.pos,rock*3).multiplyScalar(AU*LY).project(initial.camera);
const x=Math.round(width*(1+ndc.x)*.5),y=Math.round(height*(1-ndc.y)*.5);
const hit=cloud.pick(x,y);
assert.ok(hit?.ice>0,'Missed a resolved rock on the way out');
assert.equal(hit.iceIndex,rock);
const depth=hit.point.clone().applyMatrix4(initial.camera.matrixWorldInverse).z;
const step=()=>{
  for(let i=0;i<360&&trip.moving;i++){
    assert.ok(!trip.advance(1/60),'Unexpected return to the planet map');
    const pose=frame();
    assert.ok(validCosmic(trip.snapshot()));
    assert.ok(pose.camera.quaternion.angleTo(q)<1e-6);
  }
  assert.ok(!trip.moving);
  return frame();
};
trip.wheel(.066,false,x/width,y/height,hit);
const near=step();
assert.ok(near.iceDetail);
assert.ok(Math.abs(near.dist+depth*.066)<.001);
assert.ok(near.sunCovered,'An opaque rock should cover the Sun here');
trip.wheel(1/.066,false,x/width,y/height,cloud.pick(x,y));
const back=step();
assert.ok(Math.abs(back.dist+depth)<.01);
assert.ok(!back.sunCovered);
const pick=cloud.sample();
trip.focusIce(pick);
for(const density of [.36,.63,1]){
  cloud.update(frame(),origin,1,density);
  assert.ok(cloud.pick(width*.5,height*.47)?.point.distanceTo(pick.point)<.001);
}
trip.wheel(.00001,false,.5,.47,cloud.pick(width*.5,height*.47));
for(let i=0;i<360&&trip.moving;i++){trip.advance(1/60);frame()}
assert.ok(frame().dist>=2.349*pick.ice,'Camera entered the mesh');
console.log('Oort field, outbound approach, occultation and reverse zoom OK');

const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const errors=[];
  const p=await browser.newPage({viewport:{width,height}});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-500))});
  await openViewer(p,{timeout:60000});
  await p.goto(new URL('?view=oort&detail=ice&at=20261230T12:00:00',p.url()).href);
  await p.waitForSelector('#loading.done',{state:'attached',timeout:40000});
  assert.match(await p.innerText('#tripTitle strong'),/冰质天体/);
  const pixels=()=>p.evaluate(async()=>{
    window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const gl=document.querySelector('#sky').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,a=new Uint8Array(w*h*4);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,a);
    let lit=0,shadow=0;
    for(let i=0;i<a.length;i+=4){
      const s=a[i]+a[i+1]+a[i+2];
      if(s>190)lit++;
      if(s>54&&s<190)shadow++;
    }
    return {lit,shadow,error:gl.getError()};
  });
  await p.waitForTimeout(600);
  const scene=await pixels();
  assert.equal(scene.error,0);
  assert.ok(scene.lit>23000&&scene.shadow>20000,'Incomplete nucleus shading '+JSON.stringify(scene));
  await p.mouse.move(width*.5,height*.47);
  await p.mouse.wheel(0,-285);await p.waitForTimeout(950);
  const closer=await pixels();
  assert.ok(closer.lit>scene.lit*1.35,'Wheel did not enlarge the nucleus');
  await p.mouse.wheel(0,285);await p.waitForTimeout(950);
  const restored=await pixels();
  assert.ok(Math.abs(restored.lit/scene.lit-1)<.015,'Zoom did not return to the same framing');
  await p.mouse.down();await p.mouse.move(410,469,{steps:12});await p.mouse.up();
  await p.waitForTimeout(420);
  const opposite=await pixels();
  assert.ok(opposite.lit<scene.lit*.75,'Terminator did not move across the 3D surface');
  assert.equal(opposite.error,0);
  console.log('Oort WebGL',scene,closer,restored,opposite);
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
