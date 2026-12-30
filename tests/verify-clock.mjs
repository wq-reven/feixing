import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFileSync,mkdirSync} from 'node:fs';
import {openViewer} from './viewer.mjs';
import {bodies,mapKm} from '../src/astronomy/bodies.mjs';
import {loadKernel} from '../src/astronomy/ephemeris.mjs';
import {AU,DAY,J2000,elementsAt,pointAt} from '../src/astronomy/orbits.mjs';

loadKernel(readFileSync('assets/data/de440s.bin').buffer);
mkdirSync('test-output',{recursive:true});
const mobile=process.argv.includes('--mobile');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:780},isMobile:mobile,hasTouch:mobile});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
  const click=async query=>{await page.locator(query)[mobile?'tap':'click']({timeout:11000});await page.waitForTimeout(160)};
  const wait=ms=>page.waitForTimeout(ms);
  const millis=()=>page.evaluate(()=>Date.parse(document.querySelector('time').dateTime));
  const shot=name=>page.screenshot({path:'test-output/astro-'+(mobile?'phone-':'')+name+'.jpg',quality:96});
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements;
    gl.drawElements=function(...args){
      if(window.capture){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const loc=k=>this.getUniformLocation(program,k);
        if(loc('albedo')&&!loc('extent')){
          const read=k=>this.getUniform(program,loc(k));
          const m=read('modelViewMatrix');
          window.capture.push({pos:[...m.slice(12,15)],r:Math.hypot(...m.slice(0,3))*Math.cbrt(read('polar'))});
        }
      }
      return draw.apply(this,args);
    };
  });
  await openViewer(page,{timeout:55000});
  await page.waitForSelector('#loading.done',{state:'attached',timeout:50000});
  const base=new URL(page.url()).origin;
  async function visit(query){
    await page.goto(base+'/?'+query,{timeout:55000});
    await page.waitForSelector('#loading.done',{state:'attached',timeout:50000});await wait(770);
  }
  const checkLive=async()=>{
    assert.equal(await page.innerText('#clockMode'),'此刻');
    assert.equal(await page.innerText('#rate span'),'实时 1×');
    assert.ok(Math.abs(await millis()-Date.now())<1500,'Live clock did not sync');
  };
  await checkLive();
  await click('#fast');
  assert.equal(await page.innerText('#clockMode'),'推演');
  const startFast=await millis();
  await page.keyboard.press('Digit3');await wait(1300);
  const afterFlight=await millis();
  assert.ok(afterFlight-startFast>65000,'Acceleration stopped during a camera transition');
  await click('#slow');
  const resumed=await millis();
  assert.ok(resumed>=afterFlight&&resumed>Date.now()+60000,'Slowing to 1× jumped back to now');
  assert.equal(await page.innerText('#clockMode'),'推演');
  await wait(1170);
  assert.ok(Math.abs((await millis())-resumed-1170)<1100);
  await click('#restart');await checkLive();
  await click('#calendar');
  await page.fill('#when','2027-01-01');await click('#midnight');
  assert.match(await page.innerText('#timeSource'),/DE440s/);
  assert.match(await page.innerText('#phaseName'),/残月.*41.1%/);
  assert.match(await page.innerText('#phaseStats'),/389,795 km.*79.6/);
  assert.match(await page.innerText('#solarSeparation'),/13.9°/);
  await page.selectOption('#zone','0');
  assert.equal(await page.inputValue('#when'),'2026-12-31');
  assert.equal(await page.inputValue('#whenClock'),'16:00:00');
  await page.selectOption('#zone','8');await shot('picker');
  await click('#calendarMenu .primary');await wait(250);
  const start=Date.UTC(2026,11,31,16);
  assert.equal(await millis(),start);
  await click('#rate');await click('#rateMenu button:first-child');
  assert.equal(await millis(),start);
  await click('#toggle');await page.keyboard.press('KeyN');await wait(2000);
  const elapsed=(await millis())-start;
  assert.ok(elapsed>=2000&&elapsed<4000,'Lost real time on camera transition');
  await click('#toggle');const paused=await millis();await wait(1100);
  assert.equal(await millis(),paused);
  await click('#daySide');await wait(840);
  assert.match(await page.innerText('#details dl'),/389,795 km/);
  await shot('moon-phase');
  await click('#calendar');await click('#today');
  await wait(980);
  assert.ok(Math.abs(await millis()-Date.now())<1550);
  assert.equal(await page.innerText('#rate span'),'实时 1×');
  await visit('at=now&view=planets');
  const positions=await page.evaluate(async()=>{
    window.capture=[];window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const disks=window.capture;window.capture=null;
    return {disks,now:Date.parse(document.querySelector('time').dateTime),compression:document.querySelector('#compression').valueAsNumber};
  });
  const {disks,now,compression}=positions;
  assert.ok(Math.abs(now-Date.now())<1650);
  const observed=bodies.map(b=>{
    const body=disks.find(item=>Math.abs(item.r/(mapKm*compression*b.km)-1)<.00001);
    assert.ok(body,b.name+' missing');
    return body.pos;
  });
  const expected=bodies.map((b,i)=>{
    if(!i)return [0,0,0];
    const o=elementsAt(i-1,(now-J2000)/DAY);
    return pointAt(o,o.a*AU);
  });
  const separation=(p,q)=>Math.hypot(...p.map((v,i)=>v-q[i]));
  let worst=0;
  for(let i=0;i<9;i++)for(let j=0;j<i;j++){
    const error=Math.abs(separation(observed[i],observed[j])-separation(expected[i],expected[j]));
    worst=Math.max(worst,error);
  }
  assert.ok(worst<.0001,'Unexpected distances between rendered planets');
  await shot('live-planets');
  await visit('at=20270101&view=pair');assert.equal(await millis(),start);
  assert.ok(await page.isVisible('#solarBearing span'));
  assert.match(await page.innerText('#labels'),/389,795 km.*41.1%/);
  await shot('pair');
  await visit('at=20270101&sky=center');await shot('sky');
  await click('#calendar');await page.fill('#when','1700-01-01');
  assert.match(await page.innerText('#timeSource'),/近似轨道/);
  assert.deepEqual(errors,[]);
  console.log('Clock and 36 rendered distances OK',mobile?'mobile':'desktop','largest scene discrepancy',worst);
}finally{await browser.close()}
