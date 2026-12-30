import sharp from 'sharp';

// Exercise the browser, tile queue, decoder and GPU without sending load
// tests or failure simulations to the public service.
export async function mockOnlineEarth(page){
  const state={calls:[],inFlight:0,peak:0,mode:'ok',delay:110};
  const pixels=Buffer.alloc(512*512*3);
  for(let y=0;y<512;y++)for(let x=0;x<512;x++){
    const p=3*(y*512+x);
    pixels[p]=48+Math.floor(x/4);
    pixels[p+1]=y<256?178:70;
    pixels[p+2]=80+((x^y)&31);
  }
  const body=await sharp(pixels,{raw:{width:512,height:512,channels:3}}).webp().toBuffer();
  const moon=await sharp(pixels,{raw:{width:512,height:512,channels:3}}).resize(256,256).greyscale().jpeg().toBuffer();
  await page.addInitScript(()=>{
    // Route the test to this origin before it ever reaches the network.
    const original=window.fetch;
    window.fetch=function(input,options){
      if(typeof input==='string'&&input.startsWith('https://')){
        const remote=new URL(input);
        if(!['tiles.versatiles.org','trek.nasa.gov'].includes(remote.host))return Promise.reject(Error('Test skips weather'));
        return original.call(this,'/__tiles_mock__'+remote.pathname,options);
      }
      return original.call(this,input,options);
    };
  });
  await page.route(/\/__tiles_mock__\//,async route=>{
    const url=new URL(route.request().url());
    const {mode,delay}=state;
    state.calls.push({path:url.pathname,t:Date.now(),mode});
    state.peak=Math.max(state.peak,++state.inFlight);
    try{
      await new Promise(done=>setTimeout(done,delay));
      const headers={'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Retry-After','Cache-Control':'no-store'};
      if(mode==='limited')return await route.fulfill({status:429,headers:{...headers,'Retry-After':'2'},body:''});
      if(mode==='invalid')return await route.fulfill({status:200,headers,contentType:'text/xml',body:'no coverage'});
      if(url.pathname.includes('/Moon/'))await route.fulfill({status:200,headers,contentType:'image/jpeg',body:moon});
      else await route.fulfill({status:200,headers,contentType:'image/webp',body});
    }finally{state.inFlight--}
  });
  return state;
}
