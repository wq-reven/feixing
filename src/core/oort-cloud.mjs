import * as T from 'three';
import {AU} from '../astronomy/orbits.mjs';
import {LY} from './cosmic-zoom.mjs';
import {oortVS,oortFS,nucleusVS,nucleusFS} from '../shaders/oort.mjs';

const unit=AU*LY;
const {smoothstep}=T.MathUtils;
const slot=value=>({value});
const types=3;

// Points and meshes share one set of heliocentric positions, in light years.
// A resolved body never follows the camera or respawns at the screen edge.
export function oortCloud(group,{pos,light},screen,dpr,textures,rockGeometry){
  const u={dpr,focal:slot(1),unitLy:slot(unit),fieldLy:slot(1),opacity:slot(0),selected:slot(-1)};
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(pos,3));
  geo.setAttribute('ice',new T.BufferAttribute(light,4));
  const points=new T.Points(geo,new T.ShaderMaterial({uniforms:u,vertexShader:oortVS,fragmentShader:oortFS,
    transparent:true,depthWrite:false}));
  points.visible=points.frustumCulled=false;points.renderOrder=-9;
  group.add(points);

  const material=new T.ShaderMaterial({transparent:true,vertexShader:nucleusVS,fragmentShader:nucleusFS,
    uniforms:{rockMap:slot(textures.mercury),
      grain:slot(textures.granules),slopeMap:slot(textures.lunar_slope)}});
  textures.link(material.uniforms);
  const batches=Array.from({length:types*2},(_,i)=>{
    const detailed=i>=types,capacity=detailed?8:128;
    const mesh=new T.InstancedMesh(rockGeometry(i%types,detailed),material,capacity);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(3*capacity),3).setUsage(T.DynamicDrawUsage);
    mesh.visible=mesh.frustumCulled=false;mesh.count=0;mesh.renderOrder=7;
    group.add(mesh);
    return mesh;
  });
  const eye=new T.Vector3(),centre=new T.Vector3(),scale=new T.Vector3(),rotation=new T.Quaternion();
  const matrix=new T.Matrix4(),angles=new T.Euler(),visible=[];
  let count=0;
  function update(pose,origin,opacity,density){
    const {camera,f,environmentSpan}=pose;
    count=0;
    for(const mesh of batches){mesh.visible=false;mesh.count=0}
    eye.subVectors(camera.position,origin).divideScalar(unit);
    const radius=eye.length()*LY;
    const distant=opacity*smoothstep(Math.max(environmentSpan,radius*.65),400,3500);
    points.visible=distant>.001;
    if(!points.visible)return;
    const total=Math.round(pos.length/3*density);
    geo.setDrawRange(0,total);
    u.opacity.value=distant;u.focal.value=f;u.fieldLy.value=environmentSpan/LY;
    const selected=u.selected.value=pose.iceIndex??-1;
    if(selected<0&&(radius<640||radius>168000))return;
    const e=camera.matrixWorldInverse.elements,w=screen.value.x,h=screen.value.y;
    const depthSun=e[2]*eye.x+e[6]*eye.y+e[10]*eye.z;
    const sunX=w*pose.x-f*(e[0]*eye.x+e[4]*eye.y+e[8]*eye.z)/depthSun;
    const sunY=h*pose.y+f*(e[1]*eye.x+e[5]*eye.y+e[9]*eye.z)/depthSun;
    for(let i=0,j=0,k=0;i<total;i++,j+=3,k+=4){
      const r=light[k],size=light[k+1];
      const x=pos[j]-eye.x,y=pos[j+1]-eye.y,z=pos[j+2]-eye.z;
      const distance2=x*x+y*y+z*z;
      if(i!==selected&&distance2>=.68*.68*r*r)continue;
      const depth=-(e[2]*x+e[6]*y+e[10]*z);
      if(depth<=0)continue;
      const factor=f/depth,px=factor*size;
      if(px<=1.65)continue;
      const sx=w*pose.x+(e[0]*x+e[4]*y+e[8]*z)*factor;
      const sy=h*pose.y-(e[1]*x+e[5]*y+e[9]*z)*factor;
      const margin=px*1.8;
      if(sx< -margin||sx>w+margin||sy< -margin||sy>h+margin)continue;
      const range=Math.sqrt(distance2);
      const mix=(i===selected?1:1-smoothstep(range/r,.48,.68))*smoothstep(px,1.65,3.8);
      const alpha=opacity*mix*smoothstep(range/size,1.4,2.2);
      if(alpha<.002)continue;
      const mesh=batches[i%types+(px>31?types:0)];
      if(mesh.count>=mesh.instanceMatrix.count)continue;
      const seed=light[k+2],index=mesh.count++;
      centre.fromArray(pos,j);
      rotation.setFromEuler(angles.set(seed*37,i*1.51,seed*93));
      scale.set(1.16+.16*seed,.62+.22*seed,.84+.09*Math.sin(i)).multiplyScalar(size);
      mesh.setMatrixAt(index,matrix.compose(centre,rotation,scale));
      mesh.instanceColor.setXYZ(index,seed,1-seed,alpha);
      if(alpha>.9&&depthSun>depth&&Math.hypot(sx-sunX,sy-sunY)<px*.70)pose.sunCovered=true;
      if(px>=3&&alpha>.18){
        const hit=visible[count]??(visible[count]={});
        hit.x=sx;hit.y=sy;hit.px=px;hit.depth=depth;hit.id=i;
        count++;
      }
    }
    for(const mesh of batches)if(mesh.count){
      mesh.visible=true;
      for(const att of [mesh.instanceMatrix,mesh.instanceColor]){
        att.clearUpdateRanges();
        att.addUpdateRange(0,mesh.count*att.itemSize);
        att.needsUpdate=true;
      }
    }
  }
  function target(id,centre){
    return {point:new T.Vector3().fromArray(pos,id*3).multiplyScalar(unit),centre,
      ice:light[id*4+1]*unit,iceIndex:id};
  }
  function pick(x,y,pose,touch=false){
    let hit;
    for(let i=0;i<count;i++){
      const a=visible[i];
      if(Math.hypot(x-a.x,y-a.y)<=Math.max(4,a.px)&&(!hit||a.depth<hit.depth))hit=a;
    }
    if(hit)return target(hit.id,hit.px<18);
    if(!pose||pose.stage!==3||!points.visible||u.opacity.value<.1)return null;
    // Unresolved flecks have real depths too. Find the nearest projected
    // sample on a new pointer ray, not a point on the Sun's focal plane.
    const e=pose.camera.matrixWorldInverse.elements,f=pose.f;
    const u0=(x-pose.x*screen.value.x)/f,v0=(pose.y*screen.value.y-y)/f;
    let best=-1,miss=((touch?8:3.5)/f)**2;
    for(let i=0,j=0,k=0;i<geo.drawRange.count;i++,j+=3,k+=4){
      const a=light[k]/u.fieldLy.value;
      if(a<.015||a>2.97)continue;
      const dx=pos[j]-eye.x,dy=pos[j+1]-eye.y,dz=pos[j+2]-eye.z;
      const z=-(e[2]*dx+e[6]*dy+e[10]*dz);
      if(z<=0)continue;
      const du=e[0]*dx+e[4]*dy+e[8]*dz-z*u0;
      if(du*du>=miss*z*z)continue;
      const dv=e[1]*dx+e[5]*dy+e[9]*dz-z*v0;
      const d=(du*du+dv*dv)/(z*z);
      if(d<miss){miss=d;best=i}
    }
    return best<0?null:target(best,true);
  }
  function sample(){
    // Pick an existing outer-cloud sample common to every quality preset.
    for(let k=0;k<light.length;k+=4){
      if(light[k]*LY<25000||light[k+2]<.92)continue;
      return target(k/4,true);
    }
  }
  return {update,pick,sample};
}
