import * as T from 'three';
import {R0} from './cosmic-zoom.mjs';
import {landmarks,localDwarf,recordBytes,sharedDepth,virgoCentre} from '../astronomy/galaxy-field.mjs';
import {fieldVS,fieldFS} from '../shaders/galaxy-field.mjs';
import {groupVS} from '../shaders/local-group.mjs';
import {needleFS} from '../shaders/needle.mjs';
import {discRotation} from '../astronomy/local-group.mjs';

const {smoothstep,clamp}=T.MathUtils;
const satellites=2560;
// Adopted major-axis PA and inclination in degrees. The sign of the tilt
// is a convention where the near side is not constrained by those angles.
const orientation={NGC3031:[330,59],NGC3034:[65,80],NGC5457:[39,18],NGC5194:[173,22],
  NGC4565:[-44.8,90],NGC4501:[140,59],NGC4321:[154.4,33],NGC4254:[68,30]};

// A few resolved discs along the straight sightline. Numeric keys are
// zero-based rows in galaxy-field.bin, not NGC numbers. Each entry gives
// display gain and the start and optional end of its taper in Mly.
// Never move a centre or apply this treatment to the Local Group.
const foreground={
  3369:[49,40.5,49],5540:[53,51,63],NGC0253:[7,23],2619:[19,19],
  NGC3031:[4.5,20],4880:[13,13],4812:[24,12],4478:[14,12],
  4634:[12,15],4472:[2.4,7],4563:[3,6],NGC4565:[16,29,41]
};

// Smaller survey members crossing the edges of each composition, in
// approximate order of entry. These are existing galaxy-field.bin rows.
// They stay in the normal instanced draw and never receive labels.
const widePasses=[
  5534,5628,3365,7542,8009,5510,5568,5629,2484,5640,2483,5493,
  5527,14508,14496,10304,2496,5622,14500,7574,5529,8705,5661,
  5613,12914,5624,5656,8763,5679,5581,3412,3376,1879,3385,3364,1572,
  3432,5687,3402,5637,1268,3440,3404,5557,3181,2594,1274,14514,5552,
  7912,1041,2222,5700,3462,2838,3525,3357
];
const tallPasses=[10334,3360,7640,3388,5616,5596,1069,5636,1072,3693,5570,5590];

// The straight flight sees the measured disc from above. Use a fixed
// illustrative inclination for the enlarged disc on this route, with
// its dust lane crossing the sightline near closest visible approach.
// Each normal is in Galactic coordinates, independent of camera motion.
const needleWide=new T.Vector3(.637383,-.390173,.664461).normalize();
const needleTall=new T.Vector3(.848466,-.528492,.028312).normalize();

// Angular size for captions and picking, matching the field vertex shader.
// Preserve the measured centre and return to true scale on close inspection.
export function galaxyScale(mly,power,named,passage=0){
  const base=1+smoothstep(mly,.18,4)*1.3+smoothstep(mly,4,17)*.76;
  const layer=named?1:.42*smoothstep(power,.48,.97);
  const falloff=(1-.60*smoothstep(mly,5,19))*(1-smoothstep(mly,21,40));
  // Hold a little angular detail in the brighter middle distance. A
  // linear term in range avoids inflating the nearest cluster cores.
  const middle=passage*smoothstep(power,.48,.89)*smoothstep(mly,2,7);
  return base+layer*falloff*2.68*mly/(1+.23*mly)+.44*mly*middle/(1+.043*mly);
}

