import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {openViewer} from './viewer.mjs';

const mobile=process.argv.includes('--mobile');
const width=mobile?390:1440,height=mobile?844:860;
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1});
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,240)));
  page.on('console',m=>{if(m.type()==='error'||/无法加载细节贴图|局部影像暂不可用/.test(m.text()))errors.push(m.text().slice(-300))});
  page.on('response',r=>{
    if(!r.url().includes('/surfaces/'))return;
    if(!r.ok())errors.push(r.url());
    requests.push(r.url().split('/surfaces/v1/')[1]);
  });
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype;
    const {texStorage3D,texSubImage2D,texSubImage3D,deleteTexture}=gl;
    const live=new Map();
    window.terrain={live:0,uploads:0,max:0,bad:0,depth:0};
    gl.texSubImage2D=function(target,l,x,y,w,h,format,type,data){
      // Count fully faded-in 80K tiles in the actual GPU page table.
      if(w===160&&h===148&&ArrayBuffer.isView(data)){
        let depth=0;
        for(let k=68*160*4;k<data.length;k+=4)if(data[k]&&data[k+1]===255)depth++;
        window.terrain.depth=depth;
      }
      return texSubImage2D.apply(this,arguments);
    };
    gl.texStorage3D=function(target,n,format,w,h,d){
      if(target===this.TEXTURE_2D_ARRAY&&w===516){
        live.set(this.getParameter(this.TEXTURE_BINDING_2D_ARRAY),d);
        window.terrain.live=live.size;
        window.terrain.max=Math.max(window.terrain.max,d);
      }
      return texStorage3D.apply(this,arguments);
    };
    gl.texSubImage3D=function(target,l,x,y,z,w,h,d){
      if(target===this.TEXTURE_2D_ARRAY&&w===516){
        window.terrain.uploads++;
        if(d!==1||h!==516||z>=live.get(this.getParameter(this.TEXTURE_BINDING_2D_ARRAY)))window.terrain.bad++;
      }
      return texSubImage3D.apply(this,arguments);
    };
    gl.deleteTexture=function(t){live.delete(t);window.terrain.live=live.size;return deleteTexture.apply(this,arguments)};
  });
  const wait=t=>page.waitForTimeout(t);
  const press=async(code,ms=1200)=>{await page.keyboard.press(code);await wait(ms)};
  const click=sel=>page.locator(sel)[mobile?'tap':'click']({timeout:15000});
  const stats=()=>page.evaluate(()=>window.terrain);
  const shot=async title=>{
    assert.deepEqual(errors,[]);
    await page.screenshot({path:'test-output/terrain-'+(mobile?'phone-':'')+title+'.png'});
  };
  await mkdir('test-output',{recursive:true});
  await openViewer(page,{timeout:85000,unexpected:errors});
  await page.waitForSelector('#loading.done',{state:'attached',timeout:65000});
  await page.evaluate(()=>{document.querySelector('#restart').click();document.querySelector('#toggle').click()});
  await wait(1250);
  assert.equal(requests.length,0,'Overview must not request surface tiles');
  const cdp=mobile?await page.context().newCDPSession(page):null;
  async function zoom(){
    if(mobile){
      const points=t=>[{id:1,x:195-26*t,y:290},{id:2,x:195+26*t,y:290}];
      const touch=(type,t)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:t?points(t):[]});
      await touch('touchStart',1);
      for(let i=1;i<=9;i++)await touch('touchMove',1+i/2);
      await touch('touchEnd',0);
    }else{
      await page.mouse.move(883,421);
      for(let i=0;i<5;i++){await page.mouse.wheel(0,-266);await wait(70)}
    }
    await wait(1500);
  }
  if(mobile){await click('#scale');await click('#scaleMenu button:nth-child(3)');await wait(750)}
  for(const [name,key] of [['earth','Digit3'],['mars','Digit4']]){
    const prev=(await stats()).uploads;
    await press(key,1450);
    if(name==='earth'){await click('#daySide');await wait(1050)}
    await zoom();
    await page.waitForFunction(n=>window.terrain.uploads>=n+5,prev,{timeout:30000});
    for(let i=0;i<60&&!requests.some(key=>key.startsWith(name+'/16384/'));i++)await wait(200);
    await wait(1200);
    const tiles=requests.filter(x=>x.startsWith(name+'/'));
    const counts=[4096,8192,16384].map(n=>tiles.filter(t=>t.includes('/'+n+'/')).length);
    console.log(name,counts,await stats());
    assert.ok(counts.every(n=>n>0),'Missing a detail level');
    assert.ok(counts[2]<100,'Unexpected whole-globe download');
    assert.equal((await stats()).live,1);
    await shot(name);
    if(name==='earth'){
      const x=mobile?195:883,y=mobile?290:421;
      if(mobile)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
      await page.waitForSelector('#weatherPin:visible',{timeout:10000});
      const pin=await page.locator('#weatherPin').boundingBox();
      const drift=pin&&Math.hypot(pin.x+pin.width/2-x,pin.y+pin.height/2-y);
      console.log('Weather pin drift (px)',drift);
      assert.ok(pin&&drift<1);
      for(let k=0;k<4;k++)await click('#earthIn');
      await page.waitForFunction(()=>document.querySelector('#earthReset').textContent==='64×'&&window.terrain.depth>0,null,{timeout:24000});
      await wait(1150);
      assert.ok(requests.some(s=>s.startsWith('earth/40960/'))&&requests.some(s=>s.startsWith('earth/81920/')));
      assert.ok(await page.isDisabled('#earthIn'));
      assert.equal(await page.getAttribute('#cloudSwitch','aria-pressed'),'true');
      assert.equal(await page.innerText('#cloudStatus'),'云图自动隐藏');
      await shot('earth-80k');
      await click('#toggle');await wait(850);await click('#toggle');
      const locked=await page.locator('#weatherPin').boundingBox();
      assert.ok(locked&&Math.hypot(locked.x-pin.x,locked.y-pin.y)<1,'Selection must follow Earth through zoom and rotation');
      console.log('64x ground lock and 80K layers',await stats());
      await click('#earthReset');await wait(950);
      assert.equal(await page.innerText('#earthReset'),'1×');
      assert.equal(await page.innerText('#cloudStatus'),'离线快照');
    }else{
      assert.equal((await stats()).depth,0);
      assert.ok(await page.isHidden('#earthZoom'));
    }
  }
  await press('KeyV',750);await shot('free');
  await click('#quality');await click('#qualityMenu button:first-child');
  await page.waitForSelector('#quality[data-level="low"]:enabled',{timeout:20000});
  assert.equal((await stats()).live,0);
  await click('#quality');await click('#qualityMenu button:nth-child(4)');
  await page.waitForSelector('#quality[data-level="ultra"]:enabled',{timeout:25000});
  await page.waitForFunction(()=>window.terrain.live===1);
  await press('KeyR',1100);
  await page.waitForFunction(()=>window.terrain.live===0,null,{timeout:20000});
  const result=await stats();
  assert.ok(result.max<=44&&result.bad===0);
  assert.deepEqual(errors,[]);
  console.log('Surface paging, weather pick and eviction OK',result);
}finally{await browser.close()}
