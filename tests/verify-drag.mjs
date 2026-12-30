import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import {openViewer} from './viewer.mjs';
import {motionResolution} from '../src/core/motion.mjs';

// Exercise the fallback independently of the GPU running the browser.
function checkAdaptiveResolution(){
  const sizes=[],ratio={};
  const quality=motionResolution({setDrawingBufferSize:(w,h,d)=>sizes.push([w,h,d])},ratio);
  const run=(dt,n)=>{for(let k=0;k<n;k++)quality.update(dt,true)};
  const previous=globalThis.devicePixelRatio;
  try{
    globalThis.devicePixelRatio=1;
    quality.resize(1920,1080);
    run(1/60,45);run(.12,1);run(1/60,45);
    assert.equal(sizes.length,1,'A single outlier must not resize the buffer');
    run(.12,30);
    assert.ok(ratio.value<1&&ratio.value>=.55);
    quality.update(1/60,false);
    assert.equal(ratio.value,1);
    globalThis.devicePixelRatio=2;
    quality.resize(1600,900);
    const full=ratio.value;
    run(1/60,1);
    assert.ok(ratio.value<full);
    const allocated=sizes.length;
    run(1/60,130);
    assert.equal(sizes.length,allocated,'Steady input should not reallocate');
    quality.update(1/60,false);
    assert.equal(ratio.value,full);
    for(let k=0;k<35;k++)quality.update(1/60,false,true);
    run(1/60,45);
    assert.equal(ratio.value,full,'A smooth live view should keep its native resolution');
    run(1/30,20);
    assert.ok(ratio.value<full,'Sustained misses during a drag should still trigger adaptation');
    for(let k=0;k<35;k++)quality.update(1/60,false,true);
    quality.update(1/60,true,true,240);
    assert.ok(ratio.value<full,'A large solar corona needs extra fill rate during input');
    quality.update(1/60,false,true);
    assert.equal(ratio.value,full);
    // Dense solar playback should respond only to sustained GPU pressure.
    const sun=(dt,playing=true)=>quality.update(dt,false,playing,460,true);
    sun(.12);
    for(let k=0;k<45;k++)sun(1/60);
    assert.equal(ratio.value,full);
    for(let k=0;k<18;k++)sun(1/30);
    const live=ratio.value;
    assert.ok(live<full,'Dense solar animation did not adapt');
    sun(1/60,false);
    assert.equal(ratio.value,full,'Paused solar inspection lost detail');
    sun(1/60);
    assert.equal(ratio.value,live,'Resume should keep the measured playback budget');
    const count=sizes.length;
    quality.update(1/60,true,true,460,true);
    sun(1/60);
    assert.equal(sizes.length,count,'Brief gestures must reuse the live buffer');
    quality.update(1/60,false,true);
    assert.equal(ratio.value,full,'Solar budget leaked into another view');
  }finally{
    if(previous===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=previous;
  }
}
checkAdaptiveResolution();

const [out='drag',mode='native',duration='2400']=process.argv.slice(2).filter(a=>!a.startsWith('--'));
const settings=mode==='dense'?[1600,900,2]:mode==='mobile'?[390,844,2]:[1536,864,1.25];
const [width,height,dpr]=settings;
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
const result=[],issues=[];
try {
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr});
  page.on('console',msg=>{if(msg.type()==='error')issues.push(msg.text().slice(0,240))});
  page.on('pageerror',e=>{console.error(e.stack?.slice(0,460));issues.push(e.message)});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  await page.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window);
    window.measurements=null;
    window.requestAnimationFrame=fn=>raf(t=>{
      const drag=window.sweep;
      if(drag){
        if(!drag.first)drag.first=t;
        const u=(t-drag.first)/drag.ms;
        if(u<=1){
          const a=u*2*Math.PI;
          drag.canvas.dispatchEvent(new PointerEvent('pointermove',{pointerId:drag.pid,pointerType:'mouse',buttons:1,
            clientX:drag.x+Math.sin(a*1.35)*innerWidth*.215,clientY:drag.y+Math.sin(2*a)*innerHeight*.155}));
        }else{
          window.sweep=null;
          drag.finish();
        }
      }
      const s=performance.now();
      fn(t);
      if(window.measurements){
        // Texture uploads and the main draw can share a refresh. Count the
        // presented frame once, including the work of all its callbacks.
        const previous=window.measurements.at(-1);
        if(previous?.[0]===t)previous[2]+=performance.now()-s;
        else window.measurements.push([t,s,performance.now()-s]);
      }
    });
  });
  const wait=ms=>page.waitForTimeout(ms);
  await openViewer(page);
  await page.waitForSelector('#loading.done',{state:'attached',timeout:24000});
  await wait(1440);
  console.log(mode,await page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2');
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    return [ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'GPU',gl.getParameter(gl.SAMPLES),gl.drawingBufferWidth,gl.drawingBufferHeight]
  }));
  async function run(name){
    const x=Math.round(width*.58),y=Math.round(height*.51);
    await page.mouse.move(x,y);
    await wait(220);
    const fullSize=await page.locator('canvas').evaluate(c=>[c.width,c.height]);
    const before=await metrics();
    await page.evaluate(()=>{
      window.measurements=[];window.moves=0;window.renderWidths=new Set();
      document.querySelector('canvas').addEventListener('pointerdown',e=>{window.pid=e.pointerId},{once:true});
      document.querySelector('canvas').addEventListener('pointermove',window.watch=e=>{
        if(e.buttons){window.moves++;window.renderWidths.add(e.currentTarget.width)}
      });
    });
    await page.mouse.down();
    const start=performance.now();
    // Send real pointer messages. Use elapsed time, so a slow renderer does
    // not change the intended rotation angle or stretch the test trajectory.
    if(!process.argv.includes('--mouse')){
      // Replay a frame-synced arc to isolate the renderer from input delays
      // in the Playwright transport. The canvas still holds real capture.
      await page.evaluate(({x,y,ms})=>new Promise(finish=>{
        window.sweep={canvas:document.querySelector('canvas'),pid:window.pid,x,y,ms,finish};
        const replay=window.sweep;
        setTimeout(()=>{if(window.sweep===replay){window.sweep=null;finish()}},ms+4500);
      }),{x,y,ms:Number(duration)});
    }else while(true){
      const progress=(performance.now()-start)/Number(duration);
      if(progress>=1)break;
      const a=progress*2*Math.PI;
      await page.mouse.move(x+Math.sin(a*1.35)*width*.215,y+Math.sin(2*a)*height*.155);
    }
    await page.mouse.up();
    const stats=await page.evaluate(()=>{
      const data=window.measurements;window.measurements=null;
      document.querySelector('canvas').removeEventListener('pointermove',window.watch);
      const intervals=data.slice(1).map((s,i)=>s[0]-data[i][0]);
      const t=data.at(-1)[0]-data[0][0];
      const pc=(a,f)=>+a.slice().sort((x,y)=>x-y)[Math.floor((a.length-1)*f)].toFixed(2);
      const cpu=data.map(v=>v[2]),wall=data.slice(1).map((s,i)=>s[1]-data[i][1]);
      return {fps:+(1000*intervals.length/t).toFixed(1),frames:intervals.length,moves:window.moves,
        p95ms:pc(intervals,.95),maxMs:pc(intervals,1),slowFrames:intervals.filter(v=>v>25).length,
        wall95:pc(wall,.95),cpu50:pc(cpu,.5),cpu95:pc(cpu,.95),widths:[...window.renderWidths],
        slowAt:intervals.flatMap((v,i)=>v>25?[i]:[]).slice(0,10)}
    });
    const after=await metrics();
    stats.layouts=after.LayoutCount-before.LayoutCount;
    stats.mainMs=+((after.TaskDuration-before.TaskDuration)*1000/stats.frames).toFixed(2);
    await wait(500);
    const restored=await page.locator('canvas').evaluate(c=>[c.width,c.height]);
    stats.finalWidth=restored[0];
    assert.deepEqual(restored,fullSize,name+' must return to full resolution after release');
    result.push({name,...stats});console.log(name,JSON.stringify(stats));
    assert.ok(stats.moves>2&&stats.frames>2,'Drag must move the canvas');
  }
  await run('orbits');
  await page.keyboard.press('KeyG');await wait(980);
  await run('galaxy');
  await page.keyboard.press('Digit3');await wait(1450);
  await run('earth');
  await page.keyboard.press('Digit6');await wait(1340);
  await page.keyboard.press('KeyM');await wait(1040);
  await run('saturn');
  await page.keyboard.press('Digit0');await wait(1350);
  await run('sun');
  await page.keyboard.press('Digit9');await wait(1350);
  await run('belt');
  await mkdir('test-output',{recursive:true});
  await writeFile('test-output/'+out+'-'+mode+'.json',JSON.stringify(result,null,2));
  assert.deepEqual(issues,[]);
} finally {await browser.close()}
