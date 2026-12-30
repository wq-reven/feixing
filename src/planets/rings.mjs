import * as T from 'three';
import {TAU} from '../astronomy/orbits.mjs';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {ringProfile} from '../shaders/ring-density.mjs';

// Radius in Saturn equatorial radii. Quantise turns over a long, repeating
// interval so the phase wraps without a cut or large float32 calendar dates.
export const ringPeriod=32;
export const ringAngle=(days,r)=>TAU*((days%ringPeriod)/ringPeriod)*Math.round(5.725*ringPeriod/Math.pow(r,1.5));

const orbit=`
${ringProfile}
uniform sampler2D ringmap;
uniform float ringTime,polar;
uniform vec3 eye,sunward;
attribute vec4 orbit;
varying vec3 iceTint;
varying float coverage;
vec3 place(float radius,float a,float thickness){
  float turns=floor(183.2*inversesqrt(radius*radius*radius)+.5);
  a+=turns*ringTime;
  return vec3(radius*cos(a),thickness,-radius*sin(a));
}
float transmission(vec3 p){
  vec3 q=p/vec3(1.,polar,1.);
  vec3 L=normalize(sunward/vec3(1.,polar,1.));
  return smoothstep(.975,1.025,length(q+max(dot(-q,L),0.)*L));
}
float density(float r){
  if(r<1.12||r>2.34)return 0.;
  return ringDensity(r,textureLod(ringmap,vec2((r-1.12)/1.22,.5),0.).a,.00005);
}
`;
const pointVS=orbit+`
uniform float pointScale,particleMix,nearMix;
void main(){
  float radius=orbit.x;
  float angle=orbit.y;
  bool nearby=orbit.w>.69;
  if(nearby){
    // Concentrate a portion of the dust near the observer. Recycle the
    // same seeds beyond the invisible edge, never throughout the ring.
    if(nearMix==0.){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
    float mid=length(eye.xz);
    radius=mid+mod(radius-mid+.39,.78)-.39;
    float turns=floor(183.2*inversesqrt(radius*radius*radius)+.5);
    float phi=atan(-eye.z,eye.x),sector=6.283185307/12.;
    angle=phi+mod(angle+turns*ringTime-phi+.5*sector,sector)-.5*sector;
  }
  vec3 p=nearby?vec3(radius*cos(angle),orbit.z*.021,-radius*sin(angle)):place(radius,angle,orbit.z*.007);
  float d=distance(p,eye);
  float strength=density(radius);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  float close=1.-smoothstep(.04,.6,d);
  float k=fract(orbit.w*43.74);
  gl_PointSize=pointScale*(.88+k*.94+close*(.47+1.79*k));
  iceTint=mix(vec3(.63,.737,.885),vec3(.99,.894,.75),k)*(.11+.89*transmission(p));
  float fade=nearby?nearMix*(1.-smoothstep(.21,.355,d)):1.;
  coverage=particleMix*fade*strength*(.12+.41*k+.24*close)*smoothstep(.003,.02,d);
}`;
const pointFS=`
varying vec3 iceTint;
varying float coverage;
void main(){
  float r=length(gl_PointCoord-.5);
  gl_FragColor=vec4(iceTint,coverage*(1.-smoothstep(.08,.5,r)));
}`;

const iceVS=orbit+`
attribute vec4 tumble;
varying vec3 face,delta,viewRay;
varying vec3 local;
varying float sunlight;
void main(){
  // Tile a small polar neighbourhood around the eye. Recycle instances
  // only after they have faded away at the outer edge of the neighbourhood.
  float mid=length(eye.xz);
  float radius=mid+mod(orbit.x-mid+.30,.60)-.30;
  float turns=floor(183.2*inversesqrt(radius*radius*radius)+.5);
  float angle=atan(-eye.z,eye.x),period=6.283185307/16.;
  float a=angle+mod(orbit.y+ringTime*turns-angle+.5*period,period)-.5*period;
  float densityHere=density(radius);
  vec3 center=vec3(radius*cos(a),orbit.z*.018,-radius*sin(a));
  float d=distance(center,eye);
  float size=.00019+.00065*orbit.w+.0033*pow(orbit.w,7.);
  float edge=(1.-smoothstep(.12,.211,d))*smoothstep(.002,.012,d);
  coverage=edge*smoothstep(.0,.22,densityHere-tumble.w*.71);
  if(radius<1.12||radius>2.34||coverage<.001){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  float phi=ringTime*(65.+floor(tumble.w*180.))+orbit.w*52.;
  vec3 axis=normalize(tumble.xyz);
  float sn=sin(phi),cs=cos(phi);
  mat3 rotation=mat3(cs)+outerProduct(axis,axis)*(1.-cs)
     +mat3(0.,axis.z,-axis.y,-axis.z,0.,axis.x,axis.y,-axis.x,0.)*sn;
  vec3 stretch=.54+.81*abs(axis);
  local=position;
  float chip=.114*sin(dot(position,axis)*7.5+orbit.w*21.)+.068*cos(dot(position,axis.yzx)*11.);
  delta=rotation*(position*stretch)*(1.+chip)*size*sqrt(coverage);
  face=normalize(rotation*(normal/stretch));
  viewRay=eye-center-delta;
  iceTint=mix(vec3(.584,.669,.746),vec3(.926,.862,.742),tumble.w)*(.72+.36*fract(19.*orbit.w));
  sunlight=transmission(center);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(center+delta,1.);
}`;
const iceFS=`
varying vec3 face,local,iceTint,delta,viewRay;
varying float sunlight;
uniform vec3 sunward;
void main(){
  vec3 facet=normalize(cross(dFdx(delta),dFdy(delta)));
  vec3 N=normalize(mix(facet,normalize(face),.39)),V=normalize(viewRay);
  float litSide=dot(N,sunward),lambert=max(litSide,0.);
  float rim=pow(1.-max(0.,dot(N,V)),3.);
  float spec=pow(max(0.,dot(N,normalize(V+sunward+1e-6))),51.);
  float crack=abs(sin(dot(local,vec3(8.,11.,6.))+.78*sin(15.*local.z)+2.2*iceTint.r));
  float veins=.93+.045*sin(local.y*24.+sin(local.x*15.)*2.)+.056*cos(37.*local.z);
  veins*=.83+.17*smoothstep(.0,.135+fwidth(crack),crack);
  vec3 cold=vec3(.114,.164,.242)+vec3(.067,.074,.086)*max(0.,-litSide);
  vec3 lit=iceTint*(cold+sunlight*(.052+1.04*sqrt(lambert)))*veins;
  lit+=sunlight*(vec3(.8,.87,1.)*.46*spec+.23*rim*vec3(.52,.78,1.));
  gl_FragColor=vec4(lit,1.);
}`;

