// Offline only. See README for survey versions and coordinate conventions.
// Input catalogues are kept outside the distributable site.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {Vector3,MathUtils} from 'three';
import {clusterNames,direction,supergalactic,mpcLy} from '../src/astronomy/cosmic-web.mjs';
import {recordBytes,virgoCentre} from '../src/astronomy/galaxy-field.mjs';

const folder=process.argv[2]||'test-output/web-source';
const input=name=>readFileSync(join(folder,name));
const rows=name=>input(name+'.dat').toString().trim().split(/\r?\n/).slice(1).map(line=>line.trim().split(/\s+/));
const {smoothstep,clamp}=MathUtils;
let state=693848;
const rnd=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
const normal=()=>2*(rnd()+rnd()+rnd()-1.5);
const cf=rows('CF3_group_catalog'),survey=rows('2MRS_group_member_catalog');
assert.equal(cf.length,11500);assert.equal(survey.length,44572);
const moduli=new Map(cf.filter(a=>+a[0]>0).map(a=>[+a[0],a.slice(5).map(Number)]));
const frame=supergalactic.clone().invert();
const dipole=direction(264,48).multiplyScalar(369);
const galaxies=[],groups=new Map(),peaks=[];
let corrected=0;
const mpc=1/mpcLy;
const scale=(x,a,b)=>clamp((x-a)/(b-a),0,1);

// Use the existing local galaxy positions through 50 Mpc. Only the
// luminous subset traces the web. Retain the original Virgo distance.
const local=readFileSync('assets/data/galaxy-field.bin');
for(let i=0;i<local.length;i+=recordBytes){
  const brightness=local[i+15]/10;
  if(brightness<17.4)continue;
  const pos=new Vector3(...[0,4,8].map(k=>local.readFloatLE(i+k)*mpc));
  galaxies.push({pos,light:scale(brightness,16,22),near:true});
  if(brightness>=18.1)peaks.push({pos,mass:.6+scale(brightness,18,22)});
}
const hostCount=galaxies.length;
for(const a of survey){
  const [b,l,,k,id,n,gb,gl,cz]=a.slice(1).map(Number);
  const g=direction(gl,gb);
  // Low-redshift distance estimates. Keep the common group velocity to
  // suppress radial fingers; model only the unresolved internal depth.
  let d=(cz+g.dot(dipole))/75;
  const [mu,error]=moduli.get(id)||[];
  const fromModulus=10**((mu-25)/5);
  const measured=error>0&&error<=.15&&Math.abs(d-fromModulus)<.26*d;
  if(measured)d=fromModulus;
  if(id&&n>1&&!groups.has(id)){
    const pos=g.multiplyScalar(d);
    const mass=Math.pow(n,.63);
    groups.set(id,pos);
    if(d>50&&d<285)peaks.push({pos,mass});
  }
  if(d<=50||d>=310)continue;
  if(measured)corrected++;
  const depth=d+(n>1?normal()*Math.min(1.4,.105*Math.sqrt(n)):0);
  const pos=direction(l,b).multiplyScalar(depth);
  const luminosity=5*Math.log10(d)+25-k;
  galaxies.push({pos,light:scale(luminosity,21,26.4),near:false});
  if(n<=1&&d<280)peaks.push({pos,mass:.52+scale(luminosity,21,26)});
}
const centres=clusterNames.map(([id])=>groups.get(id));
assert.ok(centres.every(p=>p&&p.length()>30&&p.length()<230));
peaks.push({pos:virgoCentre.clone().multiplyScalar(mpc),mass:26},{pos:new Vector3(),mass:3});
for(const [id,pos] of groups)if(pos.length()<=50&&pos.length()>0&&id!==100002){
  if(clusterNames.some(c=>c[0]===id))peaks.push({pos,mass:14});
}

