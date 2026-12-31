// Project the same NASA Blue Marble topographic panels used by
// prepare-earth-detail.mjs onto Earth's south polar tangent plane.
// The output stores luminance only. Lighting and the ocean are rendered
// on the globe. Source columns run east from the antimeridian.
import {resolve,join} from 'node:path';
import sharp from 'sharp';

const input=resolve(process.argv[2]||'test-output/surface-input/blue-marble');
const output=resolve(process.argv[3]||'assets/data/polar-ice.webp');
const side=3072,extent=.46,tau=2*Math.PI;
const width=21600,height=6912;
const buffer=Buffer.alloc(side*side);
sharp.cache(false);
sharp.concurrency(2);
for(const [i,name] of ['A2','B2','C2','D2'].entries()){
  const src=sharp(join(input,name+'.jpg'),{limitInputPixels:width*width});
  const meta=await src.metadata();
  if(meta.width!==width||meta.height!==width)throw Error('Bad Blue Marble panel '+name);
  const data=await src.extract({left:0,top:width-height,width,height}).greyscale().raw().toBuffer();
  // In the shader the zero meridian points along +U, east towards +V.
  // Decode writes bottom-up so raster row zero is the northern V edge.
  const x0=i===1||i===2?0:side/2,y0=i<2?0:side/2;
  for(let y=y0;y<y0+side/2;y++)for(let x=x0;x<x0+side/2;x++){
    const dx=extent*(2*(x+.5)/side-1),dy=extent*(1-2*(y+.5)/side);
    if(dx*dx+dy*dy>=extent*extent)continue;
    let total=0;
    for(let j=0;j<3;j++)for(let k=0;k<3;k++){
      const u=dx+(j-1)*extent*.667/side,v=dy+(k-1)*extent*.667/side;
      const lon=Math.atan2(v,u)/tau;
      const col=Math.max(0,Math.min(width-1,(4*(lon<0?lon+1:lon)-i)*width|0));
      const row=height-1-Math.floor(Math.asin(Math.sqrt(u*u+v*v))*4*width/tau);
      total+=data[row*width+col];
    }
    buffer[y*side+x]=Math.round(total/9);
  }
}
const info=await sharp(buffer,{raw:{width:side,height:side,channels:1}})
  .webp({quality:93,effort:5}).toFile(output);
console.log(output,info.width,info.height,info.size,'bytes');
