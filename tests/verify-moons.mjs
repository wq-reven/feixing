import {chromium} from 'playwright-core';
import {openViewer} from './viewer.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {spinPhase,bodies} from '../src/astronomy/bodies.mjs';
import {pointAt} from '../src/astronomy/orbits.mjs';
import {satelliteOrbit,satellites,satelliteDimensions} from '../src/astronomy/satellites.mjs';
const mobile=process.argv.includes('--mobile'),prefix=mobile?'phone-':'';
const all=process.argv.includes('--all');
assert.equal(satellites.length,21);
for(const m of satellites){
  const host=bodies[m.parent];
  const b={...host,equator:host.km/Math.cbrt(host.flat||1)};
  for(const mode of [0,1]){
    const dims=satelliteDimensions(m,b,mode);
    assert.ok(dims.axis*(1-m.e)-dims.radius>(m.parent===6?2.34:m.parent===7?2.02:1));
    assert.equal(dims.axis,m.parent===3&&mode===1?5.5:m.displayAxis);
    const o=satelliteOrbit(m,15237);
    assert.ok(Math.abs(Math.hypot(...pointAt(o,1))-(1-m.e*Math.cos(o.E)))<1e-9);
    const p=pointAt(satelliteOrbit(m,m.period),1);
    const p0=pointAt(satelliteOrbit(m,0),1);
    if(m.parent!==3)assert.ok(Math.hypot(...p.map((x,i)=>x-p0[i]))<1e-9);
  }
}
for(const b of bodies){
  assert.ok(Math.abs(spinPhase(b,b.day/4)-.25)<1e-9);
  assert.ok(Math.abs(spinPhase(b,b.day))<1e-9);
}
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const issues=[];
try{
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:860},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
  const wait=t=>page.waitForTimeout(t);
  const click=id=>page.locator('#'+id)[mobile?'tap':'click']({timeout:5000});
  page.on('pageerror',err=>issues.push(err.message.slice(0,350)));
  page.on('console',m=>{if(m.type()==='error'){if(!issues.length)console.log(m.text().slice(-1750));issues.push(m.text().slice(0,160))}});
  await mkdir('test-output',{recursive:true});
  async function snap(name,delay=1000){
    await page.mouse.move(3,3);
    await wait(delay);
    const visible=await page.locator('.sat-tag:visible > span').allTextContents();
    console.log(name,await page.locator('#rate span').textContent(),visible.join(' '));
    await page.screenshot({path:'test-output/'+prefix+name+'.jpg',quality:95,timeout:18000});
    return visible;
  }
  await openViewer(page);
  await page.waitForSelector('#loading.done',{state:'attached',timeout:22000});
  await click('toggle');
  await click('restart');await click('toggle');await wait(800);
  for(const n of (all?[3,5,6,4,7,8]:[3,5,6])){
    await page.keyboard.press('Digit'+n);
    await snap('planet-'+n,1270);
    assert.equal(await page.locator('#rate span').textContent(),'实时 1×');
    await click('satView');
    const shown=await snap('system-'+n);
    assert.ok(shown.length>0,'Expected moon labels for planet '+n);
    await click('names');await wait(120);
    assert.equal(await page.locator('.sat-tag:visible').count(),0);
    await click('names');
    await click('orbits');await wait(80);
    assert.equal(await page.locator('#orbits').getAttribute('aria-pressed'),'false');
  }
  await click('back');await wait(1240);
  assert.equal(await page.locator('#rate span').textContent(),'实时 1×');
  await click('scale');await page.locator('#scaleMenu button:nth-child(2)').click();
  await wait(810);
  await page.keyboard.press('Digit3');await wait(1350);
  await click('satView');await snap('diameter-earth');
  assert.deepEqual(issues,[]);
  console.log('Moon checks passed');
}finally{await browser.close()}
