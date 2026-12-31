// Stellar populations in disc coordinates, from ESA/Hubble publication
// mosaics. See README.md for sources, credits and registration limits.
// These are display intensities, not calibrated surface photometry.
import sharp from 'sharp';
import {join} from 'node:path';

const root=process.argv[2]||'test-output/deep-field/sources';
// Optical centre (fractions), visual scale (image widths per model
// radius), PA, inclination and angle east of up to north in the mosaic.
const maps=[
  ['heic2501a',.413,.660,.74,37.5,77.5,125], // M31
  ['heic0602a',.4896,.509,.476,39,18,3.5],  // M101
  ['heic0506a',.3894,.4855,.356,173,22,91.9], // M51
  ['heic0710a',.519,.484,.476,330,59,-114] // M81
];
const side=1024,width=2*side,out=Buffer.alloc(width*width*3);
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>clamp(x)**2*(3-2*clamp(x));
const deg=Math.PI/180;

for(const [tile,[name,cx,cy,scale,pa,tilt,north]] of maps.entries()){
  const {data,info:{width:w,height:h}}=await sharp(join(root,name+'.jpg'))
    .resize(2048).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const local=tile===0;
  // M31 covers only part of the field. Measure the local contrast of
  // its dust lanes relative to the bulge, not the bulge a second time.
  // A distance field keeps the jagged PHAT footprint out of the disc.
  const mean=local?await sharp(data,{raw:{width:w,height:h,channels:3}})
    .blur(12).raw().toBuffer():null;
  const edge=new Uint8Array(w*h);
  for(let i=0;i<edge.length;i++){
    const x=i%w,y=Math.floor(i/w);
    const empty=local&&data[i*3]+data[i*3+1]+data[i*3+2]<12;
    edge[i]=empty?0:Math.min(128,x,y,w-1-x,h-1-y);
  }
  for(let i=w+1;i<edge.length;i++)edge[i]=Math.min(edge[i],1+edge[i-w],1+edge[i-1]);
  for(let i=edge.length-w-2;i>=0;i--)edge[i]=Math.min(edge[i],1+edge[i+w],1+edge[i+1]);
  const s=Math.sin((north-pa)*deg)*scale*w,c=Math.cos((north-pa)*deg)*scale*w;
  const minor=Math.cos(tilt*deg);
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const x=((i+.5)/side-.5)*2.24,y=((j+.5)/side-.5)*2.24;
    const u=cx*w+s*x+c*y*minor,v=cy*h-c*x+s*y*minor;
    const a=Math.floor(u),b=Math.floor(v),k=a+w*b;
    const index=3*(i+(tile%2)*side+width*(j+(tile>>1)*side));
    if(local)out.fill(128,index,index+3);
    if(a<1||b<1||a>=w-1||b>=h-1)continue;
    const r=Math.hypot(x,y);
    let mask=smooth((1.088-r)/.22)*smooth((edge[k]-(local?20:0))/(local?40:90));
    // Exclude M32 and NGC 5195. A companion has its own space position.
    if(local)mask*=smooth((Math.hypot(u-.27*w,v-.246*h)/w-.021)/.024);
    if(tile===2)mask*=smooth((Math.hypot(u-.835*w,v-.331*h)/w-.147)/.083);
    const fx=u-a,fy=v-b;
    for(let ch=0;ch<3;ch++){
      const t=3*k+ch;
      const signal=((1-fx)*data[t]+fx*data[t+3])*(1-fy)+
        ((1-fx)*data[t+w*3]+fx*data[t+w*3+3])*fy;
      const light=local?.5+mask*(signal-mean[t])/(mean[t]+34)*1.52:
        mask*Math.max(0,signal-10)/245;
      out[index+ch]=Math.round(clamp(light)*255);
    }
  }
}
const result=await sharp(out,{raw:{width,height:width,channels:3}})
  .webp({quality:91,smartSubsample:true,effort:5}).toFile('assets/data/galaxy-light.webp');
console.log('Stellar light and M31 contrast',result.width,result.height,result.size);
