// Convert calibrated AIA observations to a logarithmic, one-channel GPU field.
// Optional preparation step. The resulting data file is included for offline builds.
// Input: https://sdo.gsfc.nasa.gov/assets/img/synoptic/AIA0171/CR2284.fits
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const data=await readFile(process.argv[2]);
const header=data.toString('ascii',0,2880);
assert.match(header,/NAXIS1\s*=\s*3600 /);
assert.match(header,/NAXIS2\s*=\s*1080 /);
assert.match(header,/BITPIX\s*=\s*-64 /);
assert.match(header,/CAR_ROT\s*=\s*2284/);
const field=Buffer.alloc(3600*1080);
for(let i=0;i<field.length;i++){
  const c=data.readDoubleBE(2880+8*i);
  const counts=Number.isFinite(c)?c:91;
  const t=Math.log(Math.max(13,counts)/13)/Math.log(1800/13);
  field[i]=Math.round(Math.min(1,t)*255);
}
await writeFile(new URL('./solar-data/CR2284.u8',import.meta.url),field);
