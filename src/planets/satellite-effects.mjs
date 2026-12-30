import * as T from 'three';
import {billboardVS} from '../shaders/surface.mjs';

function generator(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

// One small seamless relief field for the unobserved portions of the maps.
// Central depressions and bright rims are illustrative, with no named sites.
let relief;
export function craterSlopes(){
  if(relief)return relief;
  const n=256,area=n*n,heights=new Float32Array(area),bytes=new Uint8Array(area*2);
  const random=generator(9434),index=(x,y)=>(x&255)+n*(y&255);
  for(let i=0;i<380;i++){
    const x=random()*n,y=random()*n,r=1.2+14*Math.pow(random(),8),rim=.24+random()*.26;
    const limit=r*1.46;
    for(let v=Math.floor(y-limit);v<y+limit;v++)for(let u=Math.floor(x-limit);u<x+limit;u++){
      const d=Math.sqrt((u-x)**2+(v-y)**2)/r;
      if(d>1.46)continue;
      const wall=Math.max(0,1-Math.abs(d-.95)*3.3);
      const bowl=Math.min(0,d*d-.79);
      heights[index(u,v)]+=r*(rim*wall*wall+.56*bowl);
    }
  }
  const slope=v=>Math.min(255,Math.max(0,128+v*52));
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=index(x,y)*2;
    bytes[i]=slope(heights[index(x-1,y)]-heights[index(x+1,y)]);
    bytes[i+1]=slope(heights[index(x,y-1)]-heights[index(x,y+1)]);
  }
  relief=new T.DataTexture(bytes,n,n,T.RGFormat);
  relief.wrapS=relief.wrapT=T.RepeatWrapping;relief.generateMipmaps=true;
  relief.minFilter=T.LinearMipmapLinearFilter;relief.magFilter=T.LinearFilter;
  relief.needsUpdate=true;
  return relief;
}

// Positions and heights are art direction in rotating, moon-local coordinates.
// Two transverse velocity components spread each ballistic fountain in 3D.
const vents={
  Io:[[.65,.713,.17],[.55,.58,.115],[.74,.28,.12],[.02,.267,.155],[.343,.847,.13],[.92,.68,.115]],
  Enceladus:[[.16,.021,.39],[.47,.046,.27],[.78,.043,.31],[.95,.031,.21]],
  Triton:[[.13,.19,.072],[.4,.15,.092],[.74,.21,.061]]
};
function plumes(m){
  const random=generator(4163),locations=vents[m.en],lava=m.en==='Io';
  const count=locations.length*(lava?880:1040);
  const base=new Float32Array(count*3),motion=new Float32Array(count*4);
  for(let i=0;i<count;i++){
    const [u,v,h]=locations[i%locations.length],lon=2*Math.PI*u,lat=(v-.5)*Math.PI;
    const angle=6.283185*random(),spread=h*(lava?.92:.29)*Math.sqrt(random());
    base.set([-Math.cos(lon)*Math.cos(lat),Math.sin(lat),Math.sin(lon)*Math.cos(lat)],3*i);
    motion.set([spread*Math.cos(angle),spread*Math.sin(angle),h*(.52+.48*random()),random()],4*i);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(base,3));
  geometry.setAttribute('motion',new T.BufferAttribute(motion,4));
  const points=new T.Points(geometry,new T.ShaderMaterial({
    uniforms:{...m.u,scale:{value:1}},blending:T.AdditiveBlending,transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec4 motion;
      uniform vec3 sunward;
      uniform float pixels,scale,clockSec;
      uniform int kind;
      varying vec3 colour;
      void main(){
        float age=fract(motion.w+clockSec*(.067+.019*fract(motion.w*197.)));
        vec3 east=normalize(cross(position,vec3(0.,1.,0.)));
        vec3 side=motion.x*east+motion.y*cross(east,position);
        float peak=4.*age*(1.-age);
        bool lava=kind==3;
        float plume=lava?peak:age*(2.-age);
        vec3 pt=position*(.998+plume*motion.z)+side*age*(lava?1.32:1.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(pt,1.);
        float size=clamp(pixels*.009,1.4,8.)*(.64+.98*fract(motion.w*72.));
        gl_PointSize=scale*size;
        float fade=smoothstep(.0,.14,age)*(1.-smoothstep(.53,1.,age));
        float flux=(lava?.17:kind==6?.066:.177)*fade*smoothstep(54.,154.,pixels);
        float day=smoothstep(-.85,.42,dot(position,sunward));
        vec3 ice=vec3(.48,.79,1.)*(.26+.74*day);
        vec3 sulphur=mix(vec3(1.,.235,.028),ice,smoothstep(.025,.43,age));
        colour=(lava?sulphur:ice)*flux;
      }`,
    fragmentShader:`
      varying vec3 colour;
      void main(){
        vec2 p=2.*gl_PointCoord-1.;
        float r=max(0.,1.-dot(p,p));
        gl_FragColor=vec4(colour*r*r,1.);
      }`
  }));
  points.frustumCulled=false;points.renderOrder=4;
  return points;
}
function atmosphere(m){
  const extent=1.14;
  const halo=new T.Mesh(new T.RingGeometry(.993/extent,1,144),new T.ShaderMaterial({
    uniforms:{...m.u,extent:{value:extent},radius:{value:1},polar:{value:1}},
    vertexShader:billboardVS,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    fragmentShader:`
      uniform vec3 eye,sunward;
      varying vec2 xy;
      varying vec3 limbBasis;
      void main(){
        float h=max(0.,length(xy)-1.);
        float inv=min(1.,1./length(eye));
        vec3 N=normalize(limbBasis)*sqrt(1.-inv*inv)+eye*inv*inv;
        float lit=smoothstep(-.36,.49,dot(N,sunward));
        float back=max(0.,-dot(normalize(eye),sunward));
        vec3 haze=vec3(1.,.567,.211)*exp(-135.*h)*(.157+.65*lit+.36*back);
        haze+=vec3(.245,.53,1.)*exp(-54.*h)*(.18+.73*lit+.48*back);
        haze+=vec3(.121,.263,.612)*exp(-240.*abs(h-.021))*(.16+.29*lit);
        gl_FragColor=vec4(haze*(1.-smoothstep(.082,.14,h)),1.);
      }`
  }));
  halo.frustumCulled=false;halo.renderOrder=3;
  return halo;
}

export function satelliteEffects(m,dpr){
  if(!vents[m.en]&&m.en!=='Titan')return;
  const titan=m.en==='Titan';
  const visible=m.u.inspect.value&&m.px>54&&(!titan||!m.u.titanSurface.value);
  if(!m.effect&&visible){
    m.effect=titan?atmosphere(m):plumes(m);
    m.group.add(m.effect);
  }
  if(!m.effect)return;
  m.effect.visible=visible;
  if(!visible)return;
  if(titan)m.effect.material.uniforms.radius.value=m.rad;
  else m.effect.material.uniforms.scale.value=Math.min(2,dpr);
}