// CF4 grouped density reconstruction. The raw FITS stream advances
// SGZ first, then SGY, then SGX. h = .75; 1000 h^-1 Mpc on a side.
const fits=input('CF4gp_new_64-z008_delta.fits');
assert.equal(fits.length,1054080);
assert.match(fits.subarray(0,480).toString(),/BITPIX\s*=\s*-32/);
const field=Float32Array.from({length:64**3},(_,i)=>fits.readFloatBE(2880+4*i));
function density(p){
  const q=p.clone().applyQuaternion(frame).multiplyScalar(64*.75/1000).addScalar(32);
  const x=Math.floor(q.x),y=Math.floor(q.y),z=Math.floor(q.z);
  const i=4096*x+64*y+z;
  const row=j=>field[j]+(q.z-z)*(field[j+1]-field[j]);
  const slice=j=>row(j)+(q.y-y)*(row(j+64)-row(j));
  return slice(i)+(q.x-x)*(slice(i+4096)-slice(i));
}
// The large-scale structure beyond the rich part of 2MRS is illustrative.
// Draw substructure preferentially in positive CF4 density regions. Do
// not interpret negative reconstructed contrasts as negative mass.
const supplemental=[];
// 2MRS excludes a strip along the Galactic equator. Estimate only the
// unresolved ridges there from the neighbouring latitude strips. Do not
// add invented galaxies to the measured catalogue or label them.
const maskStart=peaks.length;
for(let i=0;i<maskStart;i++){
  const {pos,mass}=peaks[i];
  const d=pos.length(),b=Math.abs(Math.asin(pos.y/d));
  const mask=(Math.abs(Math.atan2(-pos.x,-pos.z))<Math.PI/6?8:5)*Math.PI/180;
  if(d<13||b<mask||b>2.8*mask||rnd()>.65)continue;
  const p=pos.clone();
  p.y=Math.sign(pos.y)*d*mask*rnd();
  p.applyAxisAngle(new Vector3(0,1,0),normal()*.026).setLength(d*(1+normal()*.032));
  supplemental.push({pos:p,mass:Math.min(mass,6)*.82,synthetic:true});
}
const maskCount=supplemental.length;
for(let i=0;i<70000;i++){
  const pos=new Vector3(rnd()-.5,rnd()-.5,rnd()-.5).multiplyScalar(1140);
  const d=pos.length();
  if(d>560||d<78)continue;
  const zone=1-smoothstep(Math.abs(pos.y)/d,.05,.21);
  const completeness=Math.max(zone*.6,smoothstep(d,90,232));
  const contrast=density(pos);
  if(rnd()>completeness*clamp(.24*Math.exp(contrast*3.36),.016,.92))continue;
  supplemental.push({pos,mass:.35+Math.min(7,Math.exp(contrast*1.45)*(.3+1.7*rnd())),synthetic:true});
}
peaks.push(...supplemental);
peaks.sort((a,b)=>b.mass-a.mass);
const nodes=[];
const box=new Map(),stride=40;
const cell=(x,y,z)=>x*65536+y*256+z;
function neighbours(p,limit,fn){
  const lo=p.clone().addScalar(-limit).divideScalar(stride).floor();
  const hi=p.clone().addScalar(limit).divideScalar(stride).floor();
  for(let x=lo.x;x<=hi.x;x++)for(let y=lo.y;y<=hi.y;y++)for(let z=lo.z;z<=hi.z;z++){
    const list=box.get(cell(x,y,z));
    if(list)for(const v of list){
      const d=p.distanceToSquared(v.pos);
      if(d<limit*limit)fn(v,Math.sqrt(d));
    }
  }
}
// Coalesce close peaks without shifting the brightest group. A sparse,
// variable-radius neighbourhood keeps the reconstruction multiscale.
for(const p of peaks){
  const d=p.pos.length();
  const r=3.35+5.1*smoothstep(d,30,180)+6*smoothstep(d,155,330);
  let closest,dist=r;
  neighbours(p.pos,r,(v,x)=>{if(x<dist){closest=v;dist=x}});
  if(closest){
    closest.count+=p.mass;continue;
  }
  const hash=cell(...p.pos.clone().divideScalar(stride).floor().toArray());
  if(!box.has(hash))box.set(hash,[]);
  const node={...p,id:nodes.length,count:p.mass,r};
  nodes.push(node);box.get(hash).push(node);
}
for(const v of nodes){
  const d=v.pos.length();
  const weight=(1+.62*smoothstep(d,78,180))*(1+.83*smoothstep(d,195,290));
  v.value=clamp(.11+Math.log1p(v.count*weight)*.222+.125*clamp(density(v.pos),-1,1),.07,1);
}
// Approximate filaments with neighbouring density ridges. Reject shortcuts
// across empty regions and redundant sides of compact triangles. These
// links are a visual density model, not measured galaxy trajectories.
const edges=[];
for(const v of nodes){
  const near=[];
  const limit=v.r*(2.56+1.0*smoothstep(v.pos.length(),100,335));
  neighbours(v.pos,limit,(q,d)=>{if(q!==v)near.push({q,d})});
  near.sort((a,b)=>a.d-b.d);
  let linked=0;
  for(const {q,d} of near){
    if(linked>=5)break;
    if(near.some(n=>n.d<d*.90&&q.pos.distanceToSquared(n.q.pos)<(d*.90)**2))continue;
    linked++;
    if(q.id<v.id)continue;
    const mid=q.pos.clone().lerp(v.pos,.5);
    const delta=density(mid);
    const taper=1-smoothstep(d/limit,.57,1)*.84;
    const strength=Math.sqrt(v.value*q.value)*taper*clamp(.93+.48*delta,.21,1.35);
    if(strength<.09)continue;
    edges.push({a:v.id,b:q.id,strength,seed:Math.floor(rnd()*65536)});
  }
}
const bytes=16+centres.length*12+8*(galaxies.length+nodes.length)+6*edges.length;
const out=Buffer.alloc(bytes);
out.write('WEB1');
out.writeUInt32LE(galaxies.length,4);out.writeUInt32LE(nodes.length,8);out.writeUInt32LE(edges.length,12);
let w=16;
for(const p of centres)for(const c of p.toArray()){out.writeFloatLE(c,w);w+=4}
function write(p,unit,light,meta){
  for(const c of p.toArray()){out.writeInt16LE(Math.round(unit*c),w);w+=2}
  out[w++]=Math.round(255*clamp(light,0,1));out[w++]=meta;
}
for(const g of galaxies)write(g.pos,100,g.light,g.near?1:0);
for(const v of nodes)write(v.pos,50,v.value,v.synthetic?1:0);
assert.ok(nodes.length<65535);
for(const e of edges){
  out.writeUInt16LE(e.a,w);out.writeUInt16LE(e.b,w+2);
  out[w+4]=Math.round(255*clamp(e.strength,0,1));out[w+5]=e.seed&255;
  w+=6;
}
assert.equal(bytes,w);
writeFileSync('assets/data/cosmic-web.bin',out);
console.log({hostCount,additional:galaxies.length-hostCount,corrected,maskCount,nodes:nodes.length,edges:edges.length,bytes});
for(const [i,p] of centres.entries())console.log(clusterNames[i][1],p.length().toFixed(2),p.clone().applyQuaternion(frame).toArray().map(Math.round));
