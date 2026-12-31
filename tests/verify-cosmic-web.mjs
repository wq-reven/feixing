import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PerspectiveCamera,Vector3} from 'three';
import {AU} from '../src/astronomy/orbits.mjs';
import {galacticFrame} from '../src/astronomy/frames.mjs';
import {virgoCentre} from '../src/astronomy/galaxy-field.mjs';
import {supergalactic,attractor,clusterNames,mpcLy} from '../src/astronomy/cosmic-web.mjs';
import {cosmicZoom,LY,lastStop,tourDuration,validCosmic} from '../src/core/cosmic-zoom.mjs';
import {expandSurvey} from '../src/core/cosmic-web-data.mjs';

const file=await readFile(new URL('../assets/data/cosmic-web.bin',import.meta.url));
assert.ok(file.length<1024*1024);
const survey=expandSurvey(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength));
assert.equal(survey.stars.count,45669);
assert.equal(survey.centres.length,3*clusterNames.length);
for(const l of [survey.stars,survey.hubs,survey.fog,survey.specks,survey.outer]){
  assert.equal(l.xyz.length,3*l.count);
  assert.equal(l.light.length,4*l.count);
  assert.ok(l.xyz.every(Number.isFinite)&&l.light.some(x=>x>128));
  if(l.axes)assert.ok(l.axes.length===l.xyz.length&&l.axes.every(Number.isFinite));
}
// Check actual chord endpoints in model space, independently of labels.
const anchors=[virgoCentre.clone().divideScalar(mpcLy),
  ...clusterNames.map((_,i)=>new Vector3().fromArray(survey.centres,3*i))];
const hits=anchors.map(()=>0);
const a=new Vector3(),b=new Vector3(),step=new Vector3();
function chord(layer,i){
  const p=3*i;
  step.fromArray(layer.axes,p).multiplyScalar(.5);
  a.fromArray(layer.xyz,p).sub(step);
  b.fromArray(layer.xyz,p).add(step);
}
for(let i=0;i<survey.fog.count;i++){
  chord(survey.fog,i);
  for(let j=0;j<anchors.length;j++){
    if(Math.min(anchors[j].distanceToSquared(a),anchors[j].distanceToSquared(b))<.02**2)hits[j]++;
  }
}
assert.ok(hits.every(n=>n>=2),'A labelled cluster lacks converging filaments');
console.log('Ridges at Virgo and the eight group centres',hits);
// Each outer branch starts at a knot and ends on a previously registered
// peak. Position tolerances allow for Float32 rounding out to 13.65 Gpc.
const {outer,hubs}=survey;
const key=(v,dx=0)=>Math.round(v.x*10)+dx;
const coords=new Map();
function storePeak(v){
  const k=key(v);
  if(!coords.has(k))coords.set(k,[]);
  coords.get(k).push(v.clone());
}
function anchored(v){
  for(let dx=-1;dx<=1;dx++)if(coords.get(key(v,dx))?.some(p=>p.distanceToSquared(v)<.004**2))return true;
  return false;
}
for(let i=0;i<hubs.count;i++)storePeak(a.fromArray(hubs.xyz,i*3));
const knot=new Vector3(),end=new Vector3();
let open=false,connections=0;
for(let i=0;i<outer.count;i++){
  const type=outer.light[4*i];
  if(type===0)continue;
  if(type===255){
    assert.ok(!open||anchored(end),'Disconnected end before next node');
    if(i)storePeak(knot);
    knot.fromArray(outer.xyz,3*i);open=false;
    continue;
  }
  chord(outer,i);
  if(a.distanceToSquared(knot)<.004**2){
    assert.ok(!open||anchored(end),'Unattached branch');
    connections++;
  }else assert.ok(open&&a.distanceToSquared(end)<.004**2,'Gap along a filament');
  end.copy(b);open=true;
}
assert.ok(anchored(end)&&connections>10000);
let previous=0,min=0;
for(const block of outer.ranges){
  assert.ok(block.min>=min&&block.end>previous);
  for(;previous<block.end;previous++)assert.ok(a.fromArray(outer.xyz,3*previous).length()>=block.min-1e-5);
  min=block.min;
}
assert.equal(previous,outer.count);
console.log('Continuous outer branches',connections);
assert.equal(lastStop,12);
assert.equal(tourDuration,199);
const sg=supergalactic.clone().invert();
const centre=i=>new Vector3().fromArray(survey.centres,i*3).applyQuaternion(sg);
assert.ok(centre(0).x< -30&&centre(1).x< -60&&centre(3).x>60,'Centaurus, Norma and Perseus on opposite sides');
assert.ok(centre(4).y>85&&centre(5).x< -150,'Incorrect supergalactic axes');
assert.ok(attractor.distanceTo(virgoCentre)<80*mpcLy);

const o=new Vector3(),unit=AU*LY*mpcLy;
for(const [width,height] of [[1536,864],[390,844]]){
  const view=cosmicZoom();
  view.begin(3,{dist:40,x:.5,y:.5,target:o},new PerspectiveCamera(),1300,width,height,1);
  const frame=()=>view.frame(width,height,o,o);
  view.seek(9,true);
  const initial=frame();
  assert.ok(initial.target.clone().divideScalar(unit/mpcLy).applyQuaternion(galacticFrame.clone().invert()).distanceTo(virgoCentre)<.01);
  const keyframes=[];
  for(const fps of [30,60,120]){
    view.seek(9,true);
    view.toggle();
    let prev=initial.fieldMpc,q=frame().camera.quaternion.clone();
    let point=0;
    for(let i=1;i<=40*fps;i++){
      view.advance(1/fps);
      const {fieldMpc,camera,stage,level}=frame();
      assert.ok(fieldMpc>=prev-1e-7&&Math.log(fieldMpc/prev)*fps<.29,'Scale discontinuity at '+level);
      if(i<36*fps)assert.ok(fieldMpc>prev,'Stalled zoom');
      assert.ok(q.angleTo(camera.quaternion)*fps<.18,'Unexpected rapid camera turn');
      q.copy(camera.quaternion);prev=fieldMpc;
      if(i===22*fps||i===40*fps){
        const expected=i===22*fps?10:11;
        assert.ok(Math.abs(level-expected)<1e-5&&stage===expected);
        if(fps===30)keyframes.push(camera.position.clone());
        else assert.ok(keyframes[point].distanceTo(camera.position)/unit<1e-5);
        point++;
      }
    }
    assert.ok(view.playing,'Tour should continue out of the survey');view.hold();
  }
  const web=frame();
  const here=web.camera.position.clone(),aim=web.camera.quaternion.clone();
  const vertex=virgoCentre.clone().multiplyScalar(unit/mpcLy).applyQuaternion(galacticFrame);
  const pin=vertex.clone().project(web.camera);
  const u=(pin.x+1)/2,v=(1-pin.y)/2;
  for(const factor of [.02,50]){
    view.wheel(factor,false,u,v,{point:vertex,centre:true});
    for(let i=0;i<400&&view.moving;i++){
      view.advance(1/60);
      const f=frame();
      assert.ok(f.camera.quaternion.angleTo(aim)<1e-6);
      const ray=vertex.clone().project(f.camera);
      assert.ok(Math.hypot(ray.x-pin.x,ray.y-pin.y)<1e-6,'Pointer drift on Virgo');
    }
    assert.ok(!view.moving&&validCosmic(view.snapshot()));
  }
  assert.ok(frame().camera.position.distanceTo(here)/unit<.002);
  console.log(width,height,'Virgo to Laniakea to cosmic web at 30, 60 and 120 Hz, 50x reverse zoom OK');
}
