import {journeyVS,journeyFS,dustVS,dustFS} from '../shaders/paths.mjs';
import * as T from 'three';
import {galacticVelocity} from './frames.mjs';
import {AU,AU_KM,DAY,displayAxes,elementsAt,pointAt} from './orbits.mjs';

// Approximate circular galactic velocity (l = 90°, b = 0°), expressed
// in J2000 ecliptic axes. +Y is ecliptic north, -Z is longitude 90°.
export const axis=galacticVelocity.clone().normalize();
const speed=230*DAY/1000/AU_KM*AU;
const velocity=axis.clone().multiplyScalar(speed);
// JPL DE440 GM, km³/s². The Earth-Moon pair follows the barycenter orbit.
const gm=[22031.868551,324858.592,403503.235625,42828.375816,126712764.1,37940584.8418,5794556.4,6836527.10058];
const total=gm.reduce((a,b)=>a+b,132712440041.27942);
const count=736;
const N=count+1;
const colors=['#ffb062','#e4d5bc','#ffc080','#6bcaff','#ff8262','#f5c595','#f7dfa1','#72dcd9','#729bff'];

function epoch(t,start){
  const origin=velocity.clone().multiplyScalar(t-start);
  const points=[new T.Vector3()],actual=[points[0]];
  for(let i=0;i<8;i++) {
    const o=elementsAt(i,t), r=pointAt(o,o.a*AU);
    const p=new T.Vector3(...r);
    origin.addScaledVector(p,-gm[i]/total);
    actual.push(p.clone());
    // Apply the artistic radial scale only after calculating the physical barycenter.
    p.multiplyScalar(displayAxes[i]/(o.a*AU));
    points.push(p);
  }
  return {origin,points,actual};
}

function path(i,parent,res){
  const geo=new T.BufferGeometry();
  const attr=()=>new T.BufferAttribute(new Float32Array(N*2*3),3).setUsage(T.DynamicDrawUsage);
  const position=attr(),slope=attr(),ends=[],tris=[];
  for(let n=0;n<N;n++){
    ends.push(n,-1,n,1);
    const j=2*n;
    if(n<count)tris.push(j,j+2,j+1,j+1,j+2,j+3);
  }
  geo.setAttribute('position',position);
  geo.setAttribute('slope',slope);
  geo.setAttribute('pathInfo',new T.Float32BufferAttribute(ends,2));
  geo.setIndex(tris);
  const u={color:{value:new T.Color(colors[i]).convertLinearToSRGB()},screenSize:res,
    weight:{value:i===0?1.25:.95},progress:{value:0},opacity:{value:1},hot:{value:0}};
  const mat=new T.ShaderMaterial({uniforms:u,vertexShader:journeyVS,fragmentShader:journeyFS,transparent:true,
    depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide});
  mat.forceSinglePass=true;
  const mesh=new T.Mesh(geo,mat);
  mesh.frustumCulled=false;
  mesh.renderOrder=-3;parent.add(mesh);
  return {u,position,slope};
}

// Stars at infinity are stationary. A sparse layer of nearby motes gives
// a parallax cue in the travelling camera; their density is illustrative.
function motes(parent,dpr){
  let seed=453271;
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const pos=[],info=[];
  for(let i=0;i<2200;i++){
    pos.push(rand()*560-280,rand()*560-280,rand()*560-280);
    info.push(rand(),rand()**3);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('info',new T.Float32BufferAttribute(info,2));
  const u={displacement:{value:new T.Vector3()},opacity:{value:0},dpr};
  const m=new T.ShaderMaterial({uniforms:u,transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:dustVS,
    fragmentShader:dustFS});
  const dust=new T.Points(g,m);dust.frustumCulled=false;
  parent.add(dust);
  return u;
}

export function buildJourney(parent,res,dpr,start){
  const tracks=new T.Group();parent.add(tracks);
  const paths=colors.map((_,i)=>path(i,tracks,res));
  const dust=motes(parent,dpr);
  const cache=new Array(N),samples=new Array(N);
  const delta=new T.Vector3(),anchor=new T.Vector3();
  let recent=-Infinity,dayOfTail=null,realSpacing=false;
  function update(days,galactic,show,hover,visibility,accurate=false) {
    tracks.visible=galactic&&show&&visibility>.001;
    dust.opacity.value=galactic?visibility:0;
    if(!galactic){parent.position.set(0,0,0);return}
    // Object transforms actually travel. The camera follows this moving origin.
    const now=epoch(days,start);
    parent.position.copy(now.origin);
    dust.displacement.value.copy(now.origin);
    if(!tracks.visible)return;
    for(const [id,p] of paths.entries()){
      p.u.hot.value=hover===id?1:0;
      const energy=id===0?.93:id===1?.68:id>4?.63:.8;
      p.u.opacity.value=energy*visibility*(hover===-1||hover===id?1:.52);
    }
    if(realSpacing!==accurate){
      realSpacing=accurate;
      recent=-Infinity;dayOfTail=null;
    }
    if(days===recent)return;
    recent=days;
    const whole=Math.floor(days);
    samples[0]=now;
    // History samples lie on integer days. Keep the tail in a shared local
    // frame until the next day instead of rewriting 736 points per body per
    // frame. Only the head and its two neighbouring tangents can move.
    const newDay=dayOfTail!==whole;
    if(newDay){
      dayOfTail=whole;
      anchor.copy(now.origin);
      for(let k=1;k<N;k++){
        const t=whole-k,slot=(t%N+N)%N;
        if(cache[slot]?.t!==t)cache[slot]={t,...epoch(t,start)};
        samples[k]=cache[slot];
      }
    }
    tracks.position.subVectors(anchor,now.origin);
    for(const [id,p] of paths.entries()){
      const a=p.position.array,u=p.slope.array;
      for(let k=0;k<(newDay?N:1);k++){
        const old=samples[k];
        // Subtract in double precision before passing small local positions to WebGL.
        delta.subVectors(old.origin,anchor).add((accurate?old.actual:old.points)[id]);
        const j=6*k;
        a[j]=a[j+3]=delta.x;
        a[j+1]=a[j+4]=delta.y;
        a[j+2]=a[j+5]=delta.z;
      }
      for(let k=0;k<(newDay?N:2);k++){
        const left=6*Math.max(0,k-1),right=6*Math.min(count,k+1);
        for(let j=0;j<3;j++)u[6*k+j]=u[6*k+3+j]=a[left+j]-a[right+j];
      }
      p.position.clearUpdateRanges();
      p.slope.clearUpdateRanges();
      if(!newDay){
        p.position.addUpdateRange(0,6);
        p.slope.addUpdateRange(0,12);
      }
      p.position.needsUpdate=p.slope.needsUpdate=true;
      p.u.progress.value=days-whole;
    }
  }
  return {update,speed};
}
