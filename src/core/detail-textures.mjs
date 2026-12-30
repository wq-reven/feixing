import * as T from 'three';
import Decoder from './decode.worker.mjs?worker&inline';

// Fall back to the image loader if workers or OffscreenCanvas are absent.
export function detailDecoder(fallback){
  let worker,id=0;
  const jobs=new Map();
  function connect(){
    const decoder=new Decoder();
    decoder.onmessage=({data})=>{
      const job=jobs.get(data.id);
      if(!job)return;
      jobs.delete(data.id);
      if(data.error){job.reject(Error(data.error));return}
      const tex=new T.DataTexture(new Uint8Array(data.buffer),data.width,data.height,job.red?T.RedFormat:T.RGBAFormat);
      tex.generateMipmaps=true;
      tex.minFilter=T.LinearMipmapLinearFilter;
      tex.magFilter=T.LinearFilter;
      tex.needsUpdate=true;
      job.resolve(tex);
    };
    decoder.onerror=event=>{
      event.preventDefault();
      worker=null;
      decoder.terminate();
      for(const job of jobs.values())job.reject(Error('Texture worker unavailable'));
      jobs.clear();
    };
    return decoder;
  }
  return async function decode(url,limit,red=false,pluto=false){
    if(worker===undefined){
      try{worker=typeof OffscreenCanvas==='function'?connect():null}
      catch{worker=null}
    }
    if(worker){
      const request=++id;
      try{
        return await new Promise((resolve,reject)=>{
          jobs.set(request,{resolve,reject,red});
          worker.postMessage({id:request,limit,red,pluto,url:url.startsWith('data:')?url:new URL(url,document.baseURI).href});
        });
      }catch{
        jobs.delete(request);
      }
    }
    return fallback(url,red?Math.min(limit,2048):limit,pluto);
  };
}

// Share one upload turn per animation frame across all pending maps. The
// material keeps its overview map until the entire replacement is ready.
export function detailUploader(renderer){
  const queue=[];
  const tick=()=>{
    queue.shift()();
    if(queue.length)requestAnimationFrame(tick);
  };
  function turn(){
    return new Promise(resolve=>{
      queue.push(resolve);
      if(queue.length===1)requestAnimationFrame(tick);
    });
  }
  const bytesPerFrame=3*1024*1024;
  async function upload(tex,current){
    await turn();
    if(!current())return;
    const {width,height,data}=tex.image;
    if(!tex.isDataTexture||data.byteLength<=bytesPerFrame){
      renderer.initTexture(tex);
      return;
    }

    // r170 can allocate immutable texture storage before its source data is
    // ready. Keep the complete CPU source for WebGL context restoration.
    tex.source.dataReady=false;
    try{renderer.initTexture(tex)}
    finally{tex.source.dataReady=true}
    const stride=width*(tex.format===T.RedFormat?1:4),rows=Math.max(1,Math.floor(bytesPerFrame/stride));
    const strip=new T.DataTexture(null,width,rows,tex.format,tex.type);
    const offset=new T.Vector2();
    try{
      for(let y=0;y<height;y+=rows){
        await turn();
        if(!current())return;
        const end=Math.min(y+rows,height);
        strip.image.height=end-y;
        strip.image.data=data.subarray(y*stride,end*stride);
        tex.generateMipmaps=end===height;
        renderer.copyTextureToTexture(strip,tex,null,offset.set(0,y));
      }
    }finally{
      tex.generateMipmaps=true;
      strip.dispose();
    }
  }
  // A surface tile takes one of the same upload turns as a texture strip.
  return Object.assign(upload,{turn});
}
