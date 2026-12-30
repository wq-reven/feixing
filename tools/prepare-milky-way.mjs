// npm dependencies only. The source files are not needed to run or build the viewer.
// See README.md for source URLs, credits and licences.
import sharp from 'sharp';
import {readFile,writeFile,stat} from 'node:fs/promises';
import {Vector3} from 'three';
import {equatorialToScene} from '../src/astronomy/ephemeris.mjs';
import {galacticFrame} from '../src/astronomy/frames.mjs';

const input='test-output/milkyway-model/',out='assets/data/';
const stars=(await readFile(input+'hygdata_v41.csv','utf8')).split(/\r?\n/).slice(1)
  .map(l=>l.split(',')).filter(r=>r.length===37&&+r[9]>0&&+r[9]<85).sort((a,b)=>a[9]-b[9]);
// HYG v4.1 (CC BY-SA 4.0). Quantize the J2000 positions in galactic axes
// to 1/375 parsec, with two photometry bytes and the nearest stars first.
if(stars.length!==19463||stars[0][6]!=='Proxima Centauri')throw Error('Unexpected HYG table');
const catalog=Buffer.alloc(stars.length*8),toLocal=galacticFrame.clone().invert();
const byte=x=>Math.min(255,Math.max(0,Math.round(x)));
for(const [i,row] of stars.entries()){
  const p=equatorialToScene(new Vector3(...row.slice(17,20).map(Number))).applyQuaternion(toLocal);
  p.toArray().forEach((x,j)=>catalog.writeInt16LE(Math.round(x*375),8*i+j*2));
  catalog[8*i+6]=byte((+row[14]+5)*10);
  catalog[8*i+7]=byte((Number(row[16]||.6)+.4)*100);
  if(i<180&&['Proxima Centauri',"Barnard's Star",'Sirius','Procyon','Wolf 359','Lalande 21185','Ran','Altair','Vega','Ross 154','Tau Ceti'].includes(row[6]))
    console.log(i,row[6],(p.length()*3.26156).toFixed(2));
}
await writeFile(out+'neighbours.bin',catalog);
// ESA/Gaia/DPAC, Stefan Payne-Wardenaar (CC BY-SA 3.0 IGO).
// The unlabelled face-on reconstruction is an emissivity input, not the sky.
const disk=sharp(input+'full.jpg');
const meta=await disk.metadata();
if(meta.width!==5000||meta.height!==5000)throw Error('Expected 5000 px unlabelled map');
await disk.resize(2048).webp({quality:94,effort:6,smartSubsample:true}).toFile(out+'galactic-disc.webp');
console.log('bytes',catalog.length,(await stat(out+'galactic-disc.webp')).size);
