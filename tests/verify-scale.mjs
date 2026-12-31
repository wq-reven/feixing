import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import {openViewer} from './viewer.mjs';
import assert from 'node:assert/strict';
import {bodies,diameterScale} from '../src/astronomy/bodies.mjs';

const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const errors=[];
try{
  await mkdir('test-output',{recursive:true});
  const p=await browser.newPage({viewport:{width:1440,height:860}});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  // Measure the submitted globe transforms, independent of the label and halo sizes.
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype, draw=gl.drawElements;
    gl.drawElements=function(...args){
      if(window.captureScale){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const location=name=>this.getUniformLocation(program,name);
        // The corona also samples the surface map, but carries a halo extent.
        if(location('albedo')&&!location('extent')){
          const read=name=>this.getUniform(program,location(name));
          const model=read('modelViewMatrix'), projection=read('projectionMatrix');
          if(projection[15]!==1)throw Error('Diameter overview must be orthographic');
          const units=Math.hypot(model[0],model[1],model[2]);
          const mean=units*Math.cbrt(read('polar'));
          window.renderedRadii.push(mean*projection[5]*innerHeight/2);
        }
      }
      return draw.apply(this,args);
    };
  });
  await openViewer(p);
  await p.waitForSelector('#loading.done',{state:'attached'});
  assert.equal(await p.innerText('#scale span'),'直径等比','Open the diameter comparison by default');
  await p.click('#toggle');
  await p.waitForTimeout(1000);
  assert.equal(await p.innerText('#scale span'),'直径等比');
  async function check(id){
    await p.click('#'+id);
    await p.waitForTimeout(1350);
    await p.mouse.move(5,5);
    const radii=await p.evaluate(async ()=>{
      window.renderedRadii=[];
      window.captureScale=true;
      window.dispatchEvent(new Event('resize'));
      await new Promise(requestAnimationFrame);
      window.captureScale=false;
      return window.renderedRadii.sort((a,b)=>b-a);
    });
    assert.equal(radii.length,bodies.length);
    const R=Math.max(...radii);
    assert.ok(Number.isFinite(R)&&R>20);
    for(const b of bodies){
      const expected=R*b.km/bodies[0].km;
      assert.ok(radii.some(r=>Math.abs(r-expected)<.0001),b.en+' expected '+expected+' in '+radii.join(','));
    }
    const ratio=R/radii[1];
    console.log(id,'mean diameter ratio',ratio,'solar diameter',2*R,'px');
    assert.ok(Math.abs(ratio-695700/69911)<.02);
    await p.screenshot({path:'test-output/diameter-'+id+'.jpg',quality:94});
  }
  assert.equal(diameterScale*bodies[0].km,9.5);
  await check('galactic');
  await check('heliocentric');
  const names=p.locator('#labels .name');
  assert.ok((await names.nth(0).textContent()).includes('1,391,400 km'));
  assert.ok((await names.nth(5).textContent()).includes('139,822 km'));
  await p.click('#names');await p.waitForTimeout(150);
  assert.equal(await p.locator('.pin:visible').count(),0);
  await p.click('#names');await p.waitForTimeout(150);
  await names.nth(3).click();await p.waitForTimeout(1350);
  assert.equal(await p.innerText('#details h2'),'地球');
  await p.click('#back');await p.waitForTimeout(1350);
  await p.setViewportSize({width:390,height:844});
  await p.waitForTimeout(140);
  await p.click('#galactic');await p.waitForTimeout(1200);
  await p.screenshot({path:'test-output/diameter-mobile.jpg',quality:93});
  assert.equal(await p.locator('#scaleMenu button').count(),3);
  assert.equal(await p.innerText('#scale span'),'直径等比');
  await p.click('#scale');await p.click('#scaleMenu button:first-child');await p.waitForTimeout(1100);
  assert.equal(await p.innerText('#scale span'),'展示比例');
  assert.deepEqual(errors,[]);
  console.log('All scale checks passed');
}finally{await browser.close()}
