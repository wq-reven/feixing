import {completePluto} from '../planets/pluto.mjs';

// Keep the compressed-image decoder and pixel conversion off the render thread.
// Return ordinary, bottom-up RGBA bytes so WebGL can upload a few rows at a time.
self.onmessage=async ({data:{id,url,limit,red,pluto}})=>{
  let image;
  try{
    const response=await fetch(url);
    if(!response.ok)throw Error('Texture request failed '+response.status);
    image=await createImageBitmap(await response.blob(),{
      colorSpaceConversion:'none',premultiplyAlpha:'none'
    });
    const width=Math.min(image.width,limit);
    const height=Math.max(1,Math.round(image.height*width/image.width));
    const canvas=new OffscreenCanvas(width,height);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.setTransform(1,0,0,-1,0,height);
    ctx.drawImage(image,0,0,width,height);
    const rgba=ctx.getImageData(0,0,width,height).data;
    if(pluto)completePluto(rgba,width,height);
    let {buffer}=rgba;
    if(red){
      // Pack monochrome maps (IR, solar masks) off the render thread.
      const mono=new Uint8Array(width*height);
      for(let i=0;i<mono.length;i++)mono[i]=rgba[i*4];
      buffer=mono.buffer;
    }
    self.postMessage({id,width,height,buffer},[buffer]);
  }catch(error){
    self.postMessage({id,error:error.message});
  }finally{
    image?.close();
  }
};
