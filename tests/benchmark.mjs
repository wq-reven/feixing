// Replay the same mouse path, wheel events and camera changes in fresh contexts.
// Keep external weather requests out of the comparison. Use one browser at a time.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {mockOnlineEarth} from './mock-online-earth.mjs';

const args=process.argv.slice(2);
const target=args.find(a=>!a.startsWith('--'))||'http://127.0.0.1:5173/';
const url=/^https?:/.test(target)?target:pathToFileURL(resolve(target)).href;
const lunar=args.includes('--moon');
const scenario=lunar||args.includes('--tiles')?'tiles':args.includes('--surface')?'surface':args.includes('--flight')?'flight':args.includes('--first')?'first':args.includes('--pan')?'pan':args.includes('--switch')?'switch':'both';
const profile=args.includes('--high')?'high':null;
const [width,height,dpr]=args.includes('--dense')?[1600,900,2]:[1536,864,1.25];
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
await mkdir('test-output',{recursive:true});
try{
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr});
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message.slice(0,320)));
 page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,240))});
 const tiles=scenario==='tiles';
 const mock=tiles?await mockOnlineEarth(page):null;
 await page.addInitScript(({profile,tiles})=>{
  if(!tiles)Object.defineProperty(navigator,'onLine',{value:false});
  if(profile)localStorage.setItem('solar.viewer.quality',profile);
  const raf=requestAnimationFrame.bind(window);
  const now=()=>performance.now();
  const gl=WebGL2RenderingContext.prototype;
  let f=null;
  const stats={frames:[],events:[],long:[]};
  window.__stats=stats;
  const record=(name,values)=>{const evt={name,t:now(),...values};stats.events.push(evt);return evt};
  new PerformanceObserver(l=>{for(const e of l.getEntries())stats.long.push([e.startTime,e.duration])}).observe({type:'longtask',buffered:true});
  const storage=gl.texStorage2D;
  gl.texStorage2D=function(t,n,fmt,w,h){record('texture',{w,h});if(f)f.textures.push([w,h]);return storage.apply(this,arguments)};
  for(const k of ['texSubImage2D','texSubImage3D','generateMipmap','linkProgram','deleteTexture']){
    const orig=gl[k];gl[k]=function(){const start=now(),r=orig.apply(this,arguments);record(k,{ms:now()-start});return r};
  }
  const change=(key,down=true)=>window.document.body.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{key,code:key,bubbles:true}));
  window.testPhase=(name,ms,op='none')=>new Promise(done=>{
    const canvas=document.querySelector('canvas'),x=innerWidth*.56,y=innerHeight*.5;
    let start,previous=-1;
    function tick(t){
      if(!start){start=t;record('start',{phase:name});if(op.startsWith('Key')||op.startsWith('Digit'))change(op)}
      const u=(t-start)/ms;
      if(u>=1){record('end',{phase:name});done();return}
      if(op==='drag'){
        const a=u*2*Math.PI;
        canvas.dispatchEvent(new PointerEvent('pointermove',{pointerId:window.pid,pointerType:'mouse',buttons:1,clientX:x+Math.sin(a*(tiles?1:1.35))*innerWidth*.215,clientY:y+Math.sin(a*2)*innerHeight*.155}));
      }
      if(op==='wheel'||op==='solar'){
        const slot=Math.floor(u*32);
        if(slot!==previous){
          previous=slot;
          const a=now();
          const delta=tiles?13:70;
          canvas.dispatchEvent(new WheelEvent('wheel',{cancelable:true,bubbles:true,deltaY:slot<16?-delta:delta,clientX:innerWidth*(op==='solar'?.644:.45),clientY:innerHeight*(op==='solar'?.46:.53)}));
          record('wheel',{ms:now()-a});
        }
      }
      raf(tick);
    }
    raf(tick);
  });
  window.requestAnimationFrame=fn=>raf(t=>{
    const start=now();
    const dup=f?.t===t;
    if(!dup)f={t,start,cpu:0,textures:[]};
    fn(t);
    if(!dup){
       f.width=document.getElementById('sky')?.width;
       stats.frames.push(f);
    }
    f.cpu+=now()-start;
  });
  window.addEventListener('pointerdown',e=>window.pid=e.pointerId,true);
 },{profile,tiles});
 await page.goto(tiles?new URL(lunar?'?moon=copernicus':'?earth=shanghai',url).href:url,{timeout:65000});
 await page.waitForSelector('#loading.done',{state:'attached',timeout:45000});
 const wait=n=>page.waitForTimeout(n);
 await wait(1300);
 const meta=await page.evaluate(()=>{
  const canvas=document.getElementById('sky'),g=canvas.getContext('webgl2'),e=g.getExtension('WEBGL_debug_renderer_info');
  return [canvas.width,canvas.height,document.getElementById('quality')?.dataset.level,navigator.deviceMemory,e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'gpu'];
 });
 console.log('Render target and device',meta);
 const timed=async (name,ms,op)=>page.evaluate(args=>window.testPhase(...args),[name,ms,op]);
 async function drag(name,ms){
   await page.mouse.move(width*.56,height*.5);
   await page.mouse.down();
   await timed(name,ms,'drag');
   await page.mouse.up();await wait(400);
 }
 if(tiles){
   const ready=async()=>{
     await page.locator('#tileSwitch[data-state=ready]').waitFor({timeout:26000});
     await wait(600);
   };
   await ready();
   console.log('Mocked tile requests',mock.calls.length,'source',await page.innerText('#tileSwitch'));
   assert.ok(mock.calls.length>0&&mock.calls.length<=(lunar?29:22));
   assert.ok(mock.calls.every(item=>item.path.includes('/Moon/')===lunar));
   for(const mode of ['tiles','local']){
     if(mode==='local'){await page.click('#tileSwitch');await wait(550)}
     assert.equal(await page.isVisible('#tileCredit'),mode==='tiles');
     await timed(mode+'Wheel',2200,'wheel');await wait(1100);
     await drag(mode+'Drag',2400);await wait(450);
   }
   await page.click('#tileSwitch');await ready();
   await page.click('#earthIn');
   await page.waitForFunction(max=>document.querySelector('#earthReset').textContent===max,lunar?'64×':'1024×');
   await wait(540);await ready();
   await drag('maxDrag',2200);
   await timed('home',1100,'KeyR');
 }else if(scenario==='surface'){
   await page.evaluate(()=>{document.querySelector('#restart').click();document.querySelector('#toggle').click()});
   await wait(850);
   await timed('earth',1500,'Digit3');
   await page.click('#daySide');await page.click('#cloudSwitch');await wait(1150);
   await page.mouse.click(width*.63,height*.538);
   for(let i=0;i<4;i++)await page.click('#earthIn');
   await wait(1800);
   assert.equal(await page.innerText('#earthReset'),'16×');
   await timed('deepWheel',2000,'wheel');await wait(1100);
   await page.click('#earthIn');await page.click('#earthIn');await wait(1100);
   await drag('deepDrag',2300);
   await timed('home',1100,'KeyR');
 }else if(scenario==='flight'){
   await page.click('#scale');
   const near=args.includes('--near');
   await page.click(near?'#scaleMenu button:nth-child(3)':'#scaleMenu button:nth-child(2)');
   await wait(1200);
   if(near)await timed('earth',1450,'Digit3');
   else await timed('mars',1450,'Digit4');
   await timed('backlight',1000,'KeyB');
   await timed('enter',850,'KeyV');
   await drag('look',2100);
   await timed('flyWheel',1900,'wheel');await wait(600);
   await timed('exit',900,'KeyR');
   await timed('overviewEnter',850,'KeyV');
   await timed('overviewExit',850,'KeyV');
 }else if(scenario==='first'){
   await timed('earth',1750,'Digit3');
   await timed('home',1200,'KeyR');
 }else if(scenario!=='switch'){
   await timed('idle',1150);
   await drag('drag',2600);
   await timed('wheel',1900,'wheel');await wait(850);
   await timed('reset',1200,'KeyR');
   await timed('sunWheel',1900,'solar');await wait(1000);
   await timed('reset2',1200,'KeyR');
 }
 if(scenario==='both'||scenario==='switch'){
   await timed('earth',1450,'Digit3');
   if(scenario!=='switch')await drag('earthDrag',1800);
   await timed('jupiter',1450,'Digit5');
   await timed('sun',1450,'Digit0');
   if(scenario!=='switch')await drag('sunDrag',1500);
   await timed('belt',1450,'Digit9');
   if(scenario!=='switch')await drag('beltDrag',1800);
   await timed('home',1250,'KeyR');
   await timed('earth2',1400,'Digit3');
 }
 const data=await page.evaluate(()=>window.__stats);
 await page.context().close();
 const rounded=x=>+x.toFixed(1);
 const pc=(a,p=1)=>rounded([...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*p)]??0);
 const summaries={};
 for(const evt of data.events.filter(e=>e.name==='start')){
   const key=evt.phase,t0=evt.t,t1=data.events.find(e=>e.name==='end'&&e.phase===key).t;
   const frames=data.frames.filter(f=>f.start>=t0&&f.start<t1);
   const ev=data.events.filter(e=>e.t>=t0&&e.t<t1);
   const ints=frames.slice(1).map((f,i)=>f.t-frames[i].t);
   const wall=frames.slice(1).map((f,i)=>f.start-frames[i].start);
   const cpu=frames.map(f=>f.cpu);
   const widths=[...new Set(frames.map(f=>f.width))];
   const up=ev.filter(e=>e.name==='texSubImage2D'||e.name==='texSubImage3D'||e.name==='generateMipmap');
   const stamps=ev.filter(e=>e.name==='texture').map(e=>[rounded(e.t-t0),e.w]);
   const s={fps:rounded(1000*(frames.length-1)/(frames.at(-1).t-frames[0].t)),p95:pc(ints,.95),max:pc(ints),late:ints.filter(x=>x>=25).length,wall:pc(wall),cpu95:pc(cpu,.95),cpuMax:pc(cpu),uploads:stamps.length,uploadMs:rounded(up.reduce((s,e)=>s+e.ms,0)),widths,stamps,wheelMax:pc(ev.filter(e=>e.name==='wheel').map(v=>v.ms))};
   summaries[key]=s;
  
 }
 assert.deepEqual(errors,[]);
 console.table(Object.entries(summaries).map(([phase,s])=>({
   phase,fps:s.fps,p95ms:s.p95,maxMs:s.max,over25ms:s.late,textureCount:s.uploads,uploadMs:s.uploadMs
 })));
 const path='test-output/interaction-'+Date.now()+'.json';
 await writeFile(path,JSON.stringify({meta,errors,summaries,...data}));
 console.log('Trace saved to',path);
}finally{await browser.close()}
