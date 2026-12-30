import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

// Repack the official DE440s kernel for the offline viewer. NAIF DAF/SPK
// type 2 records use a common width for every coordinate on a segment.
// https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/spk.html
const kernel=readFileSync(process.argv[2]||'test-output/de440s.bsp');
assert.equal(createHash('md5').update(kernel).digest('hex'),'3917ee56769db332790c751e2168843d');
const read=(word)=>kernel.readDoubleLE((word-1)*8);
const header=(kernel.readInt32LE(76)-1)*1024;
assert.equal(kernel.readDoubleLE(header),0);
const parts=[],segments=[];
let bytes=0;
for(let i=0;i<kernel.readDoubleLE(header+16);i++){
  const entry=header+24+i*40+16;
  const [id,center,frame,type,first,last]=Array.from({length:6},(_,k)=>kernel.readInt32LE(entry+4*k));
  if(id===199||id===299)continue; // zero offsets for Mercury and Venus
  assert.equal(type,2);assert.equal(frame,1);
  const [begin,step,size,count]=[last-3,last-2,last-1,last].map(read);
  const n=(size-2)/3;
  const coeff=(r,j)=>read(first+r*size+2+j);
  // Quantize coefficients to centimetres in the Earth-Moon system and
  // metres elsewhere. Higher-order terms need progressively fewer bytes.
  const unit=center===3?.00001:.001;
  const widths=Array(n).fill(0);
  for(let r=0;r<count;r++){
    assert.equal(read(first+r*size),begin+(r+.5)*step);
    for(let j=0;j<3*n;j++){
      const value=Math.abs(Math.round(coeff(r,j)/unit));
      if(value)widths[j%n]=Math.max(widths[j%n],Math.ceil((1+Math.log2(value+1))/8));
    }
  }
  const stride=widths.reduce((a,b)=>a+b,0);
  const data=Buffer.alloc(count*3*stride);
  let pos=0;
  for(let r=0;r<count;r++)for(let j=0;j<3*n;j++){
    const width=widths[j%n];
    if(width)pos=data.writeIntLE(Math.round(coeff(r,j)/unit),pos,width);
  }
  segments.push({id,center,begin,step,count,widths,stride,unit,offset:bytes});
  parts.push(data);bytes+=data.length;
}
const meta=Buffer.from(JSON.stringify({source:'JPL DE440s',segments}));
const size=Buffer.alloc(4);size.writeUInt32LE(meta.length);
writeFileSync('assets/data/de440s.bin',Buffer.concat([size,meta,...parts]));
console.log('Stored',bytes,'bytes in',segments.length,'segments');
