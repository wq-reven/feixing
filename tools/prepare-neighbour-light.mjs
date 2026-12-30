// Build a compact density field in each galaxy's inclined local frame.
// Source products are public outreach mosaics, not calibrated FITS. Centres,
// roll angles and field widths below are approximate visual registrations.
// The three output channels weight old gas, cool dust and star formation.
// No photographic sky background, label or foreground plane is rendered.
import sharp from 'sharp';
import {join} from 'node:path';
const root=process.argv[2]||'test-output/virgo-source';
const side=768,raw=Buffer.alloc(side*side*12);
const clamp=x=>Math.max(0,Math.min(1,x));
const maps=[
  // Infrared ID, Swift mosaic, inclination, centre as fractions of the frame,
  // projected major-axis radius in image widths and rotation in radians.
  [63,'m31-uv',77.5,[.501,.501,.439,.185],[.5,.503,.995,0]],
  [62,'LMC-uv',38.14,[.502,.493,.46,-.18],[.50,.51,.81,-.65]],
  [64,'SMC-uv',0,[.526,.476,.397,.70],[.452,.45,.667,.70]],
  [65,'m33uv',52.9,[.50,.50,.305,.455],[.496,.497,.51,-.05]]
];
async function sample(file,tilt,[cx,cy,span,turn]){
  const {data,info:{width:w,height:h}}=await sharp(join(root,file+'.jpg')).resize({width:2250,withoutEnlargement:true}).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const x0=cx*w,y0=cy*h,c=Math.cos(turn)*span*w,s=Math.sin(turn)*span*w,cs=Math.cos(tilt*Math.PI/180);
  return (x,y,channel)=>{
    const u=x0-c*x+s*y*cs,v=y0-s*x-c*y*cs;
    if(u<1||v<1||u>=w-1||v>=h-1)return 0;
    const i=Math.floor(u),j=Math.floor(v),k=3*(j*w+i)+channel;
    const a=u-i,b=v-j;
    return ((1-a)*((1-b)*data[k]+b*data[k+w*3])+a*((1-b)*data[k+3]+b*data[k+w*3+3]))/255;
  };
}
for(const [kind,[id,uv,tilt,irParams,uvParams]] of maps.entries()){
  const gas=await sample('PIA251'+id,tilt,irParams);
  const young=await sample(uv,tilt,uvParams);
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const x=((i+.5)/side-.5)*2.4,y=((j+.5)/side-.5)*2.4;
    const k=3*((j+(kind>>1)*side)*2*side+i+(kind%2)*side);
    const red=gas(x,y,0),green=gas(x,y,1),blue=gas(x,y,2);
    const hot=young(x,y,2)*.65+young(x,y,1)*.35;
    raw[k]=255*clamp(red-.016);
    raw[k+1]=255*clamp(green*1.18-.036);
    raw[k+2]=255*clamp(Math.max(0,hot-.08)*.91+Math.max(0,blue-.067)*.64);
  }
}
const result=await sharp(raw,{raw:{width:side*2,height:side*2,channels:3}})
  .webp({quality:90,smartSubsample:true,effort:5}).toFile('assets/data/neighbour-light.webp');
console.log('Gas, dust and young stars',result.width,result.height,result.size);
