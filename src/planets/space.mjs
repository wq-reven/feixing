import {orbitVS,orbitFS} from '../shaders/paths.mjs';
import * as T from 'three';
import {uniforms} from './surface.mjs';
import {TAU} from '../astronomy/orbits.mjs';

const attr=(g,name,arr,n)=>g.setAttribute(name,new T.Float32BufferAttribute(arr,n));

function ribbonGeometry(){
  const count=640, g=new T.BufferGeometry(),pos=[],a=[],indices=[];
  for(let i=0;i<=count;i++){
    const t=i/count;
    for(const side of [-1,1]){
      pos.push(Math.cos(TAU*t),Math.sin(TAU*t),side);
      a.push(t);
    }
    if(i<count){const j=i*2;indices.push(j,j+2,j+1,j+2,j+3,j+1);}
  }
  attr(g,'position',pos,3);attr(g,'phase',a,1);g.setIndex(indices);
  return g;
}
const ribbon=ribbonGeometry();
// Project tangent and normal separately to maintain a smooth subpixel stroke.
export function makePath(scene,tint,resolution){
  const u={...uniforms({p:new T.Vector3(),q:new T.Vector3(),e:0,phaseNow:0,
    tint:new T.Color(tint).convertLinearToSRGB(),opacity:1,highlight:0}),screenSize:resolution};
  const mat=new T.ShaderMaterial({uniforms:u,transparent:true,side:T.DoubleSide,depthWrite:false,
    vertexShader:orbitVS,
    fragmentShader:orbitFS});
  mat.forceSinglePass=true;
  const path=new T.Mesh(ribbon,mat);
  path.renderOrder=-4;
  path.frustumCulled=false;
  scene.add(path);
  return {mesh:path,u,update(o,axis,opacity,hot) {
    path.visible=opacity>.001;
    if(!path.visible)return;
    u.p.value.fromArray(o.p).multiplyScalar(axis);
    u.q.value.fromArray(o.q).multiplyScalar(axis*Math.sqrt(1-o.e*o.e));
    u.e.value=o.e;
    u.phaseNow.value=o.E/TAU;
    u.opacity.value=opacity;u.highlight.value=hot;
  }};
}