// Keep assigned cluster distances distinct from individual estimates.
// Only the shared-distance subset gets an illustrative line-of-sight depth.
export function unpackGalaxies(buffer){
  const view=new DataView(buffer),rows=buffer.byteLength/recordBytes,count=rows+satellites;
  if(!Number.isInteger(rows)||rows<landmarks.length)throw Error('星系表长度不正确');
  const pos=new Float32Array(3*count),axis=new Float32Array(3*count),profile=new Float32Array(4*count);
  const names=[],seeds=[];
  let seed=176087;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const normal=()=>2*(rnd()+rnd()+rnd()-1.5);
  const p=new T.Vector3(),v=new T.Vector3();
  function instance(i,radius,brightness,flags,id){
    p.toArray(pos,i*3);
    const a=rnd()*2*Math.PI,z=2*rnd()-1,r=Math.sqrt(1-z*z);
    v.set(r*Math.cos(a),z,r*Math.sin(a));
    const rotation=orientation[id]&&discRotation(p.clone().normalize(),...orientation[id]);
    if(rotation)v.set(0,0,1).applyQuaternion(rotation);
    v.toArray(axis,i*3);
    profile[4*i]=radius;profile[4*i+1]=brightness;profile[4*i+2]=flags;profile[4*i+3]=rnd();
    return rotation;
  }
  for(let i=0;i<rows;i++){
    const j=i*recordBytes;
    p.set(view.getFloat32(j,true),view.getFloat32(j+4,true),view.getFloat32(j+8,true));
    const flags=view.getUint8(j+14),mag=view.getUint8(j+15)*.1,radius=view.getUint16(j+12,true)*4;
    const local=!!(flags&localDwarf),distance=p.length();
    if(flags&sharedDepth)p.setLength(distance+normal()*2050000);
    const brightness=local?clamp((mag-1)/15,.14,1):clamp((mag-12)/9,.08,1);
    const entry=landmarks[i];
    const rotation=instance(i,radius,brightness,flags,entry?.[0]);
    if(entry)names.push({id:entry[0],name:entry[1],index:i,pos:p.clone(),radius,distance,local,rotation});
    if(p.distanceToSquared(virgoCentre)<6200000**2)seeds.push(i);
  }
  // Faint, unnamed statistical satellites follow the observed subgroups.
  // They have no measured properties and never appear as catalogue labels.
  if(!seeds.length)throw Error('室女座星系团缺少位置数据');
  for(let i=rows;i<count;i++){
    const index=seeds[Math.floor(rnd()*seeds.length)];
    const scatter=230000+1400000*rnd();
    p.fromArray(pos,3*index);
    p.x+=normal()*scatter;p.y+=normal()*scatter;p.z+=normal()*scatter;
    instance(i,900+5200*rnd()**2,.12+.8*rnd()**2,32+(rnd()<.82?5:4));
  }
  return {pos,axis,profile,names,rows};
}

// The same 3D dust and stellar layers are used for the Needle and the
// nearest spiral discs. The projected catalogue takes over at small sizes.
function discVolume(parent,box,material,centre,axis,rotation,seed,kind,tile,needle){
  const viewer=new T.Vector3(),pixels={value:0},weight={value:0};
  const body=new T.Mesh(box,new T.ShaderMaterial({
    defines:needle?{}:{SPIRAL:1},
    uniforms:{...material,viewer:{value:viewer},pixels,weight,seed:{value:seed},kind:{value:kind},tile:{value:tile}},
    vertexShader:groupVS,fragmentShader:needleFS,side:T.BackSide,
    transparent:true,depthWrite:false,depthTest:false,premultipliedAlpha:true
  }));
  body.position.copy(centre);
  if(rotation)body.quaternion.copy(rotation);
  else{
    // Match the fixed azimuth used in the distant field shader.
    const x=new T.Vector3(axis.z,0,-axis.x).normalize();
    const y=new T.Vector3().crossVectors(axis,x);
    body.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,axis));
  }
  body.renderOrder=parent.renderOrder+.01;
  body.visible=false;
  parent.add(body);
  const inverse=body.quaternion.clone().invert();
  const reorient=normal=>new T.Quaternion().setFromUnitVectors(axis,normal).multiply(rotation);
  const wide=needle&&reorient(needleWide),tall=needle&&reorient(needleTall);
  return (eye,range,radius,focal,alpha,screenAxis)=>{
    if(needle){
      body.quaternion.copy(screenAxis===needleWide?wide:screenAxis===needleTall?tall:rotation);
      inverse.copy(body.quaternion).invert();
    }
    pixels.value=focal*radius/Math.max(1,range);
    const blend=needle?smoothstep(pixels.value,22,44):smoothstep(pixels.value,24,60);
    weight.value=blend*alpha;
    body.visible=weight.value>.001;
    if(body.visible){
      body.scale.setScalar(radius);
      viewer.subVectors(eye,centre).applyQuaternion(inverse).divideScalar(radius);
    }
    return blend;
  };
}

