import {AdditiveBlending,BufferGeometry,BufferAttribute,MathUtils,Matrix3,Matrix4,Mesh,PlaneGeometry,
  Points,Quaternion,Euler,ShaderMaterial,Vector2,Vector3} from 'three';
import {AU,AU_KM} from '../astronomy/orbits.mjs';
import {galacticFrame} from '../astronomy/frames.mjs';
import {LY,R0} from './cosmic-zoom.mjs';
import {lensVS,lensFS} from '../shaders/black-hole.mjs';
import {nuclearVS,nuclearFS} from '../shaders/nuclear-stars.mjs';

const {smoothstep}=MathUtils;
const unit=LY*AU;
export const nucleus=new Vector3(0,0,-R0*unit).applyQuaternion(galacticFrame);
// Approximate Sgr A* mass in solar units and the nominal solar GM (km³/s²).
export const schwarzschild=2*132712440018*4e6/(299792.458**2*AU_KM)*AU;
export const coreSpan=12.9*schwarzschild/AU;
// Artistic disk inclination. Its plane is fixed in space for every camera.
const basis=galacticFrame.clone().multiply(new Quaternion().setFromEuler(new Euler(-.665,1.706,-.22,'YXZ')))
  .multiply(new Quaternion().setFromEuler(new Euler(.055,0,.076,'YXZ')));
const inverse=basis.clone().invert();
export const coreView=basis.clone().multiply(new Quaternion().setFromEuler(new Euler(-.052,0,-.076,'YXZ')));
const slot=value=>({value});

function cluster(dpr,{positions,colours,step,soft,inner}){
  const count=positions.length/3;
  const geo=new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(positions,3));
  geo.setAttribute('starlight',new BufferAttribute(colours,4));
  const u={eyeDistance:slot(1),unitLy:slot(unit),rsLy:slot(schwarzschild/unit),reference:slot(1),dpr,opacity:slot(0),
    lastClip:slot(new Matrix4()),screen:slot(new Vector2()),exposure:slot(0),quality:slot(1)};
  const mesh=new Points(geo,new ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,blending:AdditiveBlending,
    uniforms:u,vertexShader:nuclearVS,fragmentShader:nuclearFS
  }));
  mesh.quaternion.copy(galacticFrame);
  mesh.scale.setScalar(unit);mesh.frustumCulled=false;
  mesh.renderOrder=-7;mesh.visible=false;
  let previous=0;
  const clip=new Matrix4();
  function update(camera,distance,w,h,dt,profile,visibility){
    const scale=Math.hypot(distance,1.12);
    const far=MathUtils.smoothstep(Math.log(distance),Math.log(3200),Math.log(51000));
    mesh.visible=far<.999&&visibility>.001;
    if(!mesh.visible){previous=0;return}
    u.eyeDistance.value=distance;
    u.reference.value=scale;
    u.quality.value=profile==='low'?.33:profile==='medium'?.60:1;
    u.opacity.value=visibility*(1-far)*(.95+.05*MathUtils.smoothstep(distance,.12,1.5))*
      MathUtils.clamp(Math.min(w,h)/680,.52,1.12);
    // Sorted by radius. Draw only the overlapping shells that contribute
    // at this distance, with a margin for the flattened nuclear disc.
    const index=r=>MathUtils.clamp(Math.log((r+soft)/(inner+soft))/step,0,count);
    const first=Math.floor(index(scale*.004));
    geo.setDrawRange(first,Math.ceil(index(scale*70))-first);
    const moving=previous&&Math.abs(Math.log(scale/previous))<.38&&dt>0&&dt<.12&&
      w===u.screen.value.x&&h===u.screen.value.y;
    u.exposure.value=moving?Math.min(1,.011/dt):0;
    u.screen.value.set(w,h);
    u.lastClip.value.copy(clip);
    mesh.updateMatrix();
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrix);
    previous=scale;
  }
  return {mesh,update};
}

export function galacticCore(scene,textures,clouds,dpr,compile){
  const toSky=new Quaternion().setFromEuler(new Euler(0,-.32,.44,'ZYX'))
    .multiply(galacticFrame.clone().invert()).multiply(basis);
  const uniforms={extent:slot(new Vector2()),shift:slot(new Vector2()),observer:slot(new Vector3()),
    toDisk:slot(new Matrix3()),toSky:slot(new Matrix3().setFromMatrix4(matrix(toSky))),
    alpha:slot(0),footprint:slot(.001),seconds:slot(0),sky:textures.skyFaces,clouds};
  const lens=new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({uniforms,vertexShader:lensVS,fragmentShader:lensFS,
    depthWrite:false,depthTest:false,transparent:true}));
  lens.frustumCulled=lens.visible=false;lens.renderOrder=20;
  const axis=new Quaternion(),transform=matrix(basis);
  scene.add(lens);
  let stars;
  function installStars(data){
    stars=cluster(dpr,data);
    scene.add(stars.mesh);
    compile(stars.mesh);
  }
  function update(pose,state,offset,w,h,dt){
    const {camera,f}=pose;
    const eye=uniforms.observer.value.subVectors(camera.position,offset).sub(nucleus);
    const distance=eye.length()/unit;
    const rs=eye.length()/schwarzschild;
    pose.coreDistance=distance;
    pose.coreRadii=rs;
    const alpha=1-smoothstep(rs,540,3400);
    const visibility=smoothstep(pose.environmentSpan/LY,450,2200)*smoothstep(rs,36,70);
    if(stars){
      stars.mesh.position.copy(nucleus).add(offset);
      stars.update(camera,distance,w,h,dt,state.profile.id,visibility);
    }
    lens.visible=alpha>0&&!!clouds.value;
    if(lens.visible){
      eye.applyQuaternion(inverse).divideScalar(schwarzschild);
      if(eye.length()<1.08)eye.setLength(1.08);
      uniforms.toDisk.value.setFromMatrix4(transform.makeRotationFromQuaternion(axis.copy(inverse).multiply(camera.quaternion)));
      uniforms.extent.value.set(w/(2*f),h/(2*f));
      uniforms.shift.value.set((.5-pose.x)*w/f,(pose.y-.5)*h/f);
      uniforms.alpha.value=alpha;
      uniforms.footprint.value=1/(f*dpr.value);
      uniforms.seconds.value=state.seconds;
    }
    // Adjust exposure before the bright bulge fills the field.
    return smoothstep(Math.log(distance),Math.log(700),Math.log(31500));
  }
  return {update,installStars,hide(){if(stars)stars.mesh.visible=false;lens.visible=false}};
}

function matrix(q){return new Matrix4().makeRotationFromQuaternion(q)}
