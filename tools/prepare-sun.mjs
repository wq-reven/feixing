// Optional offline step. Normal builds use the prepared textures.
// node prepare-sun.mjs path/to/0193.fits path/to/0304.fits
// https://sdo.gsfc.nasa.gov/assets/img/synoptic/AIA0193/CR2284.fits
// https://sdo.gsfc.nasa.gov/assets/img/synoptic/AIA0304/CR2284.fits
// The 171 Å data comes from radiance.mjs. Credit NASA/SDO, AIA science team.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {regions} from '../src/astronomy/solar-regions.mjs';

const w=3600,h=1080;
const dir=fileURLToPath(new URL('../assets/textures/',import.meta.url));
const sat=v=>Math.max(0,Math.min(v,1)),byte=x=>Math.round(255*sat(x));
function pack(data,width,height,file,pix='rgb24'){
  const opts=file.endsWith('webp')?['-c:v','libwebp','-quality','96','-compression_level','6']:['-compression_level','9'];
  execFileSync('ffmpeg',['-loglevel','error','-f','rawvideo','-pix_fmt',pix,
    '-video_size',width+'x'+height,'-i','-','-frames:v','1',...opts,'-y',dir+file],{input:data});
}
function readBand(file,band,min,max){
  const a=readFileSync(file);
  const header=a.toString('ascii',0,2880);
  assert.match(header,/CAR_ROT\s*=\s*2284/);
  assert.match(header,/BITPIX\s*=\s*-64/);
  assert.match(header,/NAXIS1\s*=\s*3600 /);
  assert.match(header,/NAXIS2\s*=\s*1080 /);
  assert.ok(header.includes("'"+band+" ="));
  const scale=1/Math.log(max/min);
  return i=>sat(Math.log(Math.max(min,a.readDoubleBE(2880+8*i))/min)*scale);
}
const a171=readFileSync(new URL('./solar-data/CR2284.u8',import.meta.url)),a193=readBand(process.argv[2],193,17,1800);
const a304=readBand(process.argv[3],304,.7,44);
const field=Buffer.alloc(w*h*3);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,ix=((h-1-y)*w+x)*3;
  // Softly join the beginning and end of the rotation in the last few
  // degrees. Polar data is faded out in the shader where coverage ends.
  const t=sat(Math.min(x,w-1-x)/36);
  const a=.5-.5*t*t*(3-2*t),j=y*w+w-1-x;
  field[ix]=Math.round(a171[i]*(1-a)+a171[j]*a);
  field[ix+1]=byte(a304(i)*(1-a)+a304(j)*a);
  field[ix+2]=byte(a193(i)*(1-a)+a193(j)*a);
}
pack(field,w,h,'aia2284.webp');

// Model asymmetric, fragmented umbrae, fibrous penumbrae and satellite
// pores in the same rotating frame as the observed active regions.
let seed=2143;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const H=1800,spots=Buffer.alloc(w*H);
for(const [u,v,,,size] of regions){
  if(!size)continue;
  const angle=(random()-.5)*1.3,cs=Math.cos(angle),sn=Math.sin(angle);
  const longitude=Math.cos((v-.5)*Math.PI);
  for(let j=0;j<14;j++){
    const r=size*(j===0?18:j===1?11:2+4.6*random());
    const dx=size*(j===0?0:j===1?42:random()*88-25),dy=j===0?0:size*(random()-.5)*27;
    const cx=Math.round(w*u+(dx*cs-dy*sn)/longitude),cy=Math.round(H*(1-v)+dx*sn+dy*cs);
    const n=Math.ceil(1.8*r),phase=random()*6.283;
    for(let yy=-n;yy<=n;yy++)for(let xx=-n;xx<=n;xx++){
      const x=xx*longitude/r,y=yy/r;
      const a=Math.atan2(y,x),d=Math.hypot(x+.19*y,.87*y);
      const fine=Math.sin(a*67+5*d+phase)+.6*Math.cos(a*32-d*2);
      const z=d+.11*Math.sin(a*3+phase)+.059*Math.cos(a*7+phase)+.033*fine;
      const val=.61*sat((.58-z)/.24)+(.38+.06*fine)*sat((1.07-z)/.22);
      const k=(cy+yy)*w+(cx+xx+w)%w;
      spots[k]=Math.max(spots[k],byte(val));
    }
  }
}
pack(spots,w,H,'umbra.png','gray');

// Seamless jittered cellular field for the fine photospheric granulation.
const side=768,count=120,centres=Array.from({length:count*count},()=>[random(),random(),random()]);
const cells=Buffer.alloc(side*side);
for(let y=0;y<side;y++)for(let x=0;x<side;x++){
  const px=x/side*count+.097*Math.sin(234*y/side*Math.PI);
  const py=y/side*count+.08*Math.sin(176*x/side*Math.PI);
  let first=5,second=5,light=0;
  for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){
    const i=Math.floor(px)+a,j=Math.floor(py)+b;
    const [dx,dy,v]=centres[(j+count)%count*count+(i+count)%count];
    const d=(px-i-dx)**2+(py-j-dy)**2;
    if(d<first){second=first;first=d;light=v}
    else if(d<second)second=d;
  }
  const edge=Math.sqrt(second)-Math.sqrt(first);
  cells[y*side+x]=byte(.34+.27*light-.32*Math.exp(-edge*11)+.32*Math.min(edge,.78)+.15*(random()-.5));
}
pack(cells,side,side,'convection.webp','gray');
