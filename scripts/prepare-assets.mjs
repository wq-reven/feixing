import {mkdir, readdir, stat} from 'node:fs/promises';
import {dirname, extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';

const root=fileURLToPath(new URL('../assets/',import.meta.url));
const originals=join(root,'textures');
const preview=join(root,'preview');
const generator=(await stat(fileURLToPath(import.meta.url))).mtimeMs;

async function resize(file,dest,maxSide){
  const info=await stat(file);
  const cached=await stat(dest).catch(()=>null);
  if(cached?.size>0&&cached.mtimeMs>=Math.max(info.mtimeMs,generator))return;
  await mkdir(dirname(dest),{recursive:true});
  await sharp(file).resize({width:maxSide,height:maxSide,fit:'inside',withoutEnlargement:true})
    .webp({quality:90,effort:3}).toFile(dest);
}

// Only assets used in the overview need a preview. Moon maps remain on
// demand; the weather fallback must match the dated satellite product.
export async function prepareAssets(){
  const jobs=[];
  for(const name of await readdir(originals)){
    if(!/\.(jpe?g|webp|png)$/.test(name)||name==='earth_ir.jpg'||name.includes('ring_alpha'))continue;
    const file=join(originals,name);
    const {width}=await sharp(file).metadata();
    const limit=name==='aia2284.webp'?1024:name==='lunar_slope.webp'?768:512;
    if(width>limit)jobs.push([file,join(preview,'base',name.slice(0,-extname(name).length)+'.webp'),limit]);
  }
  for(const side of [768,1280]){
    for(let i=0;i<6;i++){
      const name='face'+i+'.webp';
      jobs.push([join(originals,'sky',name),join(preview,'sky',String(side),name),side]);
    }
  }
  const worker=async()=>{while(jobs.length)await resize(...jobs.shift())};
  await Promise.all([worker(),worker()]);
}
