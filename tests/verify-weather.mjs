import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import {openViewer} from './viewer.mjs';
import assert from 'node:assert/strict';

const online=process.argv.includes('--live'),small=process.argv.includes('--mobile');
const width=small?390:1440,height=small?844:860;
const prefix='test-output/weather-'+(online?'live-':'offline-')+(small?'phone-':'');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const context=await browser.newContext({viewport:{width,height},isMobile:small,hasTouch:small,deviceScaleFactor:small?2:1});
  const p=await context.newPage(),errors=[],requests=[];
  // Observe the value actually passed to the Earth shader, including the
  // frames between button presses. A UI label alone cannot prove a fade.
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype;
    const {getUniformLocation,uniform1f}=gl,locations=new WeakSet();
    window.cloudLevels=[];
    gl.getUniformLocation=function(program,name){
      const loc=getUniformLocation.apply(this,arguments);
      if(loc&&name==='cloudOpacity')locations.add(loc);
      return loc;
    };
    gl.uniform1f=function(loc,value){
      if(locations.has(loc))window.cloudLevels.push(value);
      return uniform1f.apply(this,arguments);
    };
  });
  const wait=t=>p.waitForTimeout(t);
  const click=id=>p.locator('#'+id)[small?'tap':'click']({timeout:8000});
  const text=id=>p.locator('#'+id).innerText();
  const move=(x,y)=>small?p.touchscreen.tap(x,y):p.mouse.click(x,y);
  await mkdir('test-output',{recursive:true});
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,240))});
  p.on('pageerror',e=>errors.push(e.message.slice(0,240)));
  p.on('request',r=>{if(r.url().startsWith('https:'))requests.push(new URL(r.url()))});
  async function snap(name){
    await p.mouse.move(4,4);
    await p.evaluate(()=>document.activeElement?.blur());
    await wait(200);
    assert.deepEqual(errors,[]);
    await p.screenshot({path:prefix+name+'.jpg',quality:96});
  }
  await openViewer(p,{live:online});
  await p.waitForSelector('#loading.done',{state:'attached',timeout:25000});
  await click('toggle');await click('restart');await click('toggle');await wait(1050);
  await p.keyboard.press('Digit3');await wait(1300);
  assert.ok(await p.isVisible('#weatherBar'));
  await click('daySide');await wait(1060);
  assert.equal(await p.locator('#daySide').getAttribute('aria-pressed'),'true');
  if(online){
    await p.locator('#cloudInfo[data-current="true"]').waitFor({timeout:62000});
    assert.ok(!requests.some(a=>a.hostname==='api.open-meteo.com'));
  }else assert.equal(await text('cloudStatus'),'离线快照');
  const time=await p.getAttribute('#cloudStamp','data-observed');
  assert.ok(Number.isFinite(Date.parse(time)));
  console.log('Frame',time,await text('cloudStatus'));
  await snap('day');
  const x=Math.round(width*(small?.5:.613)),y=Math.round(height*(small?.35:.489));
  const patch={x:x-89,y:y-80,width:178,height:160};
  const image=()=>p.screenshot({clip:patch});
  const on=await image();
  if(small)await click('cloudSwitch');else await p.keyboard.press('KeyC');
  await wait(240);
  assert.equal(await p.getAttribute('#cloudSwitch','aria-pressed'),'false');
  const off=await image();
  assert.ok(!on.equals(off),'The clouds must visibly toggle on a paused globe');
  await click('cloudSwitch');await wait(240);
  assert.equal(await p.getAttribute('#cloudSwitch','aria-pressed'),'true');
  await move(x,y);await wait(190);
  const point=await p.locator('#weatherPin').boundingBox();
  assert.ok(point&&Math.hypot(point.x+point.width/2-x,point.y+point.height/2-y)<2,'Pin should stay on the selected coordinates');
  if(online){
    await p.locator('#conditions').waitFor({timeout:20000});
    assert.match(await text('airTemp'),/°C$/);
    assert.match(await text('cover'),/%$/);
    assert.match(await text('wind'),/m\/s$/);
    console.log('Report',(await text('pointWeather')).replaceAll('\n',' '));
  }else assert.match(await text('weatherNote'),/离线/);
  await snap('point');
  await click('toggle');await wait(490);await click('toggle');
  const later=await p.locator('#weatherPin').boundingBox();
  assert.ok(!later||Math.hypot(later.x-point.x,later.y-point.y)>3,'The marker must rotate with the globe');
  assert.equal(await p.getAttribute('#cloudStamp','data-observed'),time);
  await click('clearWeather');
  assert.ok(!await p.isVisible('#weatherPin'));
  assert.ok(await p.isVisible('#details dl'));
  if(online){
    await context.setOffline(true);
    await p.waitForFunction(()=>document.querySelector('#cloudStatus').textContent==='离线快照');
    await move(x,y);await wait(180);
    assert.match(await text('weatherNote'),/离线/);
    await click('clearWeather');
  }else assert.deepEqual(requests,[]);
  await click('daySide');await wait(1100);
  const atLevel=(label,opacity)=>p.waitForFunction(([label,opacity])=>
    document.querySelector('#earthReset').textContent===label&&window.cloudLevels.at(-1)===opacity,
    [label,opacity],{timeout:12000});
  for(let i=0;i<2;i++)await click('earthIn');
  await atLevel('4×',1);
  await click('earthIn');await atLevel('8×',0);
  assert.equal(await text('cloudStatus'),'云图自动隐藏');
  assert.equal(await p.getAttribute('#cloudSwitch','aria-pressed'),'true');
  assert.equal(await p.getAttribute('#cloudStamp','data-observed'),time);
  await wait(900);await snap('close');
  await click('earthOut');await atLevel('4×',1);
  assert.equal(await text('cloudStatus'),'离线快照');
  const levels=await p.evaluate(()=>window.cloudLevels);
  const middle=levels.indexOf(0),partial=a=>a.some(x=>x>0&&x<1);
  assert.ok(partial(levels.slice(0,middle))&&partial(levels.slice(middle)),'Both zoom directions must fade smoothly');
  await click('earthIn');await atLevel('8×',0);
  await click('cloudSwitch');await click('earthReset');await atLevel('1×',1);
  assert.equal(await text('cloudStatus'),'云图已隐藏');
  assert.equal(await p.getAttribute('#cloudSwitch','aria-pressed'),'false');
  await click('cloudSwitch');await wait(480);
  assert.equal(await text('cloudStatus'),'离线快照');
  await click('earthIn');await click('earthIn');await click('earthIn');await click('earthIn');
  await atLevel('16×',0);await wait(400);
  await p.keyboard.press('KeyV');await wait(800);
  assert.equal(await p.evaluate(()=>window.cloudLevels.at(-1)),0,'Free flight must retain the close-up fade');
  await p.keyboard.press('Digit3');await wait(1350);
  await atLevel('1×',1);
  console.log('Cloud fade, zoom-out, manual setting and free flight passed');
  await click('alternate');await wait(930);await snap('night');
  await click('backlight');await wait(930);await snap('backlight');
  await p.keyboard.press('Digit4');await wait(1330);
  assert.ok(!await p.isVisible('#weatherBar'));
  assert.ok(!await p.isVisible('#daySide'));
  assert.deepEqual(errors,[]);
  console.log('Weather checks passed');
}finally{await browser.close()}
