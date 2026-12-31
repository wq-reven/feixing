import {uranusRingFS,surfaceVS,planetFS,solarFS,ringVS,ringFS,billboardVS,atmosphereFS,glare,corona} from '../shaders/surface.mjs';
import {prominences} from '../shaders/solar.mjs';
import {earthAtmosphere} from '../shaders/earth.mjs';
import {ringDebris} from './rings.mjs';
import * as T from 'three';
import {RAD,TAU} from '../astronomy/orbits.mjs';
import {spinPhase} from '../astronomy/bodies.mjs';
import {plutoFrame} from '../astronomy/frames.mjs';

export const uniforms = values=>Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value}]));

// A small projected disk only needs enough segments for a sub-pixel
// silhouette. Keep the original dense geometry for close inspection.
const spheres=[[24,16],[44,28],[76,48],[112,72],[156,98]].map(
  ([lon,lat])=>new T.SphereGeometry(1,lon,lat));
let closeSphere;
// A small, repeatable pair of independent roughness fields. Mipmaps remove
// subpixel ripples on distant water and keep the glint stable during a drag.
function earthGrain(){
  const bytes=new Uint8Array(256*256*2);
  let seed=41903;
  for(let i=0;i<bytes.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    bytes[i]=seed>>>24;
  }
  const tex=new T.DataTexture(bytes,256,256,T.RGFormat);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.generateMipmaps=true;
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;
  tex.needsUpdate=true;
  return tex;
}
const v=new T.Vector3(), l=new T.Vector3(), q=new T.Quaternion();
export function buildBody(data,textures,scene){
  const group=new T.Group();
  const tilt=data.tilt*RAD;
  // A fixed spin axis, independent of the orbital phase.
  const axis=new T.Vector3(Math.sin(tilt),Math.cos(tilt),0);
  const azimuth={Saturn:-2.42,Earth:1.10,Uranus:1.16,Jupiter:.7,Neptune:-1.28}[data.en]??0;
  axis.applyAxisAngle(new T.Vector3(0,1,0),azimuth);
  if(data.en==='Pluto')plutoFrame(group.quaternion);
  else group.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis);
  scene.add(group);
  const sun=data.en==='Sun', saturn=data.en==='Saturn';
  const u=uniforms({albedo:textures[sun?'aia2284':data.en==='Moon'?'lunar':data.map||data.en.toLowerCase()],tone:new T.Vector3(...(data.tone||[1,1,1])),
    contrast:data.contrast||1, polar:data.flat||1, haze:data.haze||0, air:new T.Color(data.tint).convertLinearToSRGB(),
    spin:0,spinStep:0,showClouds:true,cloudOpacity:1,clockSec:0,radius:1,backscatter:0,sunward:new T.Vector3(),eye:new T.Vector3(),light2D:new T.Vector3(),
    eclipse:Array.from({length:7},()=>new T.Vector4()),eclipseCount:0,sunSize:0,sunParallax:0,moonLight:new T.Vector3(),
    screenRadius:0,passLight:0,solarCloseup:0,photosphere:0,umbra:textures.umbra,convection:textures.convection,lunarSlope:textures.lunar_slope,granules:textures.granules,glint:textures.glare,flames:textures.flames,
    ringmap:textures.saturn_ring_alpha,night:textures.earth_lights,clouds:textures.earth_ir});
  if(sun)Object.assign(u,uniforms({flightLight:0,solarPixels:0}));
  if(saturn)u.ringTime={value:0};
  if(data.en==='Jupiter')Object.assign(u,uniforms({stormPhase:0,stormCentre:new T.Vector2(.370,.389),stormStudy:false}));
  if(data.en==='Earth')Object.assign(u,uniforms({onlineEnabled:false,onlineTable:null,
    earthRelief:textures.earth_relief,earthGrain:earthGrain(),polarIce:textures.polarIce,iceWeight:0}));
  if(data.en==='Earth'||data.en==='Mars'){
    Object.assign(u,uniforms({surfaceEnabled:false,surfaceTable:null,surfaceLayers:null}));
  }
  textures.link(u);
  const mesh=new T.Mesh(spheres[0],new T.ShaderMaterial({uniforms:u,vertexShader:surfaceVS,fragmentShader:sun?solarFS:planetFS,
    defines:{[data.en.toUpperCase()]:1}}));
  group.add(mesh);
  const particles=saturn?ringDebris(group,u):null;
  if(saturn){
    const ring=new T.Mesh(new T.RingGeometry(1.12,2.34,256).rotateX(-Math.PI/2),
      new T.ShaderMaterial({uniforms:u,side:T.DoubleSide,transparent:true,depthWrite:false,vertexShader:ringVS,fragmentShader:ringFS}));
    ring.material.forceSinglePass=true;
    group.add(ring);
  }
  if(data.en==='Uranus'){
    // PDS Ring-Moon Systems Node radii. Very narrow rings use fractional
    // pixel coverage, so a distant ring never fills in as a solid disc.
    const icy=new T.Mesh(new T.RingGeometry(1.46,2.15,256).rotateX(-Math.PI/2),
      new T.ShaderMaterial({uniforms:u,side:T.DoubleSide,transparent:true,depthWrite:false,vertexShader:ringVS,
        fragmentShader:uranusRingFS}));
    icy.material.forceSinglePass=true;
    group.add(icy);
  }
  const halos=[];
  function halo(extent,fragmentShader){
    const earth=data.en==='Earth';
    const mat=new T.ShaderMaterial({uniforms:{...u,extent:{value:extent}},vertexShader:billboardVS,
      defines:sun?{}:{ATMOSPHERIC_LIMB:1},
      fragmentShader,blending:T.AdditiveBlending,transparent:true,depthWrite:false});
    // Skip the opaque disk and empty corners before shading the corona.
    const geometry=new T.RingGeometry((sun?.99:earth?.954:Math.min(.989,data.flat||1)*.98)/extent,1,160);
    const plane=new T.Mesh(geometry,mat);
    plane.frustumCulled=false;
    plane.renderOrder=3;
    group.add(plane);
    halos.push(plane);
  }
  const loops=sun?prominences(u):null;
  if(sun){halo(6.25,glare);halo(1.61,corona);group.add(loops);}
  else if(data.en==='Earth')halo(1.23,earthAtmosphere);
  else if(data.haze) halo(1.23,atmosphereFS);

  const b={...data,group,mesh,u,pos:group.position,rad:data.r,equator:data.km/Math.cbrt(data.flat||1),angle:0,screen:new T.Vector3(),px:0,
    update(camera,elapsedDays,seconds,photosphere,rate,dpr) {
      const pixels=b.px*dpr;
      mesh.geometry=spheres[pixels<18?0:pixels<60?1:pixels<156?2:pixels<330?3:4];
      if((data.en==='Earth'||sun)&&pixels>1250){
        closeSphere??=new T.SphereGeometry(1,384,240);
        mesh.geometry=closeSphere;
      }
      group.scale.setScalar(b.rad);
      q.copy(group.quaternion).invert();
      u.radius.value=b.rad;
      u.backscatter.value=0;
      u.screenRadius.value=b.px;
      u.photosphere.value=photosphere?1:0;
      if(camera.isOrthographicCamera)u.eye.value.set(0,0,1).applyQuaternion(camera.quaternion).applyQuaternion(q).multiplyScalar(1e5);
      else u.eye.value.copy(camera.position).sub(scene.position).sub(b.pos).applyQuaternion(q).multiplyScalar(1/b.rad);
      l.copy(b.pos).negate().normalize();
      u.sunward.value.copy(l).applyQuaternion(q);
      u.light2D.value.copy(l).transformDirection(camera.matrixWorldInverse);
      u.clockSec.value=seconds;
      u.spin.value=b.angle+spinPhase(b,elapsedDays);
      if(u.stormPhase)u.stormPhase.value=TAU*((elapsedDays%4.5)/4.5);
      u.spinStep.value=rate/(60*b.day);
      if(particles)particles(elapsedDays,dpr,innerWidth<=700||innerHeight<=500);
      const view=v.copy(camera.position).sub(scene.position).sub(b.pos).length();
      for(const plane of halos) plane.visible=view>b.rad && b.px>.5;
      if(sun){
        u.solarPixels.value=pixels;
        halos[1].visible=halos[1].visible&&!photosphere&&pixels>12;
        loops.visible=halos[1].visible&&pixels>44;
      }
    }
  };
  return b;
}
