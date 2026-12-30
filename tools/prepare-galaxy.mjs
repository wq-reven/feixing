import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import sharp from 'sharp';

// NASA SVS 4851, Ernie Wright. Milky Way 2020, Galactic coordinates,
// excluding Hipparcos/Tycho foreground stars. The central 90° by 50.625°
// patch is decoded at the native 16384 x 8192 map scale, without resampling.
// https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004800/a004851/milkyway_2020_16k_gal.exr
const source=process.argv[2]||'test-output/milkyway_2020_16k_gal.exr';
const path='test-output/center.gbr';
if(!process.argv.includes('--cached'))execFileSync('ffmpeg.exe',[
  '-hide_banner','-v','error','-y','-threads','6','-i',source,'-vf','crop=4096:2304:6144:2944',
  '-frames:v','1','-pix_fmt','gbrpf32le','-f','rawvideo',path
]);
const file=readFileSync(path);
const field=new Float32Array(file.buffer,file.byteOffset,file.byteLength/4);
const w=4096,h=2304,n=w*h;
assert.equal(field.length,n*3);
// Preserve the measured brightness variations in a single-channel GPU layer.
// A soft shoulder compresses the brightest samples without clipping the core.
const luminance=Buffer.alloc(n),norm=255/Math.asinh(32);
for(let i=0;i<n;i++){
  const L=.2126*field[2*n+i]+.7152*field[i]+.0722*field[n+i];
  luminance[i]=Math.max(0,Math.min(255,Math.round(norm*Math.asinh(64*L))));
}
await sharp(luminance,{raw:{width:w,height:h,channels:1}})
  .webp({quality:96,effort:5}).toFile('assets/data/galactic-center.webp');
