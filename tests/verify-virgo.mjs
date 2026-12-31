import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PerspectiveCamera,Vector3} from 'three';
import {AU} from '../src/astronomy/orbits.mjs';
import {galacticFrame} from '../src/astronomy/frames.mjs';
import {virgoCentre,localDwarf,sharedDepth} from '../src/astronomy/galaxy-field.mjs';
import {localGroup} from '../src/astronomy/local-group.mjs';
import {unpackGalaxies,galaxyScale} from '../src/core/galaxy-field.mjs';
import {cosmicZoom,LY,validCosmic} from '../src/core/cosmic-zoom.mjs';
const buffer=await readFile(new URL('../assets/data/galaxy-field.bin',import.meta.url));
const {names,rows,pos,profile,axis}=unpackGalaxies(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength));
assert.equal(rows,14868);
assert.equal(pos.length/3-rows,2560);
assert.ok(pos.every(Number.isFinite)&&profile.every(Number.isFinite)&&axis.every(Number.isFinite));
const m87=names.find(g=>g.name==='M87');
assert.ok(m87.pos.angleTo(virgoCentre)<.0001);
const point=new Vector3();
let dwarfs=0,cluster=0;
const depths=new Set();
for(let i=0;i<pos.length/3;i++){
  assert.ok(Math.abs(point.fromArray(axis,i*3).length()-1)<1e-5);
  point.fromArray(pos,i*3);
  const flags=profile[i*4+2];
  if(flags&localDwarf){dwarfs++;assert.ok(point.length()<3960000)}
  if(flags&sharedDepth)depths.add(Math.round(point.length()/1e4));
  if(point.distanceTo(virgoCentre)<7000000)cluster++;
}
assert.equal(dwarfs,111);
assert.ok(depths.size>200&&cluster>2900);
console.log('Local dwarfs',dwarfs,'Virgo region incl. illustrative objects',cluster);
const unit=LY*AU,zero=new Vector3(),view=cosmicZoom(),p=new Vector3();
for(const [w,h] of [[1536,864],[390,844]]){
  view.begin(3,{x:.5,y:.5,dist:28,target:zero},new PerspectiveCamera(),1300,w,h,1);
  for(const galaxy of localGroup){
    view.focusGalaxy(galaxy);
    const pose=view.frame(w,h,zero,zero);
    assert.ok(validCosmic(view.snapshot()));
    assert.equal(pose.galaxyTarget,galaxy.id);
    assert.equal(pose.neighbourWeight,1,'A selected companion must remain visible on approach');
    assert.equal(pose.sunMarkerWeight,0);
    const aim=galaxy.pos.clone().applyQuaternion(galacticFrame).multiplyScalar(unit);
    const src=aim.clone().project(pose.camera);
    assert.ok(Math.abs(src.x)<1e-5&&Math.abs(src.y-.04)<1e-5);
    const before=pose.camera.quaternion.clone();
    for(const factor of [.34,1/.34]){
      view.wheel(factor,false,.5,.48,{point:aim,centre:true,galaxy:galaxy.id});
      for(let k=0;k<160&&view.moving;k++)view.advance(1/60);
      const current=view.frame(w,h,zero,zero);
      assert.equal(current.neighbourWeight,1);
      assert.ok(current.camera.quaternion.angleTo(before)<1e-5);
      assert.ok(Math.abs(aim.clone().project(current.camera).x)<1e-5);
    }
  }
  view.seek(7,true);view.toggle();
  const close=new Set();let arrived=0,foreground=0,layered=0;
  const limit=Math.min(w,h)*70/864;
  for(let j=0;j<=44*60;j++){
    if(j)view.advance(1/60);
    const pose=view.frame(w,h,zero,zero);
    const project=pos=>p.copy(pos).applyQuaternion(galacticFrame).multiplyScalar(unit).applyMatrix4(pose.camera.matrixWorldInverse);
    let large=0,middle=0;
    if(j<=15*60){
      project(localGroup[0].pos).applyMatrix4(pose.camera.projectionMatrix);
      assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,'M31 outside frame at '+pose.level);
    }else for(const galaxy of names.slice(11)){
      project(galaxy.pos);
      if(p.z>=0)continue;
      const radius=galaxy.radius*pose.f*unit/-p.z;
      const mly=p.length()/unit/1e6;
      const extent=radius*galaxyScale(mly,profile[galaxy.index*4+1],true);
      p.applyMatrix4(pose.camera.projectionMatrix);
      if(Math.abs(p.x)<.95&&Math.abs(p.y)<.87&&radius>Math.min(w,h)*.04)close.add(galaxy.id);
      if(Math.abs(p.x)<.96&&Math.abs(p.y)<.81&&mly*1e6>2.4*galaxy.radius){
        if(extent>limit)large++;
        if(extent>limit*.5)middle++;
      }
    }
    if(large)foreground++;
    if(large&&middle>1)layered++;
    if(j===44*60){
      assert.equal(pose.stage,9);
      assert.ok(pose.target.clone().divideScalar(unit).applyQuaternion(galacticFrame.clone().invert()).distanceTo(virgoCentre)<1);
      for(let i=0;i<pos.length;i+=3){
        project(point.fromArray(pos,i)).applyMatrix4(pose.camera.projectionMatrix);
        if(Math.abs(p.x)<1&&Math.abs(p.y)<1&&p.z<=1)arrived++;
      }
    }
  }
  assert.ok(arrived>2300&&close.size>=6);
  // Check sustained resolution during the moving shot, not just a few
  // large stills at the instant the eye passes a catalogue centre.
  assert.ok(foreground>60*11&&layered>60*4,'Insufficient time with resolved galaxies in frame');
  console.log(w,h,'foreground seconds',foreground/60,'with another resolved galaxy',layered/60);
  console.log(w,h,'prominent passes',close.size,'centres in final frustum',arrived);
}
