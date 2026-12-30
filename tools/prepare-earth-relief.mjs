// NASA Blue Marble / GEBCO topography and bathymetry (Jesse Allen).
// https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/topography-bathymetry-maps/
// Encode signed east/north normal components and a shelf-depth response.
// This is a lighting map only. Geographic positions remain on the ellipsoid.
import {join,resolve} from 'node:path';
import sharp from 'sharp';

const input=resolve(process.argv[2]||'test-output/surface-input/relief');
const output=resolve(process.argv[3]||'assets/textures/earth_relief.webp');
const width=4096,height=width/2;
sharp.cache(false);
async function raster(name){
  const image=sharp(join(input,'gebco_08_rev_'+name+'_21600x10800.jpg'));
  const meta=await image.metadata();
  if(meta.width!==21600||meta.height!==10800)throw Error('Expected a 21600 by 10800 global map');
  return image.resize(width,height,{kernel:'lanczos3'}).greyscale().raw().toBuffer();
}
const land=await raster('elev'),depth=await raster('bath');
// The source assigns white both to land and to the shallowest water.
// Use the surrounding depth to avoid painting inland lakes like reefs.
const offshore=await sharp(depth,{raw:{width,height,channels:1}})
  .blur(4).greyscale().raw().toBuffer();
const basin=await sharp(depth,{raw:{width,height,channels:1}})
  .blur(16).greyscale().raw().toBuffer();
const out=Buffer.alloc(width*height*3);
const pack=x=>Math.max(0,Math.min(255,Math.round(128+1024*x)));
const step=(6400/255)/(2*40075017/width);
for(let y=0;y<height;y++){
  const m=y*width,north=Math.max(0,m-width),south=Math.min(width*(height-1),m+width);
  const horizontal=step/Math.max(.20,Math.sin(Math.PI*(y+.5)/height));
  for(let x=0;x<width;x++){
    const i=m+x;
    const west=m+(x+width-1)%width,east=m+(x+1)%width;
    out[3*i]=pack((land[west]-land[east])*horizontal);
    out[3*i+1]=pack((land[south+x]-land[north+x])*step);
    // Fade depth cues in the open sea. Colour is applied only over water.
    const metres=(255-depth[i])*8000/255;
    const shelf=.46*Math.exp(-metres/105)+.35*Math.exp(-metres/570);
    const exposure=.32+.68*Math.min(1,(255-offshore[i])/3);
    out[3*i+2]=Math.round(255*(shelf*exposure+.19*(basin[i]/255)**2));
  }
}
const info=await sharp(out,{raw:{width,height,channels:3}}).webp({lossless:true,effort:4}).toFile(output);
console.log(output,info.width,info.height,info.size,'bytes');
