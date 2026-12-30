// Offline build. Input URLs and credits are in the project README.
// No parsing of FITS or CSV, or catalogue service requests, in the viewer.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {Vector3,MathUtils} from 'three';
import {equatorialToScene} from '../src/astronomy/ephemeris.mjs';
import {galacticFrame} from '../src/astronomy/frames.mjs';
import {landmarks,recordBytes,localDwarf,sharedDepth} from '../src/astronomy/galaxy-field.mjs';

// Decode only the fixed-width numeric and name columns used by this sample.
function read50MGC(data){
  const meta={},columns={};
  let i=2880;
  for(;i<data.length;i+=80){
    const line=data.toString('ascii',i,i+80);
    if(line.startsWith('END '))break;
    if(line[8]==='=')meta[line.slice(0,8).trim()]=line.slice(10).split('/')[0].trim().replaceAll("'","").trim();
  }
  const start=Math.ceil((i+80)/2880)*2880;
  let bytes=0;
  for(let n=1;n<=Number(meta.TFIELDS);n++){
    const [,count,format]=meta['TFORM'+n].match(/^(\d*)([ADBEIJK])$/);
    const width=({A:1,B:1,I:2,J:4,K:8,E:4,D:8}[format])*(+count||1);
    columns[meta['TTYPE'+n]]={offset:bytes,width,format};
    bytes+=width;
  }
  assert.equal(bytes,+meta.NAXIS1);
  assert.equal(+meta.NAXIS2,15424);
  return Array.from({length:+meta.NAXIS2},(_,row)=>{
    const result={};
    for(const key of ['objname','ra','dec','d25','bestdist','bestdist_method','t_type','best_type','BMag','logmass','gi_color']){
      const {offset,width,format}=columns[key],at=start+row*bytes+offset;
      result[key]=format==='A'?data.toString('ascii',at,at+width).replaceAll('\0','').trim():
        format==='D'?data.readDoubleBE(at):data.readFloatBE(at);
    }
    return result;
  });
}

const source=process.argv[2]||'test-output/virgo-source';
const {clamp}=MathUtils,rad=Math.PI/180;
const toGalactic=galacticFrame.clone().invert();
function position(ra,dec,mpc){
  const a=ra*rad,d=dec*rad;
  const dir=new Vector3(Math.cos(a)*Math.cos(d),Math.sin(a)*Math.cos(d),Math.sin(d));
  return equatorialToScene(dir).applyQuaternion(toGalactic).multiplyScalar(mpc*3261560);
}
const raw=readFileSync(join(source,'dwarf_all.csv'),'utf8').trim().split(/\r?\n/);
const keys=raw.shift().split(',');
const rows=[];
for(const line of raw){
  const cells=line.split(',');
  assert.equal(cells.length,keys.length);
  const d=Object.fromEntries(keys.map((k,i)=>[k,cells[i]]));
  if(d.confirmed_galaxy!=='1'||!(d.distance>0&&d.distance<=1200)||['lmc','smc'].includes(d.key))continue;
  const pos=position(d.ra,d.dec,d.distance/1000);
  // Use three projected half-light radii for the diffuse dwarf envelopes.
  const radius=clamp(+d.rhalf_physical*3*3.26156,90,28000);
  const type=(+d.mass_HI>0||['ngc_6822','ic_1613','wlm','ic_0010'].includes(d.key))?4:5;
  rows.push({name:d.key,pos,radius,flags:localDwarf|type,mag:+d.M_V});
}
const nLocal=rows.length;
for(const g of read50MGC(readFileSync(join(source,'50mgc.fits')))){
  // The inner 1.2 Mpc is entirely supplied by LVDB and the four main models.
  if(!(g.bestdist>1.2&&g.bestdist<=50&&Number.isFinite(g.ra)&&Number.isFinite(g.dec)))continue;
  const pos=position(g.ra,g.dec,g.bestdist);
  const mag=Number.isFinite(g.BMag)?g.BMag:Number.isFinite(g.logmass)?4.8-2.5*g.logmass:-15;
  const radius=clamp(g.d25>0?pos.length()*Math.tan(rad*g.d25/120):16000*10**(-.16*(mag+18)),900,175000);
  const t=g.t_type;
  let type=!Number.isFinite(t)?(g.best_type==='early'?0:g.best_type==='late'?2:4):
    t<-3?0:t<.5?1:t<4.5?2:t<8?3:4;
  if(g.objname==='NGC3034')type=4;
  rows.push({name:g.objname,pos,radius,flags:type|(g.bestdist_method==='EVCC'?sharedDepth:0),mag});
}
const order=new Map(landmarks.map(([id],index)=>[id,index]));
rows.sort((a,b)=>(order.get(a.name)??Infinity)-(order.get(b.name)??Infinity));
for(const [i,[id]] of landmarks.entries())assert.equal(rows[i].name,id);
const out=Buffer.alloc(rows.length*recordBytes);
for(const [i,{pos,radius,flags,mag}] of rows.entries()){
  const offset=i*recordBytes;
  assert.ok(Number.isFinite(pos.length()+radius+mag));
  for(let j=0;j<3;j++)out.writeFloatLE(pos.getComponent(j),offset+j*4);
  out.writeUInt16LE(Math.round(radius/4),offset+12);
  out[offset+14]=flags;
  out[offset+15]=clamp(Math.round(-mag*10),0,255);
}
writeFileSync('assets/data/galaxy-field.bin',out);
console.log({nLocal,field:rows.length-nLocal,atCommonDistance:rows.filter(x=>x.flags&sharedDepth).length,bytes:out.length});