export function ringDebris(group,u){
  let seed=367;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const uniforms={...u,pointScale:{value:1},particleMix:{value:0},nearMix:{value:0}};
  const count=42000,total=3200;
  let dust,ice;
  function create(){
    const cloud=new T.BufferGeometry(),coords=new Float32Array(count*4);
    for(let i=0;i<count;i++)coords.set([1.12+random()*1.22,random()*TAU,random()-.5,random()],i*4);
    cloud.setAttribute('position',new T.BufferAttribute(new Float32Array(count*3),3));
    cloud.setAttribute('orbit',new T.BufferAttribute(coords,4));
    dust=new T.Points(cloud,new T.ShaderMaterial({uniforms,vertexShader:pointVS,fragmentShader:pointFS,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
    dust.frustumCulled=false;dust.renderOrder=2;
    group.add(dust);
    // The same 80 facets only need 42 vertex evaluations per instance.
    const crystal=mergeVertices(new T.IcosahedronGeometry(1,1).deleteAttribute('normal').deleteAttribute('uv'));
    const vertices=crystal.getAttribute('position'),v=new T.Vector3();
    for(let i=0;i<vertices.count;i++){
      v.fromBufferAttribute(vertices,i);
      v.multiplyScalar(1+.12*Math.cos(6*v.x+3*v.y)+.11*Math.sin(5*v.y-3*v.z));
      vertices.setXYZ(i,v.x,v.y,v.z);
    }
    crystal.computeVertexNormals();
    const geometry=new T.InstancedBufferGeometry();
    geometry.setIndex(crystal.index);
    geometry.setAttribute('position',vertices);geometry.setAttribute('normal',crystal.attributes.normal);
    const seeds=new Float32Array(total*4),spin=new Float32Array(total*4);
    for(let i=0;i<total;i++){
      seeds.set([random()*.6,random()*TAU/16,random()-.5,random()],i*4);
      spin.set([random()*2-1,random()*2-1,random()*2-1,random()],i*4);
    }
    geometry.setAttribute('orbit',new T.InstancedBufferAttribute(seeds,4));
    geometry.setAttribute('tumble',new T.InstancedBufferAttribute(spin,4));
    ice=new T.Mesh(geometry,new T.ShaderMaterial({uniforms,vertexShader:iceVS,fragmentShader:iceFS}));
    ice.frustumCulled=false;group.add(ice);
  }
  return (days,dpr,compact)=>{
    uniforms.ringTime.value=TAU*(days%ringPeriod)/ringPeriod;
    const eye=u.eye.value;
    const altitude=Math.abs(eye.y);
    const distance=Math.hypot(altitude,Math.max(0,Math.abs(Math.hypot(eye.x,eye.z)-1.73)-.61));
    const blend=Math.max(T.MathUtils.smoothstep(u.screenRadius.value,215,670),
      1-T.MathUtils.smoothstep(distance,.19,1.24));
    if(!dust&&blend>.001)create();
    if(!dust)return;
    dust.visible=blend>.001;ice.visible=distance<.215;
    if(!dust.visible)return;
    uniforms.nearMix.value=1-T.MathUtils.smoothstep(distance,.115,.33);
    uniforms.pointScale.value=Math.min(dpr,2);
    uniforms.particleMix.value=blend;
    dust.geometry.setDrawRange(0,compact?17500:count);
    ice.geometry.instanceCount=compact?1550:total;
  };
}
