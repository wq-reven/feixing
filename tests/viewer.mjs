import {createServer} from 'vite';

// Fixed-geometry tests use a known ephemeris epoch through the same date
// controls as a user. They must not depend on the day the suite runs.
export async function referenceDate(page){
  await page.evaluate(()=>{
    document.querySelector('#restart').click();
    document.querySelector('#calendar').click();
    document.querySelector('#when').value='2071-01-01';
    document.querySelector('#whenClock').value='08:00:00';
    document.querySelector('#calendarMenu').requestSubmit();
  });
}

// Use current source even when dist/ has not been built yet. Run separately
// from the interactive viewer so closing a test cannot stop the user's server.
export async function openViewer(page,{live=false,timeout=35000,unexpected,search}={}){
  let url=process.argv.find(arg=>arg.startsWith('--url='))?.slice(6);
  if(!url){
    const server=await createServer({
      logLevel:'error',
      server:{host:'127.0.0.1',port:0,open:false,hmr:false,watch:null}
    });
    page.context().browser().once('disconnected',()=>server.close());
    await server.listen();
    url=server.resolvedUrls.local[0];
  }
  if(!live){
    // Keep local assets available while testing the offline weather fallback.
    const origin=new URL(url).origin;
    await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{value:false}));
    await page.route(u=>/^https?:$/.test(u.protocol)&&u.origin!==origin,route=>{
      unexpected?.push(route.request().url());
      return route.abort('internetdisconnected');
    });
  }
  return page.goto(search?new URL(search,url).href:url,{timeout});
}
