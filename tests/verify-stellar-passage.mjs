// Count distinct foreground crossings, not particles allocated or drawn.
import assert from 'node:assert/strict';
import {Matrix4,Vector3,PerspectiveCamera} from 'three';
import {galacticFrame} from '../src/astronomy/frames.mjs';
import {AU} from '../src/astronomy/orbits.mjs';
import {cosmicZoom,LY,R0} from '../src/core/cosmic-zoom.mjs';
import {associations,buildFields} from '../src/core/star-fields.mjs';
import {fillForeground,foregroundCapacity} from '../src/core/stellar-foreground.mjs';

// A face-on projection must sample the column above and below the Sun.
// The old cylindrical cutoff left it completely empty inside 125 ly.
const tracers=associations(new Uint8Array(512*512*4).fill(120),R0);
const poles=[0,0];
for(let i=0;i<tracers.pos.length;i+=3){
  const x=tracers.pos[i],y=tracers.pos[i+1],z=tracers.pos[i+2];
  if(Math.hypot(x,z)<70&&Math.abs(y)>110&&Math.abs(y)<280)poles[Number(y>0)]++;
}
assert.ok(poles.every(n=>n>100),'Missing stellar tracers on the Galactic polar axis');

const {passage:{pos,batch}}=await buildFields({LY});
const zero=new Vector3(),view=cosmicZoom(),width=1360,height=820;
const p=new Vector3();
for(let i=0;i<pos.length;i+=3){
  p.fromArray(pos,i).applyQuaternion(galacticFrame).toArray(pos,i);
}
view.begin(3,{target:zero,dist:30,x:.5,y:.47},new PerspectiveCamera(),1600,width,height,1,.001);
view.seek(3,true);view.toggle();
const starts=new Map(),crossings=new Set();
let last=0;
for(let frame=0;frame<=620;frame++){
  if(frame)for(let j=0;j<3;j++)view.advance(1/60);
  const {camera,level,f,x,y}=view.frame(width,height,zero,zero);
  if(level<4.27)continue;
  const d=camera.position.length()/(LY*AU),e=camera.matrixWorldInverse.elements;
  if(d<180||d>=22600)continue;
  for(let lo=0,r=280;lo<pos.length/3;lo+=batch,r*=2){
    if(r>d*1.18||r*2<d*.82)continue;
    for(let i=lo;i<lo+batch;i++){
      const a=pos[3*i],b=pos[3*i+1],c=pos[3*i+2];
      const z=-(a*e[2]+b*e[6]+c*e[10]+e[14]/(LY*AU));
      if(z<.032*d||z>.16*d)continue;
      const sx=x*width+(a*e[0]+b*e[4]+c*e[8]+e[12]/(LY*AU))*f/z;
      const sy=y*height-(a*e[1]+b*e[5]+c*e[9]+e[13]/(LY*AU))*f/z;
      if(sx<0||sy<0||sx>=width||sy>=height)continue;
      const start=starts.get(i);
      if(!start)starts.set(i,[sx,sy]);
      else if(Math.hypot(sx-start[0],sy-start[1])>height*.18){
        crossings.add(i);
        last=Math.max(last,d);
      }
    }
  }
}
console.log('Distinct foreground crossings',crossings.size,'last solar distance (ly)',Math.round(last));
assert.ok(crossings.size>60&&last>9000,'Gap before the Orion arm');
assert.ok(Math.abs(view.current.level-5)<.0001,'Oort to Orion must still take 31 seconds');

// A bright background can mask an empty foreground. Count stars crossing
// the screen at speed on the actual camera path, before and after the HYG
// transition. Include all four sides and check the buffer never clips.
const unit=LY*AU,inverse=galacticFrame.clone().invert();
const model=new Matrix4().makeRotationFromQuaternion(galacticFrame).scale(new Vector3(unit,unit,unit));
const clip=new Matrix4(),previous=new Matrix4(),eye=new Vector3(),prior=new Vector3();
const buffer={pos:new Float32Array(3*foregroundCapacity),light:new Float32Array(4*foregroundCapacity)};
const moving=[],edges=[0,0,0,0];
view.seek(3,true);view.toggle();
for(let i=0;i<=31*60;i++){
  if(i)view.advance(1/60);
  const {camera}=view.frame(1536,864,zero,zero);
  eye.copy(camera.position).applyQuaternion(inverse).divideScalar(unit);
  const distance=eye.length();
  previous.copy(clip);
  clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(model);
  if(distance<8||distance>12600)continue;
  const n=fillForeground(buffer,eye,clip);
  assert.ok(n<foregroundCapacity,'Foreground buffer full');
  let count=0;
  for(let j=0;j<n;j++){
    if(buffer.light[4*j+1]<.21)continue;
    p.fromArray(buffer.pos,3*j);
    assert.ok(p.length()>4.29,'Simulated star closer than Proxima');
    const range=p.distanceTo(eye)/distance;
    if(range<.032||range>.18)continue;
    prior.copy(p).applyMatrix4(previous);p.applyMatrix4(clip);
    const x=Math.abs(p.x),y=Math.abs(p.y);
    if(x>1||y>1||Math.hypot(768*(prior.x-p.x),432*(prior.y-p.y))<4)continue;
    count++;
    if(Math.max(x,y)>.65)edges[x>y?p.x<0?0:1:p.y<0?2:3]++;
  }
  moving.push(count);
}
moving.sort((a,b)=>a-b);
const median=moving[moving.length>>1];
console.log('Fast foreground stars per frame, minimum / median',moving[0],median,'edge counts',edges);
assert.ok(moving.length>1400&&moving[0]>100&&median>250,'Sparse stellar passage');
assert.ok(edges.every(n=>n>moving.length*12),'Missing peripheral motion');
