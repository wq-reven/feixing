import * as T from 'three';
import {landmarks,localDwarf,recordBytes,sharedDepth,virgoCentre} from '../astronomy/galaxy-field.mjs';
import {fieldVS,fieldFS} from '../shaders/galaxy-field.mjs';
import {discRotation} from '../astronomy/local-group.mjs';

const {smoothstep,clamp}=T.MathUtils;
const satellites=2560;
// Adopted major-axis PA and inclination in degrees. The sign of the tilt
// is a convention where the near side is not constrained by those angles.
const orientation={NGC3031:[330,59],NGC3034:[65,80],NGC5457:[39,18],NGC5194:[173,22],
  NGC4565:[-44.8,90],NGC4501:[140,59],NGC4321:[154.4,33],NGC4254:[68,30]};

// Angular size for captions and picking, matching the field vertex shader.
// Preserve the measured centre and return to true scale on close inspection.
export function galaxyScale(mly,power,named){
  const base=1+smoothstep(mly,.18,4)*1.3+smoothstep(mly,4,17)*.76;
  const layer=named?1:.42*smoothstep(power,.48,.97);
  const falloff=(1-.60*smoothstep(mly,5,19))*(1-smoothstep(mly,21,40));
  return base+layer*falloff*2.68*mly/(1+.23*mly);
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
    if(orientation[id])v.set(0,0,1).applyQuaternion(discRotation(p.clone().normalize(),...orientation[id]));
    v.toArray(axis,i*3);
    profile[4*i]=radius;profile[4*i+1]=brightness;profile[4*i+2]=flags;profile[4*i+3]=rnd();
  }
  for(let i=0;i<rows;i++){
    const j=i*recordBytes;
    p.set(view.getFloat32(j,true),view.getFloat32(j+4,true),view.getFloat32(j+8,true));
    const flags=view.getUint8(j+14),mag=view.getUint8(j+15)*.1,radius=view.getUint16(j+12,true)*4;
    const local=!!(flags&localDwarf),distance=p.length();
    if(flags&sharedDepth)p.setLength(distance+normal()*2050000);
    const brightness=local?clamp((mag-1)/15,.14,1):clamp((mag-12)/9,.08,1);
    const entry=landmarks[i];
    if(entry)names.push({id:entry[0],name:entry[1],index:i,pos:p.clone(),radius,distance,local});
    instance(i,radius,brightness,flags,entry?.[0]);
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

export function galaxyField(group,buffer,unitLy,screen,material){
  const {pos,axis,profile,names,rows}=unpackGalaxies(buffer);
  const geo=new T.InstancedBufferGeometry();
  geo.setIndex([0,1,2,0,2,3]);
  geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  for(const [key,values,size] of [['centre',pos,3],['axis',axis,3],['profile',profile,4]]){
    geo.setAttribute(key,new T.InstancedBufferAttribute(values,size));
  }
  // Tile 0 belongs to the separate M31 volume. Keep the mapping keyed
  // by catalogue ID even if the labelled subset is reordered.
  const tiles=new Uint8Array(pos.length/3);
  for(const {id,index} of names)tiles[index]=({NGC5457:1,NGC5194:2,NGC3031:3})[id]||0;
  geo.setAttribute('tile',new T.InstancedBufferAttribute(tiles,1));
  const uniforms={...material,unitLy:{value:unitLy},focal:{value:1},level:{value:0},screen,
    namedCount:{value:names.length},virgoCentre:{value:virgoCentre},fieldWeight:{value:1}};
  const mesh=new T.Mesh(geo,new T.ShaderMaterial({uniforms,vertexShader:fieldVS,fragmentShader:fieldFS,
    transparent:true,depthTest:false,depthWrite:false,blending:T.CustomBlending,
    blendSrc:T.OneMinusDstColorFactor,blendDst:T.OneFactor}));
  mesh.frustumCulled=mesh.visible=false;mesh.renderOrder=-16.8;
  group.add(mesh);
  const eye=new T.Vector3(),clip=new T.Vector3();
  function update(pose){
    const {mapLevel:level,f,camera}=pose;
    const visibility=uniforms.fieldWeight.value=1-smoothstep(pose.fieldMpc,5,36);
    mesh.visible=level>6.96&&visibility>.001;
    if(!mesh.visible)return;
    uniforms.focal.value=f;
    uniforms.level.value=level;
    geo.instanceCount=level>8.16?pos.length/3:rows;
    for(const item of names){
      eye.copy(item.pos).applyMatrix4(group.matrix).applyMatrix4(camera.matrixWorldInverse);
      const depth=-eye.z/unitLy,range=eye.length()/unitLy;
      item.alpha=depth>0?visibility*(item.local?smoothstep(level,6.96,7.42)*(1-smoothstep(level,8.07,8.48)):
        smoothstep(level,7.04,7.96))*smoothstep(range/item.radius,.45,2.4):0;
      const lift=item.local?1:galaxyScale(range*1e-6,profile[4*item.index+1],true);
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
    for(let i=0;i<Math.min(geo.instanceCount,rows);i++){
      const local=!!(profile[4*i+2]&localDwarf);
      if(local?uniforms.level.value>8.4:uniforms.level.value<7.2)continue;
      eye.fromArray(pos,3*i).applyMatrix4(matrix);
      const z=-eye.z/unitLy;
      if(z<=0)continue;
      clip.copy(eye).applyMatrix4(camera.projectionMatrix);
      const d=Math.hypot((clip.x+1)*.5*w-x,(1-clip.y)*.5*h-y);
      if(d>score)continue;
      if(z>70000000||local&&z>8000000)continue;
      const lift=local?1:galaxyScale(eye.length()/unitLy*1e-6,profile[4*i+1],i<names.length);
      if(d>Math.max(touch?9:4,profile[4*i]*f/z*lift))continue;
      score=d;hit=i;
    }
    return hit<0?null:{pos:new T.Vector3().fromArray(pos,3*hit),id:names[hit]?.id??'field'};
  }
  return {mesh,names,update,pick};
}