export function galaxyField(group,buffer,unitLy,screen,material){
  const {pos,axis,profile,names,rows}=unpackGalaxies(buffer);
  const geo=new T.InstancedBufferGeometry();
  geo.setIndex([0,1,2,0,2,3]);
  geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  // Draw the named foreground last so resolved discs can attenuate the
  // distant field. Keep CPU catalogue indices intact for ray picking.
  const count=pos.length/3,namedStart=count-names.length;
  for(const [key,values,size] of [['centre',pos,3],['axis',axis,3],['profile',profile,4]]){
    const order=new Float32Array(values.length),first=size*names.length;
    order.set(values.subarray(first));
    order.set(values.subarray(0,first),size*namedStart);
    geo.setAttribute(key,new T.InstancedBufferAttribute(order,size));
  }
  geo.instanceCount=count;
  // Tile 0 belongs to the separate M31 volume.
  const tiles=new Uint8Array(count);
  for(const {id,index} of names)tiles[namedStart+index]=({NGC5457:1,NGC5194:2,NGC3031:3})[id]||0;
  geo.setAttribute('tile',new T.InstancedBufferAttribute(tiles,1));
  // One small uniform table serves both the catalogue draw and the
  // close-up volumes. Only the selected rows need work on the CPU.
  const needle=names.find(item=>item.id==='NGC4565');
  const measured=new T.Vector3().fromArray(axis,needle.index*3);
  const slots=new Uint8Array(count),entries=Object.entries(foreground);
  const params=new Float32Array(entries.length*3);
  const uniforms={...material,unitLy:{value:unitLy},focal:{value:1},level:{value:0},screen,
    needleIndex:{value:namedStart+needle.index},needleBlend:{value:0},needleAxis:{value:measured},virgo:{value:virgoCentre},
    departurePlane:{value:new T.Vector4()},highlights:{value:params},smallLight:{value:new T.Vector2()},
    namedStart:{value:namedStart},fieldWeight:{value:1},homeDepth:{value:0}};
  const mesh=new T.Mesh(geo,new T.ShaderMaterial({uniforms,defines:{HIGHLIGHT_COUNT:entries.length},vertexShader:fieldVS,fragmentShader:fieldFS,
    transparent:true,depthTest:false,depthWrite:false,blending:T.CustomBlending,
    blendSrc:T.OneMinusDstColorFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor}));
  mesh.frustumCulled=mesh.visible=false;mesh.renderOrder=-16.8;
  group.add(mesh);
  const box=new T.BoxGeometry(2.4,2.4,.92),featured=new Map();
  const drawIndex=i=>i<names.length?namedStart+i:i-names.length;
  // Only exposure varies with composition. Keep the survey radii intact.
  const small=new Float32Array(count);
  for(const [sign,indices] of [[1,widePasses],[-1,tallPasses]]){
    for(const i of indices)small[drawIndex(i)]=sign;
  }
  geo.setAttribute('smallGain',new T.InstancedBufferAttribute(small,1));
  entries.sort(([a],[b])=>Number(b===needle.id)-Number(a===needle.id));
  for(const [slot,[key,[gain,limit,end=2*limit]]] of entries.entries()){
    const i=Number.isInteger(+key)?+key:names.find(g=>g.id===key).index;
    const centre=new T.Vector3().fromArray(pos,3*i);
    const normal=new T.Vector3().fromArray(axis,3*i).normalize();
    const update=discVolume(mesh,box,material,centre,normal,names[i]?.rotation,profile[4*i+3],
      profile[4*i+2]%8,tiles[drawIndex(i)],i===needle.index);
    slots[drawIndex(i)]=slot+1;
    const flank=i===3369||i===5540;
    featured.set(i,{centre,update,slot,gain,limit,end,flank});
  }
  geo.setAttribute('accent',new T.InstancedBufferAttribute(slots,1));
  const eye=new T.Vector3(),clip=new T.Vector3(),viewer=new T.Vector3(),inverse=new T.Quaternion();
  const foregroundWeight=depth=>1-smoothstep(depth/Math.max(1,uniforms.homeDepth.value),.65,1);
  const scaleAt=(i,mly,centre,depth)=>{
    const entry=featured.get(i);
    if(entry)return params[3*entry.slot];
    const plane=uniforms.departurePlane.value;
    const along=smoothstep((centre.dot(plane)+plane.w)/Math.max(1e6,centre.length()),-.54,0);
    const lift=galaxyScale(mly,profile[4*i+1],i<names.length,along);
    // Reduce only the extra magnification in the crowded cluster core.
    // This is a property of each catalogue position, fixed throughout the shot.
    const spacing=.4+.6*smoothstep(centre.distanceTo(virgoCentre),5e6,12e6);
    return 1+(lift-1)*spacing*foregroundWeight(depth);
  };
  function update(pose){
    const {mapLevel:level,f,camera}=pose;
    const visibility=uniforms.fieldWeight.value=1-smoothstep(pose.fieldMpc,5,36);
    mesh.visible=level>6.96&&visibility>.001;
    if(!mesh.visible)return;
    uniforms.focal.value=f;
    eye.set(0,0,-R0).applyMatrix4(group.matrix).applyMatrix4(camera.matrixWorldInverse);
    uniforms.homeDepth.value=-eye.z/unitLy;
    uniforms.level.value=level;
    const {normal,constant}=pose.departurePlane;
    uniforms.departurePlane.value.set(normal.x,normal.y,normal.z,constant);
    // Settle before departure. During the flight only position, range
    // and perspective determine when these galaxies enter and recede.
    const wide=smoothstep(camera.aspect,.89,1.48);
    uniforms.smallLight.value.set(wide,1-wide).multiplyScalar(smoothstep(level,7.57,7.97));
    const profileView=!pose.needlePass&&pose.galaxyTarget!==needle.id;
    const screenAxis=uniforms.needleAxis.value=profileView?(camera.aspect<1?needleTall:needleWide):measured;
    viewer.subVectors(camera.position,group.position).applyQuaternion(inverse.copy(group.quaternion).invert()).divideScalar(unitLy);
    // These two discs clear the sides of the wide field at departure.
    // Keep the initial view and narrower fields free of enlarged discs.
    const flankWeight=smoothstep(camera.aspect,1.32,1.72)*smoothstep(level,7.88,8.02);
    for(const [i,{centre,update,slot,gain,limit,end,flank}] of featured){
      eye.copy(centre).applyMatrix4(group.matrix).applyMatrix4(camera.matrixWorldInverse);
      const range=eye.length()/unitLy,mly=range*1e-6,r=profile[4*i];
      const strength=flank?flankWeight:i===needle.index&&camera.aspect<1?.72:1;
      const emphasis=pose.needlePass?0:strength*smoothstep(mly,1.5,4)*(1-smoothstep(mly,limit,end));
      const scale=galaxyScale(mly,profile[4*i+1],i<names.length);
      const close=Math.max(emphasis,foregroundWeight(-eye.z/unitLy));
      params[slot*3]=(1+(scale-1)*close)*(1+(gain-1)*emphasis);
      const light=(1-.57*smoothstep(mly,18,65))*(flank?.055+.945*strength:1);
      params[slot*3+1]=light;
      const radius=r*params[slot*3]*(.54+.46*light);
      const alpha=eye.z<0?visibility*smoothstep(level,7.04,7.96)*smoothstep(range/r,.45,2.4)*light:0;
      const blend=update(viewer,range,radius,f,alpha*(i===needle.index?.9:.96),screenAxis);
      params[3*slot+2]=blend;
      if(i===needle.index)uniforms.needleBlend.value=blend;
    }
    for(const item of names){
      eye.copy(item.pos).applyMatrix4(group.matrix).applyMatrix4(camera.matrixWorldInverse);
      const depth=-eye.z/unitLy,range=eye.length()/unitLy;
      item.alpha=depth>0?visibility*(item.local?smoothstep(level,6.96,7.42)*(1-smoothstep(level,8.07,8.48)):
        smoothstep(level,7.04,7.96))*smoothstep(range/item.radius,.45,2.4):0;
      const lift=item.local?1:scaleAt(item.index,range*1e-6,item.pos,depth);
      item.size=depth>0?f*item.radius*lift/depth:0;
    }
  }
  // A short cone for the rendered galaxy under the cursor. Do this only
  // on input. The renderer never iterates over 15k objects on each frame.
  function pick(x,y,camera,f,touch){
    if(!mesh.visible)return null;
    let score=Infinity,hit=-1;
    const {x:w,y:h}=screen.value;
    const matrix=new T.Matrix4().multiplyMatrices(camera.matrixWorldInverse,group.matrix);
    for(let i=0;i<rows;i++){
      const local=!!(profile[4*i+2]&localDwarf);
      if(local?uniforms.level.value>8.4:uniforms.level.value<7.2)continue;
      eye.fromArray(pos,3*i).applyMatrix4(matrix);
      const z=-eye.z/unitLy;
      if(z<=0)continue;
      clip.copy(eye).applyMatrix4(camera.projectionMatrix);
      const d=Math.hypot((clip.x+1)*.5*w-x,(1-clip.y)*.5*h-y);
      if(d>score)continue;
      if(z>70000000||local&&z>8000000)continue;
      const lift=local?1:scaleAt(i,eye.length()/unitLy*1e-6,clip.fromArray(pos,3*i),z);
      if(d>Math.max(touch?9:4,profile[4*i]*f/z*lift))continue;
      score=d;hit=i;
    }
    return hit<0?null:{pos:new T.Vector3().fromArray(pos,3*hit),id:names[hit]?.id??'field'};
  }
  return {mesh,names,update,pick};
}
