// NASA LAMBDA, WMAP 9-year ILC v5. Run once, not during a normal build.
// https://lambda.gsfc.nasa.gov/data/map/dr5/dfp/ilc/wmap_ilc_9yr_v5.fits
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';

const fits=await readFile(new URL('../test-output/horizon-source/wmap_ilc_9yr_v5.fits',import.meta.url));
const card=i=>fits.toString('ascii',i*80,i*80+80).trim();
assert.equal(card(0).slice(0,6),'SIMPLE');
assert.equal(card(32),'END');
assert.equal(card(69),'END');
const header=Object.fromEntries(Array.from({length:33},(_,i)=>card(36+i))
  .filter(c=>c[8]==='=').map(c=>[c.slice(0,8).trim(),c.slice(10).split('/')[0].replaceAll("'","").trim()]));
const n=512,count=12*n*n;
assert.equal(fits.length,Math.ceil((5760+count*8)/2880)*2880);
for(const [key,value] of Object.entries({XTENSION:'BINTABLE',NSIDE:n,ORDERING:'NESTED',NAXIS1:8,NAXIS2:count,
  TTYPE1:'TEMPERATURE',TFORM1:'E',TUNIT1:'mK, thermodynamic',TTYPE2:'N_OBS'}))assert.equal(header[key],String(value));
const sky=new Float32Array(count);
let sum=0,squares=0;
for(let i=0;i<count;i++){
  const t=1000*fits.readFloatBE(5760+i*8);
  assert.ok(Number.isFinite(t)&&Math.abs(t)<2000&&fits.readFloatBE(5764+i*8)===1,'Invalid sky pixel '+i);
  sky[i]=t;sum+=t;squares+=t*t;
}
// HEALPix NESTED. In each of the 12 faces, interleave the bits of x,y.
const bits=new Uint32Array(n);
for(let i=1;i<n;i++)bits[i]=(bits[i>>1]<<2)|(i&1);
function ang2pix(tt,z){
  const a=Math.abs(z);
  let face,x,y;
  if(a<=2/3){
    const east=Math.floor(n*(.5+tt-.75*z)),west=Math.floor(n*(.5+tt+.75*z));
    const p=Math.floor(east/n),q=Math.floor(west/n);
    face=p===q?p|4:p<q?p:q+8;
    x=west%n;y=n-1-east%n;
  }else{
    const polar=Math.floor(tt),u=tt-polar,k=n*Math.sqrt(3*(1-a));
    const i=Math.min(n-1,Math.floor(u*k)),j=Math.min(n-1,Math.floor((1-u)*k));
    face=z>0?polar:polar+8;
    x=z>0?n-1-j:i;y=z>0?n-1-i:j;
  }
  return face*n*n+bits[x]+2*bits[y];
}
// Galactic longitude increases left to right, north at row 0. Average
// nine subpixels before encoding the temperature residual in 2 µK steps.
const width=1536,height=width/2,raw=Buffer.alloc(width*height);
let clipped=0;
for(let y=0;y<height;y++){
  const ring=new Float64Array(width);
  for(let j=0;j<3;j++){
    const z=Math.cos(Math.PI*(y+(j+.5)/3)/height);
    for(let x=0;x<width;x++)for(let i=0;i<3;i++)ring[x]+=sky[ang2pix(4*(x+(i+.5)/3)/width,z)];
  }
  for(let x=0;x<width;x++){
    const b=Math.round(128+ring[x]/18);
    if(b<0||b>255)clipped++;
    raw[y*width+x]=Math.min(255,Math.max(0,b));
  }
}
const webp=await sharp(raw,{raw:{width,height,channels:1}}).webp({lossless:true,effort:6}).toBuffer();
assert.deepEqual(await sharp(webp).extractChannel(0).raw().toBuffer(),raw);
await writeFile(new URL('../assets/data/wmap-9yr.webp',import.meta.url),webp);
console.log({count,mean:sum/count,rms:Math.sqrt(squares/count),clipped,bytes:webp.length});
