import * as T from 'three';
import {AU,TAU} from '../astronomy/orbits.mjs';

// A reproducible population, not a catalogue of individual known bodies.
// The cold and dynamically hot populations have different inclinations.
export function makeKuiper(parent,dpr){
  let seed=7731;
  const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const count=15800,orbits=[],shape=[],pos=[];
  for(let i=0;i<count;i++){
    const cold=rnd()<.63;
    const a=cold?41+7*rnd():31+18*rnd();
    const e=rnd()*(cold?.045:.12);
    const tilt=(rnd()+rnd()-1)*(cold?.077:.45);
    orbits.push(a*AU,e,tilt,TAU*rnd());
    shape.push(TAU*rnd(),TAU/(365.25*a**1.5),rnd(),rnd()**6);
    pos.push(0,0,0);
  }
  const geometry=new T.BufferGeometry();
  for(const [key,data,n] of [['position',pos,3],['elements',orbits,4],['motion',shape,4]])
    geometry.setAttribute(key,new T.Float32BufferAttribute(data,n));
  const time={value:0},opacity={value:1};
  const dust=new T.Points(geometry,new T.ShaderMaterial({
    uniforms:{dpr,time,opacity},depthWrite:false,transparent:true,blending:T.AdditiveBlending,
    vertexShader:`
    attribute vec4 elements,motion;
    uniform float time,dpr;
    varying vec3 tint;
    void main(){
      float m=motion.x+motion.y*time,e=elements.y;
      float a=m+e*sin(m)*(1.+e*cos(m));
      float x=elements.x*(cos(a)-e),z=elements.x*sqrt(1.-e*e)*sin(a);
      vec2 node=vec2(cos(elements.w),sin(elements.w));
      vec2 flatPos=mat2(node,vec2(-node.y,node.x))*vec2(x,-z*cos(elements.z));
      gl_Position=projectionMatrix*modelViewMatrix*vec4(flatPos.x,z*sin(elements.z),flatPos.y,1.);
      gl_PointSize=dpr*(1.13+1.9*motion.w);
      tint=mix(vec3(.4,.68,1.),vec3(1.,.74,.55),pow(motion.z,2.))*(.36+.52*motion.w);
    }`,
    fragmentShader:`
    varying vec3 tint;
    uniform float opacity;
    void main(){
      float r=length(gl_PointCoord-.5);
      gl_FragColor=vec4(tint,opacity*(1.-smoothstep(.1,.5,r)));
    }`
  }));
  dust.visible=dust.frustumCulled=false;
  dust.renderOrder=-2;
  parent.add(dust);
  return (days,amount,profile,unitsPerAU)=>{
    dust.visible=amount>.001;
    if(!dust.visible)return;
    dust.scale.setScalar(unitsPerAU/AU);
    geometry.setDrawRange(0,profile.id==='low'?5200:profile.id==='medium'?9500:count);
    time.value=days;opacity.value=amount;
  };
}
