// Offline asset preparation, never run as part of starting the viewer.
// Inputs are the equirectangular, north-up products linked below.
import {mkdir,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import sharp from 'sharp';
import {colourEarth} from './earth-colour.mjs';

const sources={
  moon:'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/lroc_color_poles_16k.tif',
  earth:'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/july/world.topo.200407.3x21600x10800.jpg',
  mars:'https://astrogeology.usgs.gov/ckan/dataset/7131d503-cdc9-45a5-8f83-5126c0fd397e/resource/5ea881c6-01b3-41fa-a7af-42d2131b54f1/download/mars_viking_mdim21_clrmosaic_1km.jpg'
};
const input=resolve(process.argv[2]||'test-output/surface-input');
const output=resolve(process.argv[3]||'public/surfaces/v1');
const width=16384,height=width/2,tile=512,border=2,side=tile+2*border;
const raw=(width,height)=>({width,height,channels:3});
const byte=n=>Math.min(255,Math.max(0,Math.round(n)));
sharp.cache(false);
sharp.concurrency(2);

async function prepare(name){
  const path=join(input,name==='moon'?'lroc_color_poles_16k.tif':name+'.jpg');
  if(!await stat(path).catch(()=>null))throw Error('Save '+sources[name]+' as '+path);
  const info=await sharp(path).metadata();
  if(info.width<width||info.height<height||Math.abs(info.width/info.height-2)>.001)
    throw Error('Expected a high resolution equirectangular source: '+path);
  const root=join(output,name);
  await mkdir(root,{recursive:true});
  const rgb=await sharp(path).resize(width,height,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer();
  // Transfer only broad regional colour from the existing maps. Crater
  // edges, mountain ranges and coasts come from the measured imagery.
  if(name==='mars'){
    const low=async img=>img.resize(512,256,{fit:'fill'}).blur(1.25).raw().toBuffer();
    const old=await low(sharp('assets/textures/2k_mars.jpg'));
    const base=await low(sharp(rgb,{raw:raw(width,height)}));
    const correction=new Int16Array(base.length);
    for(let i=0;i<base.length;i++)correction[i]=old[i]-base[i];
    for(let y=0;y<height;y++){
      const v=Math.max(0,Math.min(255,(y+.5)/32-.5)),t=Math.floor(v),b=Math.min(255,t+1),fy=v-t;
      for(let x=0;x<width;x++){
        const u=(x+.5)/32-.5,l=Math.floor(u),r=(l+1)&511,fx=u-l;
        for(let c=0;c<3;c++){
          const p=(y*width+x)*3+c;
          const a=correction[(t*512+(l&511))*3+c]*(1-fx)+correction[(t*512+r)*3+c]*fx;
          const d=correction[(b*512+(l&511))*3+c]*(1-fx)+correction[(b*512+r)*3+c]*fx;
          rgb[p]=byte(rgb[p]+(a*(1-fy)+d*fy)*.91);
        }
      }
    }
  }else if(name==='earth'){
    colourEarth(rgb);
  }
  const image=()=>sharp(rgb,{raw:raw(width,height)});
  // The moon already has its 2K albedo and slope maps in assets/textures.
  if(name!=='moon')await image().resize(2048,1024).webp({quality:92,effort:4}).toFile(join(root,'base.webp'));
  for(const w of [4096,8192,16384]){
    const h=w/2,cols=w/tile,rows=h/tile;
    const pixels=w===width?rgb:await image().resize(w,h).raw().toBuffer();
    const folder=join(root,String(w));
    await mkdir(folder,{recursive:true});
    let next=0;
    async function worker(){
      const block=Buffer.allocUnsafe(side*side*3);
      while(next<cols*rows){
        const n=next++,x=n%cols,y=Math.floor(n/cols);
        // Surround every tile with its neighbours, wrapping longitude.
        // Number the rows from the south to match Three's texture UVs.
        for(let j=0;j<side;j++){
          const line=Math.max(0,Math.min(h-1,h-(y+1)*tile+j-border))*w;
          for(let k=0;k<side;){
            const left=(x*tile+k-border+w)%w,len=Math.min(w-left,side-k);
            pixels.copy(block,(j*side+k)*3,(line+left)*3,(line+left+len)*3);
            k+=len;
          }
        }
        await sharp(block,{raw:raw(side,side)}).webp({quality:91,effort:3,smartSubsample:true}).toFile(join(folder,x+'-'+y+'.webp'));
      }
    }
    await Promise.all([worker(),worker()]);
    console.log(name,w,cols*rows,'tiles');
  }
}
for(const name of process.argv[4]?[process.argv[4]]:['earth','mars']){
  if(!Object.hasOwn(sources,name))throw Error('Unknown surface');
  await prepare(name);
}
