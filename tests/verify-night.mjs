import assert from 'node:assert/strict';
import {mkdir,readFile,readdir} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {savedRate,rates} from '../src/core/rates.mjs';

const mobile=process.argv.includes('--mobile');
const target=process.argv.find(x=>x.startsWith('--url='))?.slice(6)||'http://127.0.0.1:5173/';
const url=new URL('?earth=shanghai&night=1',target);
const viewport=mobile?{width:390,height:844}:{width:1440,height:900};
const errors=[],levels=new Set();
const scales=[8192,16384,40960,81920];
for(const [i,value] of [1/1440,1/24,.25,1,3,3,3,30,90,365,365].entries())
  assert.equal(rates[savedRate({rate:i})],value);
for(const daysPerSecond of rates)assert.equal(rates[savedRate({daysPerSecond})],daysPerSecond);
if(!mobile){
  for(const width of scales){
    const dir='public/surfaces/v1/lights/'+width+'/';
    const n=width/2048;
    assert.equal((await readdir(dir)).length,n*n/2);
    for(let x=0;x<n;x++)for(let y=0;y<n/2;y++){
      const data=await readFile(dir+x+'-'+y+'.bin');
      let start=data.readUInt32LE(0);assert.equal(start,68);
      for(let i=1;i<=16;i++){
        const end=data.readUInt32LE(i*4);assert.ok(end>=start);
        if(end!==start){
          assert.equal(data.readUInt16BE(start),0xffd8);
          assert.equal(data.readUInt16BE(end-2),0xffd9);
        }
        start=end;
      }
      assert.equal(start,data.length);
    }
  }
  console.log('All 1,040 night packs checked');
}

await mkdir('test-output',{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,250))});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'onLine',{value:false});
    const gl=WebGL2RenderingContext.prototype,send=gl.texSubImage2D;
    window.lights=[0,0,0,0];
    gl.texSubImage2D=function(t,l,x,y,w,h,format,type,data){
      if(w===160&&h===148&&ArrayBuffer.isView(data)){
        const lit=[0,0,0,0];
        for(let k=160*4*4;k<data.length;k+=4){
          if(data[k]<192)continue;
          const row=Math.floor(k/640);
          lit[row<12?0:row<28?1:row<68?2:3]++;
        }
        window.lights=lit;
      }
      return send.apply(this,arguments);
    };
  });
  // Hold the optional downloads until the original night map has rendered.
  let unlock;
  const gate=new Promise(r=>{unlock=r});
  await page.route('**/*',async route=>{
    const src=new URL(route.request().url());
    if(!['http:','https:'].includes(src.protocol))return route.continue();
    if(src.origin!==url.origin)return route.abort();
    if(src.pathname.includes('/lights/')){
      levels.add(Number(src.pathname.split('/lights/')[1].split('/')[0]));
      await gate;
    }
    return route.continue();
  });
  const wait=t=>page.waitForTimeout(t);
  const click=sel=>page.locator(sel)[mobile?'tap':'click']({timeout:17500});
  const shot=async name=>{
    await page.mouse.move(1,1);await wait(280);
    await page.screenshot({path:'test-output/night-'+(mobile?'mobile-':'')+name+'.jpg',quality:96});
  };
  const detail=()=>page.evaluate(async()=>{
    window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const gl=document.getElementById('sky').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const pixels=new Uint8Array(w*h*4);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    let contrast=0,light=0;
    for(let i=4;i<pixels.length;i+=4){
      const red=pixels[i];light+=red;
      contrast+=Math.abs(red-pixels[i-4]);
    }
    return {contrast:contrast/(w*h),light:light/(w*h)};
  });
  await page.goto(url.href,{timeout:90000});
  await page.waitForSelector('#loading.done',{state:'attached',timeout:60000});
  await wait(2400);
  assert.equal(await page.innerText('#earthReset'),'16×');
  await shot('fallback');const low=await detail();
  unlock();
  await page.waitForFunction(()=>window.lights[2]+window.lights[3]>0,null,{timeout:36000});
  await wait(1900);
  const high=await detail();await shot('16x');
  console.log('Red-channel gradients and brightness at 16x',low,high);
  assert.ok(high.contrast>low.contrast*1.15&&high.light>2,'Missing night detail');
  await click('#rate');await shot('rates');await click('#rate');
  await click('#panelToggle');await click('#earthIn');await wait(1100);
  await page.waitForFunction(()=>window.lights[3]>0,null,{timeout:30000});
  await wait(1300);await shot('32x');
  await click('#earthIn');await wait(1800);await shot('64x');
  console.log('Night levels',Array.from(levels),'resident',await page.evaluate(()=>window.lights));
  assert.ok(levels.has(81920)&&levels.has(40960));
  await click('#panelToggle');await click('#alternate');await wait(1300);await shot('globe');
  await click('#backlight');await wait(1150);await shot('sunrise');
  await click('#normal');await wait(1200);await shot('twilight');
  await click('#daySide');await wait(1200);await shot('day');
  assert.deepEqual(errors,[]);
  console.log('Night checks passed',mobile?'mobile':'desktop');
}finally{await browser.close()}
