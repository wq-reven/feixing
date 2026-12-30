import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import {openViewer} from './viewer.mjs';
const mobile=process.argv.includes('--mobile'),all=process.argv.includes('--all');
const prefix='test-output/'+(mobile?'phone-':'')+'solar-';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
const errors=[];
try{
  const width=mobile?390:1440,height=mobile?844:860;
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile});
  const wait=ms=>p.waitForTimeout(ms);
  const click=id=>p.locator('#'+id)[mobile?'tap':'click']({timeout:8000});
  p.on('pageerror',x=>errors.push(x.message.slice(0,400)));
  p.on('console',x=>{if(x.type()==='error'||x.text().includes('无法加载细节贴图'))errors.push(x.text().slice(0,1100))});
  if(all)await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,{texStorage2D,drawElements}=gl;
    window.solarStorage=[];
    gl.texStorage2D=function(target,levels,format,w,h){
      if(target===this.TEXTURE_2D)solarStorage.push([w,h,format===this.R8]);
      return texStorage2D.apply(this,arguments);
    };
    // Read the actual lens and clock only when requested, never every frame.
    gl.drawElements=function(){
      if(window.readSun){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const loc=name=>this.getUniformLocation(program,name);
        if(loc('solarPixels')&&loc('umbra')){
          const read=name=>this.getUniform(program,loc(name));
          const m=read('projectionMatrix'),v=read('modelViewMatrix'),r=Math.hypot(...v.slice(0,3));
          window.disk={x:(1-m[8])*innerWidth/2,y:(1+m[9])*innerHeight/2,
            radius:m[5]*innerHeight*.5*r/Math.sqrt(v[14]**2-r*r),
            seconds:read('clockSec'),visible:read('photosphere')};
        }
      }
      return drawElements.apply(this,arguments);
    };
  });
  const disk=()=>p.evaluate(async()=>{
    window.disk=null;window.readSun=true;
    window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    window.readSun=false;return window.disk;
  });
  await mkdir('test-output',{recursive:true});
  await openViewer(p,{unexpected:errors});
  await p.waitForSelector('#loading.done',{state:'attached',timeout:20000});
  await click('toggle');
  await click('restart');await click('toggle');await wait(900);
  const snap=async (view,ms)=>{
    await p.mouse.move(4,4);
    await p.evaluate(()=>document.activeElement?.blur());
    await wait(ms);
    assert.deepEqual(errors,[]);
    await p.screenshot({path:prefix+view+'.jpg',type:'jpeg',quality:97,timeout:15000});
    console.log(view);
  };
  if(all)await snap('overview',180);
  await p.keyboard.press('Digit0');await snap('active',1330);
  assert.equal(await p.locator('#rate span').textContent(),'实时 1×');
  if(all){
    await p.waitForFunction(()=>solarStorage.some(([w,h,r])=>w===2048&&h===400&&r));
    const maps=await p.evaluate(()=>solarStorage);
    assert.ok(maps.some(([w,h,r])=>w===768&&h===768&&r),'Convection should use R8');
    assert.ok(!maps.some(([w,h])=>w===3600&&h===1800),'Unneeded spot map uploaded in activity mode');
  }
  await click('alternate');await snap('visible',930);
  assert.equal(await p.locator('#alternate').getAttribute('aria-pressed'),'true');
  await click('normal');await wait(950);
  const x=width*.61,y=height*(mobile?.36:.49);
  const drag=async (dx,dy)=>{
    await p.mouse.move(x,y);await p.mouse.down();
    await p.mouse.move(x+dx,y+dy,{steps:8});await p.mouse.up();
  };
  await drag(-width*.188,-height*.041);
  await snap('side',370);
  if(all){
    await p.waitForFunction(()=>solarStorage.some(([w,h,r])=>w===3600&&h===1800&&r));
    await p.mouse.move(x,y);await p.mouse.wheel(0,-625);
    await snap('close',1190);
    await drag(-width*.05,height*.37);
    await snap('pole',360);
    await p.keyboard.press('Digit0');await wait(950);
    const a=await disk();
    assert.ok(a?.radius>150);
    // Target the coronal loop, deliberately outside the opaque disk.
    const sx=Math.round(a.x+a.radius*.91),sy=Math.round(a.y+a.radius*.54);
    await p.mouse.move(sx,sy);
    for(let j=0;j<7;j++)await p.mouse.wheel(0,-350);
    await snap('prominence',1150);
    const b=await disk();
    assert.ok(Math.abs(b.radius/a.radius-16)<.001,'Sun magnification');
    assert.ok(Math.hypot(b.x-sx-16*(a.x-sx),b.y-sy-16*(a.y-sy))<.1,'Solar cursor drift');
    assert.equal(b.seconds,a.seconds,'Plasma evolved while paused');
    await click('alternate');await wait(330);
    const c=await disk();
    assert.equal(c.visible,1);
    assert.deepEqual([c.x,c.y,c.radius],[b.x,b.y,b.radius],'Layer switch moved the camera');
    await click('normal');
    // Return at the same point, then inspect photospheric cells and spots.
    await p.mouse.move(sx,sy);
    for(let j=0;j<7;j++)await p.mouse.wheel(0,Math.log(16)/(.00124*7));
    await wait(1160);
    const d=await disk();
    assert.ok(Math.hypot(d.x-a.x,d.y-a.y,d.radius-a.radius)<.2,'Reverse zoom drift');
    await p.mouse.move(a.x-a.radius*.04,a.y-a.radius*.16);
    for(let j=0;j<7;j++)await p.mouse.wheel(0,-350);
    await click('alternate');await snap('granulation',1200);
    await click('normal');
    await click('toggle');await wait(420);await click('toggle');
    assert.ok((await disk()).seconds>a.seconds,'Plasma clock did not resume');
    await p.keyboard.press('Digit3');await wait(1280);
    await click('backlight');await snap('earth',920);
    await p.keyboard.press('Digit1');await wait(1280);
    await click('backlight');await snap('mercury',920);
    await click('rate');await p.locator('#rateMenu').getByText('1 天 / 秒',{exact:true}).click();
    await p.keyboard.press('Digit0');await wait(1270);
    assert.equal(await p.locator('#rate span').textContent(),'1 天 / 秒');
    await click('toggle');await snap('playing',500);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
