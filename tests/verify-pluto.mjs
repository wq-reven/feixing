import assert from 'node:assert/strict';
import sharp from 'sharp';
import {Quaternion,Vector3} from 'three';
import {completePluto} from '../src/planets/pluto.mjs';
import {plutoFrame,plutoTurns,plutoDay} from '../src/astronomy/frames.mjs';
import {DAY,J2000,RAD,TAU,pointAt,elementsAt} from '../src/astronomy/orbits.mjs';

// Reproduce the illumination at encounter and at the reported screenshot.
// The New Horizons mosaic has its positive pole at v=1 and 180° E at u=.5.
const frame=new Quaternion();
plutoFrame(frame);
for(const [date,latitude,longitude] of [
  ['2015-07-14T11:49:00Z',51.6,127.8],
  ['2026-12-30T02:38:42Z',60.1,283.8]
]){
  const days=(Date.parse(date)-J2000)/DAY;
  const sun=new Vector3(...pointAt(elementsAt(8,days),1)).negate().normalize().applyQuaternion(frame.clone().invert());
  const u=Math.atan2(sun.z,-sun.x)/TAU-plutoTurns(days);
  assert.ok(Math.abs(Math.asin(sun.y)/RAD-latitude)<.25);
  assert.ok(Math.abs((u+2)%1*360-longitude)<.25);
  assert.ok(Math.abs(Math.sin(Math.PI*(plutoTurns(days+plutoDay)-plutoTurns(days))))<1e-6);
}

for(const width of [512,1536,4096]){
  const file=width===512?'assets/preview/base/pluto.webp':'assets/textures/pluto.jpg';
  const bytes=await sharp(file).resize(width).ensureAlpha().flip().raw().toBuffer();
  const data=new Uint8ClampedArray(bytes),height=width/2;
  completePluto(data,width,height);
  // Preserve the observed northern hemisphere and all of the equator.
  const fixed=4*width*Math.ceil(height*.4);
  assert.ok(bytes.subarray(fixed).equals(new Uint8Array(data.buffer,fixed)));
  let missing=0,min=255,max=0;
  for(let i=0;i<width*height*.325;i++){
    const red=data[4*i];
    if(bytes[4*i]<10&&bytes[4*i+1]<10&&bytes[4*i+2]<10&&red<20)missing++;
    if(i<width*height*.15){min=Math.min(red,min);max=Math.max(red,max)}
    if(i<width)assert.equal(red,data[0],'polar longitudes diverge');
  }
  // Permit isolated dark shadows in the measured wedge, never a missing
  // cap. Also reject a featureless solid-colour replacement.
  assert.ok(missing<width*.08,'unfilled PIA11707 pixels '+missing);
  assert.ok(max-min>30,'no variation in polar ice');
  console.log('Pluto',width,'px, polar range',min,max);
}
