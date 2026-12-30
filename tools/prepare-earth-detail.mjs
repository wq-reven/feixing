// Build Earth detail offline, one NASA panel at a time. Default: Blue
// Marble / Topography / July 2004. --night: Black Marble 2016 grayscale.
import {mkdir,stat,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import sharp from 'sharp';
import {colourEarth} from './earth-colour.mjs';

const night=process.argv.includes('--night');
const [src,dst,...ids]=process.argv.slice(2).filter(x=>x!=='--night');
const input=resolve(src||'test-output/surface-input/'+(night?'black-marble':'blue-marble'));
const output=resolve(dst||'public/surfaces/v1/'+(night?'lights':'earth'));
const channels=night?1:3;
const lights='https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144897/BlackMarble_2016_';
const source='https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/july/world.topo.200407.3x21600x21600.';
const tile=512,guard=2,side=tile+2*guard;
const mobileJpeg={quality:91,optimiseCoding:false,chromaSubsampling:'4:2:0'};
sharp.cache(false);
sharp.concurrency(2);

// Every pack has 16 independently decodable JPEGs. The first 17 little-endian
// uint32s give the absolute boundaries. Rows are numbered south to north.
async function buildPanel(id,width){
  const file=join(input,id+'.jpg');
  if(!await stat(file).catch(()=>null))throw Error('Missing '+(night?lights+id+'_gray.jpg':source+id+'.jpg'));
  const img=sharp(file,{limitInputPixels:21600*21600,sequentialRead:true});
  const meta=await img.metadata();
  if(meta.width!==21600||meta.height!==21600)throw Error('Wrong dimensions: '+id);
  const dir=join(output,String(width));
  await mkdir(dir,{recursive:true});
  const size=width/4,count=size/tile,px=id.charCodeAt(0)-65,py=2-Number(id[1]);
  const pixels=await img.resize(size,size,{kernel:'cubic'}).removeAlpha().toColourspace(night?'b-w':'srgb').raw().toBuffer();
  if(!night)colourEarth(pixels);
  const raw={width:side,height:side,channels};
  async function encode(x,y,block){
    const start=x*tile-guard;
    const left=Math.max(0,-start),right=Math.max(0,start+side-size);
    for(let j=0;j<side;j++){
      const line=Math.max(0,Math.min(size-1,size-(y+1)*tile+j-guard))*size;
      const first=(line+start+left)*channels,end=(line+start+side-right)*channels;
      const offset=j*side*channels;
      pixels.copy(block,offset+left*channels,first,end);
      for(let k=0;k<left;k++)pixels.copy(block,offset+k*channels,first,first+channels);
      for(let k=0;k<right;k++)pixels.copy(block,offset+(side-1-k)*channels,end-channels,end);
    }
    // Equal consecutive offsets mark a completely dark tile.
    if(night){
      if(block.equals(dark))return Buffer.alloc(0);
      return sharp(block,{raw}).toColourspace('b-w').jpeg({quality:94,optimiseCoding:true}).toBuffer();
    }
    return sharp(block,{raw}).jpeg(mobileJpeg).toBuffer();
  }
  const dark=night?Buffer.alloc(side*side):null;
  let next=0;
  async function worker(){
    const block=Buffer.allocUnsafe(side*side*channels);
    while(next<count*count/16){
      const n=next++,col=n%(count/4),row=Math.floor(n/(count/4));
      const header=Buffer.alloc(17*4),parts=[header];
      let offset=header.length;
      for(let j=0;j<16;j++){
        const data=await encode(col*4+j%4,row*4+(j>>2),block);
        header.writeUInt32LE(offset,j*4);
        parts.push(data);offset+=data.length;
      }
      header.writeUInt32LE(offset,64);
      const name=(px*count/4+col)+'-'+(py*count/4+row)+'.bin';
      await writeFile(join(dir,name),Buffer.concat(parts,offset));
    }
  }
  await Promise.all([worker(),worker()]);
  console.log(id,width,count*count,'tiles',new Date().toISOString());
}
for(const id of (ids.length?ids:['D1','C1','B1','A1','C2','A2','B2','D2'])){
  for(const width of (night?[8192,16384,40960,81920]:[40960,81920]))await buildPanel(id,width);
}
