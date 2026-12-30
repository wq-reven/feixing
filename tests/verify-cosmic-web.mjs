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
for(const l of [survey.stars,survey.hubs,survey.fog,survey.specks]){
  assert.equal(l.xyz.length,3*l.count);
  assert.ok(l.xyz.every(Number.isFinite)&&l.light.some(x=>x>128));
}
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
