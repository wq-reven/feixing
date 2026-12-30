import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {mockOnlineEarth} from './mock-online-earth.mjs';
import {visibleOnline,xyzURL} from '../src/core/online-earth.mjs';

const base=process.argv.find(a=>a.startsWith('--url='))?.slice(6)||'http://127.0.0.1:5173/';
const mobile=process.argv.includes('--mobile');
const [width,height]=mobile?[390,844]:[1440,860];
const hit=(lon,lat,density)=>({u:lon/360+.5,v:.5+Math.asinh(Math.tan(lat*Math.PI/180))/(2*Math.PI),rank:1,density});
const sample=visibleOnline([hit(121.49,31.237,2400000)],44);
assert.equal(xyzURL(sample[0]),'https://tiles.versatiles.org/tiles/satellite-raster/12/3430/1673');
assert.deepEqual(visibleOnline([hit(0,0,30000)],44),[]);
const seam=visibleOnline([hit(179.999,0,2000000),hit(-179.999,0,2000000)],44);
assert.deepEqual(seam.map(tile=>tile.a).sort((a,b)=>a-b),[0,4095]);

const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile});
  const mock=await mockOnlineEarth(page),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(/WebGL: INVALID|Shader Error/.test(m.text()))errors.push(m.text().slice(-250))});
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype;
    const {texSubImage2D,texStorage3D,getUniformLocation,uniform1i}=gl;
    const enabled=new WeakSet();
    window.gpu={capacity:0,partial:false,online:false,tags:[]};
    gl.getUniformLocation=function(program,key){
      const result=getUniformLocation.apply(this,arguments);
      if(result&&key==='onlineEnabled')enabled.add(result);
      return result;
    };
    gl.uniform1i=function(loc,v){
      if(enabled.has(loc))window.gpu.online=!!v;
      return uniform1i.apply(this,arguments);
    };
    gl.texStorage3D=function(target,n,format,w,h,d){
      if(w===516)window.gpu.capacity=Math.max(window.gpu.capacity,d);
      return texStorage3D.apply(this,arguments);
    };
    gl.texSubImage2D=function(target,l,x,y,w,h,format,type,data){
      if(w===16&&h===64&&data instanceof Float32Array){
        window.gpu.tags=[];
        for(let k=0;k<data.length;k+=4)if(data[k]){
          if(data[k+1]===1)window.gpu.tags.push(data[k+2]);
          else if(data[k+1]>0)window.gpu.partial=true;
        }
      }
      return texSubImage2D.apply(this,arguments);
    };
  });
  const wait=n=>page.waitForTimeout(n);
  const click=id=>page.locator('#'+id)[mobile?'tap':'click']({timeout:15000});
  const state=mode=>page.locator('#tileSwitch[data-state="'+mode+'"]').waitFor({timeout:24000});
  const launch=async()=>{
    await page.goto(new URL('?earth=shanghai',base).href,{timeout:65000});
    await page.waitForSelector('#loading.done',{state:'attached',timeout:60000});
  };
  const ready=async()=>{
    await state('ready');
    await page.waitForFunction(()=>window.gpu.online&&window.gpu.tags.length>0);
    await wait(460);
    assert.ok(await page.isVisible('#tileCredit'));
  };
  await mkdir('test-output',{recursive:true});
  // Force the first response to arrive after the normal request spacing.
  mock.mode='limited';mock.delay=380;
  await launch();await state('limited');
  const first=mock.calls.length;
  assert.equal(first,1);
  mock.mode='ok';mock.delay=110;await wait(800);
  assert.equal(mock.calls.length,first,'Must respect Retry-After');
  await ready();
  assert.ok(mock.calls[1].t-mock.calls[0].t>=2000);
  const stat=await page.evaluate(()=>window.gpu);
  assert.ok(stat.tags.includes((4095-1673)*4096+3430));
  assert.ok(stat.partial&&stat.capacity===44&&mock.peak<=2);
  assert.equal(await page.innerText('#earthReset'),'768×');
  const initial=mock.calls.length;
  assert.ok(initial>=2&&initial<=23);
  const x=Math.round(width*(mobile?.5:.613)),y=Math.round(height*(mobile?.351:.489));
  if(mobile)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
  await page.waitForSelector('#weatherPin:visible');
  assert.match(await page.innerText('#coordinates'),/31\.24°N\s+121\.49°E/);
  await click('tileSwitch');await state('local');
  assert.equal(await page.evaluate(()=>window.gpu.online),false);
  assert.ok(await page.isHidden('#tileCredit'));
  await click('tileSwitch');await ready();
  assert.equal(mock.calls.length,initial,'Switch should reuse resident tiles');
  await click('earthIn');
  await page.waitForFunction(()=>document.querySelector('#earthReset').textContent==='1024×');
  await wait(520);await ready();
  assert.ok(await page.isDisabled('#earthIn'));
  const pin=await page.locator('#weatherPin').boundingBox();
  assert.ok(pin&&Math.hypot(pin.x+pin.width/2-x,pin.y+pin.height/2-y)<2);
  await page.context().setOffline(true);await state('offline');
  assert.ok(await page.isHidden('#tileCredit'));
  assert.equal(await page.innerText('#earthReset'),'1024×');
  await page.context().setOffline(false);await ready();
  await page.keyboard.press('KeyR');await wait(1200);
  const count=mock.calls.length;
  await page.keyboard.press('Digit4');await wait(1800);
  assert.equal(mock.calls.length,count);
  assert.ok(await page.isHidden('#tileCredit'));
  mock.mode='invalid';await launch();await state('fallback');
  assert.ok(await page.isHidden('#tileCredit'));
  await page.keyboard.press('KeyR');await wait(800);
  assert.deepEqual(errors,[]);
  console.log('Online tile projection, cache, GPU fade, 429, offline and invalid-image fallback OK',{mobile,initial,capacity:stat.capacity,peak:mock.peak});
}finally{await browser.close()}
