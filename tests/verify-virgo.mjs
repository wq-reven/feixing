import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Group,PerspectiveCamera,Vector3} from 'three';
import {AU} from '../src/astronomy/orbits.mjs';
import {galacticFrame} from '../src/astronomy/frames.mjs';
import {needleCentre,virgoCentre,localDwarf,sharedDepth} from '../src/astronomy/galaxy-field.mjs';
import {localGroup} from '../src/astronomy/local-group.mjs';
import {galaxyField,unpackGalaxies} from '../src/core/galaxy-field.mjs';
import {cosmicZoom,LY,validCosmic} from '../src/core/cosmic-zoom.mjs';
const buffer=await readFile(new URL('../assets/data/galaxy-field.bin',import.meta.url));
const catalogue=buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
const {names,rows,pos,profile,axis}=unpackGalaxies(catalogue);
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
const group=new Group();
group.scale.setScalar(unit);
group.quaternion.copy(galacticFrame);
group.updateMatrix();
const field=galaxyField(group,catalogue,unit,{value:{x:1536,y:864}},{});
const {geometry,material:{uniforms}}=field.mesh;
const needle=field.names.find(g=>g.id==='NGC4565');
assert.ok(needle.pos.distanceTo(needleCentre)<1,'The flyby pivot must match the catalogue');
const nucleus=needle.pos.clone().applyQuaternion(galacticFrame).multiplyScalar(unit);
const pole=new Vector3(0,0,1).applyQuaternion(needle.rotation).applyQuaternion(galacticFrame);
const index=uniforms.needleIndex.value;
const smallRows=[];
for(let slot=0;slot<geometry.attributes.smallGain.count;slot++){
  const gain=geometry.attributes.smallGain.getX(slot);
  if(!gain)continue;
  const i=slot+names.length;
  assert.ok(i<rows&&!(profile[i*4+2]&localDwarf),'Unexpected Local Group or simulated foreground member');
  assert.equal(geometry.attributes.accent.getX(slot),0);
  assert.ok(point.fromBufferAttribute(geometry.attributes.centre,slot).distanceTo(p.fromArray(pos,3*i))<1);
  smallRows.push({i,gain});
}
assert.ok(point.fromBufferAttribute(geometry.attributes.centre,index).distanceTo(needle.pos)<2);
assert.ok(point.set(0,0,1).applyQuaternion(needle.rotation).angleTo(p.fromArray(axis,needle.index*3))<1e-6);
assert.ok(Math.abs(point.dot(needle.pos.clone().normalize()))<1e-6);
for(const [id,tile] of [['NGC5457',1],['NGC5194',2],['NGC3031',3]]){
  const galaxy=names.find(g=>g.id===id);
  const n=uniforms.namedStart.value+galaxy.index;
  assert.equal(geometry.attributes.tile.getX(n),tile);
  assert.ok(point.fromBufferAttribute(geometry.attributes.centre,n).distanceTo(galaxy.pos)<2);
}
for(const [w,h] of [[1920,855],[1536,864],[390,844]]){
  view.begin(3,{x:.5,y:.5,dist:28,target:zero},new PerspectiveCamera(),1300,w,h,1);
  view.focusGalaxy(needle);
  const edge=view.frame(w,h,zero,zero);
  assert.ok(validCosmic(view.snapshot()));
  assert.equal(edge.galaxyTarget,'NGC4565');
  field.update(edge);
  assert.equal(uniforms.needleBlend.value,1);
  const volume=field.mesh.children[0],eye=volume.material.uniforms.viewer.value;
  assert.ok(volume.visible&&eye.length()>1);
  assert.ok(Math.abs(Math.abs(eye.z)/eye.length()-Math.sin(2*Math.PI/180))<1e-5);
  for(const level of [8.485,9,8.485]){
    view.seek(level,true);
    if(level<9)view.current.needlePass=true;
    field.update(view.frame(w,h,zero,zero));
    assert.equal(uniforms.needleBlend.value,level===9?0:1);
  }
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
  // The grazing shot is only requested by the dedicated Needle link.
  view.seek(8.425,true);
  view.current.needlePass=true;
  view.toggle();
  let profileFrames=0;
  for(let i=0;i<6*60;i++){
    const pose=view.frame(w,h,zero,zero);
    field.update(pose);
    const delta=point.subVectors(pose.camera.position,nucleus);
    const elevation=Math.abs(delta.dot(pole)/delta.length());
    p.copy(nucleus).project(pose.camera);
    if(uniforms.needleBlend.value===1&&Math.abs(p.x)<.6&&Math.abs(p.y)<.6&&
      volume.material.uniforms.pixels.value>.14*Math.min(w,h)&&elevation<Math.sin(4*Math.PI/180))profileFrames++;
    view.advance(1/60);
  }
  assert.ok(profileFrames>60&&profileFrames<120,'Expected a brief edge-on pass at normal speed');
  console.log(w,h,'Needle preview in profile (seconds)',profileFrames/60);
  const eyeAt=n=>{view.seek(n,true);return view.frame(w,h,zero,zero).camera.position.clone()};
  const start=eyeAt(8),end=eyeAt(9),outward=end.clone().sub(start).normalize();
  assert.ok(!view.current.needlePass,'A preview should not change the regular tour');
  view.seek(7,true);view.toggle();
  const heading=view.frame(w,h,zero,zero).camera.quaternion.clone();
  const discs=field.mesh.children;
  assert.ok(discs.length>=10,'The foreground should include a range of volumetric discs');
  const passes=new Set(),first=new Set();
  const smallCounts=[];
  const trail=new Set();
  const plane=view.frame(w,h,zero,zero).departurePlane.clone();
  const corridor=[];
  for(let i=names.length;i<rows;i++){
    point.fromArray(pos,3*i);
    if(plane.distanceToPoint(point)>1e6&&point.length()<90e6)corridor.push(i);
  }
  let discFrames=0,overlap=0,arrival=null,mainProfile=0;
  const earlyPasses=new Map();
  const resolved=new Set();let arrived=0,foreground=0,layered=0;
  const previousEye=new Vector3(),previousStep=new Vector3(),step=new Vector3();
  // Measure the actual image, including changes in lens and framing.
  // A smooth world-space path can still send the field back and forth.
  const midpoint=localGroup[0].pos.clone().multiplyScalar(.5);
  const andromedaX=[],centreX=[],centreY=[],separation=[];
  const range=values=>Math.max(...values)-Math.min(...values);
  const travel=values=>values.slice(1).reduce((sum,x,i)=>sum+Math.abs(x-values[i]),0);
  let glideFrames=0,peakAcceleration=0,maxDrift=0;
  const limit=Math.min(w,h)*70/864;
  for(let j=0;j<=44*60;j++){
    if(j)view.advance(1/60);
    const pose=view.frame(w,h,zero,zero);
    // A smooth camera quaternion alone cannot detect a sideways lurch
    // in the foreground. Check forward motion and 3D velocity changes.
    if(j>=7*60){
      const eye=pose.camera.position;
      maxDrift=Math.max(maxDrift,point.subVectors(eye,start).cross(outward).length()/unit);
      step.subVectors(eye,previousEye).divideScalar(unit*1e6);
      if(glideFrames>0)assert.ok(step.dot(outward)>0,'Backtracking on the way to Virgo');
      if(glideFrames>1)peakAcceleration=Math.max(peakAcceleration,step.distanceTo(previousStep)*60*60);
      previousEye.copy(eye);previousStep.copy(step);glideFrames++;
      const a=point.copy(localGroup[0].pos).applyQuaternion(galacticFrame).multiplyScalar(unit).project(pose.camera);
      const b=p.copy(zero).project(pose.camera);
      separation.push(Math.hypot((a.x-b.x)*w,(a.y-b.y)*h)/2);
    }
    const project=pos=>p.copy(pos).applyQuaternion(galacticFrame).multiplyScalar(unit).applyMatrix4(pose.camera.matrixWorldInverse);
    let large=0,middle=0;
    if(j<=7*60){
      assert.ok(pose.camera.quaternion.angleTo(heading)<1e-6,'Unexpected neighbourhood rotation');
      project(localGroup[0].pos).applyMatrix4(pose.camera.projectionMatrix);
      assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,'M31 outside frame at '+pose.level);
      andromedaX.push(p.x*w/2);
    }
    field.update(pose);
    let inFrame=0,dominant=0;
    if([7,13,17,22].includes(j/60)){
      let small=0;
      for(const {i,gain} of smallRows){
        const strength=gain>0?uniforms.smallLight.value.x:uniforms.smallLight.value.y;
        if(!strength)continue;
        project(point.fromArray(pos,3*i));
        if(p.z>=0)continue;
        p.applyMatrix4(pose.camera.projectionMatrix);
        if(Math.abs(p.x)>=1||Math.abs(p.y)>=1)continue;
        if(j===7*60)assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y))>.55,'Crowded Local Group opening');
        small++;
      }
      smallCounts.push(small);
    }
    if(!arrival&&pose.stage===9)arrival={seconds:j/60-7,passes:passes.size};
    if(j>=7*60){
      assert.ok(plane.normal.distanceTo(pose.departurePlane.normal)<1e-9&&
        Math.abs(plane.constant-pose.departurePlane.constant)<.001,'Moving background boundary');
      if(j%60===0){
        let kept=0;
        for(const i of corridor){
          project(point.fromArray(pos,3*i));
          if(p.z>=0)continue;
          p.applyMatrix4(pose.camera.projectionMatrix);
          if(Math.abs(p.x)>=1||Math.abs(p.y)>=1)continue;
          if(trail.has(i))kept++;
          trail.add(i);
        }
        if(j===7*60)assert.equal(trail.size,0,'The outbound field is already visible at departure');
        if(j===44*60)assert.ok(kept>300,'Passed galaxies were not retained behind the camera');
      }
    }
    for(const disc of discs){
      if(!disc.visible)continue;
      const {pixels,weight}=disc.material.uniforms;
      if(weight.value<.12||pixels.value<.05*Math.min(w,h))continue;
      project(disc.position).applyMatrix4(pose.camera.projectionMatrix);
      const edge=Math.max(Math.abs(p.x),Math.abs(p.y));
      if(edge>=1)continue;
      const seconds=j/60-7,apparentRadius=pixels.value/Math.min(w,h);
      if(seconds>=0&&seconds<8&&apparentRadius>.06&&!earlyPasses.has(disc)){
        earlyPasses.set(disc,seconds);
      }
      if(seconds>=29&&apparentRadius>.12)dominant++;
      // Check the normal route as well as the separate close-up. The
      // nucleus must clear the title and the dust lane must be in profile.
      if(disc===volume&&Math.abs(p.y)<.79&&apparentRadius>.2&&
        Math.abs(eye.z)/eye.length()<Math.sin(4*Math.PI/180))mainProfile++;
      if(!first.has(disc)){
        first.add(disc);
        assert.ok(pose.level>8.25||edge>.65,'A new foreground disc appeared inside the Local Group');
      }
      if(pixels.value>.14*Math.min(w,h))passes.add(disc);
      inFrame++;
    }
    assert.ok(dominant<=1,'Competing large discs during the Needle pass');
    if(inFrame)discFrames++;
    if(inFrame>1)overlap++;
    if(j>7*60)for(const galaxy of field.names.slice(11)){
      project(galaxy.pos);
      if(p.z>=0)continue;
      const mly=p.length()/unit/1e6;
      const extent=galaxy.size;
      p.applyMatrix4(pose.camera.projectionMatrix);
      if(Math.abs(p.x)<.95&&Math.abs(p.y)<.87&&extent>Math.min(w,h)*.04)resolved.add(galaxy.id);
      if(Math.abs(p.x)<.96&&Math.abs(p.y)<.81&&mly*1e6>2.4*galaxy.radius){
        if(extent>limit)large++;
        if(extent>limit*.5)middle++;
      }
    }
    if(j>=7*60){
      project(midpoint).applyMatrix4(pose.camera.projectionMatrix);
      centreX.push(p.x*w/2);
      centreY.push(p.y*h/2);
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
  console.log(w,h,'large discs',passes.size,'volume seconds',discFrames/60,'with a second disc',overlap/60);
  if(w>h){
    const [firstEntry,secondEntry]=earlyPasses.values();
    assert.ok(firstEntry<4&&secondEntry-firstEntry>1.5&&secondEntry<8,'Stagger the first two foreground entries');
  }
  assert.ok(mainProfile>60,'Missing a sustained edge-on Needle in the main flight');
  assert.ok(smallCounts[1]>smallCounts[0]&&smallCounts[2]>smallCounts[1]&&smallCounts[3]>smallCounts[2],
    'Small galaxies should enter in stages during the first 15 seconds');
  console.log('Small survey centres at 0, 6, 10 and 15 seconds',smallCounts);
  console.log('Opening entries (seconds)',[...earlyPasses.values()],'main Needle in profile (seconds)',mainProfile/60);
  assert.ok(arrived>2300&&resolved.size>=6&&resolved.has(needle.id));
  assert.ok(passes.size>=6&&discFrames>60*8&&overlap>60*3,'Sparse foreground on the way to Virgo');
  assert.ok(arrival.seconds>29&&arrival.seconds<32&&arrival.passes>=4,'Virgo revealed before the foreground passes');
  console.log('Virgo title at',arrival.seconds,'seconds, after',arrival.passes,'large discs');
  assert.ok(travel(andromedaX)-range(andromedaX)<w*.015,'Andromeda doubles back before the Local Group');
  assert.ok(travel(centreX)-range(centreX)<w*.012&&travel(centreY)-range(centreY)<h*.012,
    'Local Group changes direction during the zoom');
  assert.ok(maxDrift<.001,'The eye must remain on the straight line to Virgo');
  assert.ok(separation.every((s,i)=>!i||s<separation[i-1]),'The Local Group must recede continuously');
  // In portrait the same line is more foreshortened, so the initial
  // shrinkage is smaller while both members stay inside the narrow view.
  assert.ok(separation[60]>.99*separation[0]&&separation[180]>.85*separation[0]&&separation[360]<(w<h?.86:.72)*separation[0],
    'The first six seconds should ease into the zoom');
  console.log(w,h,'M31 horizontal range, then group centre x/y ranges (px)',
    ...[andromedaX,centreX,centreY].map(values=>Math.round(range(values))));
  assert.ok(glideFrames===37*60+1&&peakAcceleration<1.5,'Abrupt change in the Local Group flyby velocity');
  // The straight route shows the resolved cluster in the final seconds.
  assert.ok(foreground>60*3&&layered>60*2,'Insufficient time with resolved galaxies in frame');
  console.log(w,h,'foreground seconds',foreground/60,'with another resolved galaxy',layered/60);
  console.log(w,h,'resolved galaxies',resolved.size,'centres in final frustum',arrived);
}
