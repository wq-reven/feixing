import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {Vector2,Vector3,PerspectiveCamera} from 'three';
import {stellarFlight,localRange} from '../src/core/stellar-flight.mjs';
import {cosmicZoom,LY} from '../src/core/cosmic-zoom.mjs';
import {galacticFrame} from '../src/astronomy/frames.mjs';
import {AU} from '../src/astronomy/orbits.mjs';
import {chromium} from 'playwright-core';
import {openViewer} from './viewer.mjs';
import {Gravity,newChaos,DT} from '../src/three-body/dynamics.mjs';

// The test planet receives the three accelerations but cannot perturb
// the stellar solution. The same steps backwards recover the starting state.
const launch=newChaos(),full=new Gravity(launch),stars=new Gravity({...launch,planet:null});
const start=structuredClone(full.p);
for(let i=0;i<128;i++){full.step();stars.step()}
assert.deepEqual(full.p.slice(0,3),stars.p);
assert.deepEqual(full.v.slice(0,3),stars.v);
for(let i=0;i<128;i++)full.step(-DT);
for(const [i,point] of full.p.entries())assert.ok(Math.hypot(...point.map((v,j)=>v-start[i][j]))<1e-8);

const dir='test-output/proxima';
const catalog=await readFile(new URL('../assets/data/neighbours.bin',import.meta.url));
const proxima=new Vector3(...[0,2,4].map(k=>catalog.readInt16LE(k)*3.26156/375));
const centre=proxima.clone().applyQuaternion(galacticFrame).multiplyScalar(AU*LY);
for(const size of [new Vector2(1280,780),new Vector2(390,844)]){
  const trip=cosmicZoom(),path=stellarFlight(),zero=new Vector3();
  trip.begin(0,{target:zero,x:.5,y:.47,dist:28},new PerspectiveCamera(),1400,size.x,size.y,1,.001);
  trip.seek(4,true);
  let last=Infinity;
  for(let i=0;i<=100;i++){
    const view=trip.frame(size.x,size.y,zero,zero);
    path.aim(view,proxima,i/100,null,size);
    const distance=view.camera.position.distanceTo(centre)/AU;
    assert.ok(distance<last&&Math.abs(distance/path.distance(i/100)-1)<1e-7);
    last=distance;
    if(i===100){
      assert.ok(Math.abs(distance-localRange)<1e-6&&path.logSpan>11);
      const sun=zero.clone().project(view.camera);
      assert.ok(path.sun.visible&&Math.abs(path.sun.x-(1+sun.x)*size.x*.5)<.01);
      assert.ok(Math.abs(path.sun.y-(1-sun.y)*size.y*.5)<.01);
    }
  }
}
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  for(const mobile of [false,true]){
    const viewport=mobile?{width:390,height:844}:{width:1280,height:780};
    const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?1.5:1});
    const prefix=dir+'/'+(mobile?'phone':'desktop');
    const errors=[],assets=new Set(),skyRequests=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,440))});
    page.on('request',r=>{
      const path=new URL(r.url()).pathname;
      if(r.resourceType()!=='script'&&/\/(photosphere|basalt|atmosphere)[.-].*?(webp|jpg)$/.test(path))assets.add(path);
      if(r.resourceType()!=='script'&&/\/(face[0-5]|stars|galactic-center)[.-].*?(webp|bin)$/.test(path))skyRequests.push(path);
    });
    const tap=selector=>page.locator(selector)[mobile?'tap':'click']({timeout:7500});
    const wait=t=>page.waitForTimeout(t);
    const shot=name=>page.screenshot({path:prefix+'-'+name+'.jpg',quality:94});
    const key=k=>page.keyboard.press(k);
    const popup=page.locator('#proximaView');
    const inside=s=>popup.locator(s);
    const act=s=>tap('#proximaView '+s);
    const ready=async()=>{
      await inside('#returnMap').waitFor({timeout:25000});
      await inside('#proximaFlight').waitFor({state:'hidden'});
      await inside('#eraTitle').filter({hasText:/乱纪元|恒纪元/}).waitFor();
      await wait(520);
      assert.deepEqual(errors,[]);
      assert.equal(await page.locator('canvas').count(),1,'reuse the main WebGL canvas');
      assert.equal(await page.locator('iframe').count(),0);
      assert.equal(assets.size,3,'only the three new images');
      assert.ok(await inside('#sunTarget').isVisible());
      assert.equal(await inside('#speed span').innerText(),await page.locator('#rate span').textContent());
      assert.equal(await inside('#speeds button').count(),13);
      assert.ok(await inside('#trueScale svg').isVisible()||await inside('#trueScale span').isVisible());
      const box=await inside('#returnMap').boundingBox(),tools=await inside('nav').boundingBox();
      assert.ok(box.x+box.width<=tools.x+1,'header controls must not overlap');
      assert.ok(await page.evaluate(()=>document.querySelector('#sky').getContext('webgl2').getError()===0));
    };
    const back=async()=>{
      await popup.waitFor({state:'hidden'});
      await page.locator('[data-pin=star0] button').waitFor();
      assert.equal(await page.getAttribute('#tripControls','data-stage'),'nearby');
      assert.equal(await page.locator('.proximaMount').count(),0);
      assert.ok(await page.isHidden('.tripScale'));
    };
    await openViewer(page,{timeout:65000});
    await page.waitForSelector('#loading.done',{state:'attached',timeout:40000});
    assert.equal(assets.size,0,'no additional textures on the homepage');
    const initialSky=skyRequests.slice();
    assert.equal(initialSky.filter(s=>s.includes('/face')).length,6);
    const base=page.url();
    await tap('#focus');await tap('#exploreTab');await tap('[data-mode=proxima]');
    await ready();
    assert.equal(await inside('#eraToggle').getAttribute('aria-expanded'),String(!mobile));
    await shot('system');
    assert.equal(await inside('#speed span').innerText(),'实时 1×');
    await act('#speed');await act('[data-rate="3"]');
    assert.equal(await page.locator('#rate span').textContent(),'3 天 / 秒');
    const age=await inside('#eraAge').textContent();
    await page.waitForFunction(a=>document.querySelector('.proximaMount').shadowRoot.querySelector('#eraAge').textContent!==a,age,{timeout:6000});
    await act('#eraToggle');assert.equal(await inside('#eraToggle').getAttribute('aria-expanded'),String(mobile));
    await act('#eraToggle');
    await act('#play');await wait(200);
    assert.equal(await inside('#play').getAttribute('aria-label'),'继续');
    const held=await inside('#eraAge').textContent();
    await wait(360);assert.equal(await inside('#eraAge').textContent(),held);
    const heldClock=await page.textContent('#clock');
    await act('#faster');
    assert.equal(await inside('[data-rate="30"]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.textContent('#clock'),heldClock);
    assert.ok((await inside('#status span').textContent()).includes(heldClock));
    await act('#trueScale');assert.equal(await inside('#trueScale').getAttribute('aria-pressed'),'true');
    await key('KeyS');assert.equal(await inside('#trueScale').getAttribute('aria-pressed'),'false');
    await key('KeyL');assert.equal(await inside('#labels').getAttribute('aria-pressed'),'false');
    assert.equal(await page.getAttribute('#names','aria-pressed'),'true');
    await key('KeyL');await key('KeyT');assert.equal(await inside('#trails').getAttribute('aria-pressed'),'false');
    await key('KeyT');await act('#info');assert.ok(await inside('#note').isVisible());
    await key('Escape');await inside('#note').waitFor({state:'hidden'});
    await key('Digit2');await wait(1200);
    assert.match(await inside('#detail h2').innerText(),/恒星 B/);
    await act('#world');await wait(1550);
    assert.match(await inside('#detail h2').innerText(),/三体行星/);
    await shot('planet');
    await key('Escape');assert.ok(await popup.isVisible());
    await key('KeyR');await key('Shift+KeyR');await wait(120);
    await act('#returnMap');await back();await shot('entry');
    assert.equal(await page.innerText('#clockMode'),'暂停');
    assert.equal(await page.textContent('#clock'),heldClock);
    const before=await page.getAttribute('#tripStops','style');
    if(mobile)await tap('[data-pin=star0] button');
    else{
      const point=await page.locator('[data-pin=star0]').evaluate(el=>{
        const box=el.getBoundingClientRect();return {x:box.x,y:box.y};
      });
      await page.mouse.click(point.x,point.y);
    }
    await ready();
    await key('Escape');await back();
    assert.equal(await page.getAttribute('#tripStops','style'),before);
    assert.equal(await page.innerText('#clockMode'),'暂停');
    // A tour in motion should hold at the entry frame while the other
    // system is running, then continue on its original camera path.
    await tap('#tripPlay');
    await page.waitForFunction(style=>document.querySelector('#tripStops').getAttribute('style')!==style,before);
    const entering=await page.evaluate(()=>{
      document.querySelector('[data-pin=star0] button').click();
      return document.querySelector('#tripStops').getAttribute('style');
    });
    await ready();
    assert.equal(await page.getAttribute('#tripStops','style'),entering);
    await act('#returnMap');
    await page.waitForFunction(style=>document.querySelector('#tripStops').getAttribute('style')!==style,entering);
    assert.match(await page.getAttribute('#tripPlay','aria-label'),/暂停/);
    assert.deepEqual(skyRequests,initialSky,'repeat visits must reuse all sky assets');
    await key('KeyR');await wait(800);
    assert.ok(await page.isVisible('#tripControls')&&await page.isHidden('#tripTitle'));
    await page.goto(new URL('?explore=proxima',base).href,{timeout:60000});
    await ready();
    if(mobile){
      await page.setViewportSize({width:844,height:390});await wait(650);
      await shot('landscape');
      await page.setViewportSize(viewport);await wait(350);
    }
    await act('#returnMap');await back();
    // Approach from the projected HYG point, stop on the way in, and
    // withdraw using the same device. Neither direction requires a click.
    const aim=await page.locator('[data-pin=star0]').evaluate(el=>{
      const {x,y}=el.getBoundingClientRect();return {x,y};
    });
    const cdp=mobile?await page.context().newCDPSession(page):null;
    async function pinch(a,b,centre){
      const {x,y}=centre;
      const touch=(type,r)=>cdp.send('Input.dispatchTouchEvent',{type,
        touchPoints:r?[-1,1].map((dir,id)=>({id,x,y:y+dir*r})):[]});
      await touch('touchStart',a);
      for(let i=1;i<=10;i++){
        await touch('touchMove',a+(b-a)*i/10);await wait(28);
      }
      await touch('touchEnd',0);
    }
    if(mobile)await pinch(35,138,aim);
    else{
      await page.mouse.move(aim.x,aim.y);
      for(let i=0;i<4;i++)await page.mouse.wheel(0,-300);
    }
    await popup.locator('.proximaMount').waitFor({state:'attached',timeout:12000});
    await wait(900);
    assert.ok(await inside('#proximaFlight').isVisible(),'zoom must hold at an intermediate distance');
    assert.equal(await popup.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    assert.equal(await page.getAttribute('#tripStops','style'),before);
    await shot('resolving');
    const middle={x:viewport.width*.5,y:viewport.height*.52};
    if(mobile)for(let j=0;j<3;j++)await pinch(36,146,middle);
    else for(let i=0;i<9;i++)await page.mouse.wheel(0,-320);
    await ready();
    if(mobile)for(let j=0;j<4;j++)await pinch(140,40,middle);
    else{
      await page.mouse.move(middle.x,middle.y);
      for(let i=0;i<14;i++){await page.mouse.wheel(0,320);await wait(60)}
    }
    await back();await wait(950);
    const resumed=await page.getAttribute('#tripStops','style');
    if(mobile)await pinch(94,54,middle);
    else await page.mouse.wheel(0,280);
    await page.waitForFunction(s=>document.querySelector('#tripStops').getAttribute('style')!==s,resumed);
    assert.ok(await popup.isHidden());
    await page.goto(new URL('?explore=proxima',base).href,{timeout:60000});
    await ready();
    const sun=inside('#sunTarget');
    assert.ok(!await sun.evaluate(el=>el.classList.contains('edge')));
    const target=await sun.evaluate(el=>{
      const r=el.querySelector('i').getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    });
    if(mobile){
      await pinch(34,125,target);
      for(let j=0;j<2;j++)await pinch(34,134,middle);
      await cdp.detach();
    }else{
      await page.mouse.move(target.x,target.y);
      for(let i=0;i<11;i++){await page.mouse.wheel(0,-320);await wait(55)}
    }
    await popup.waitFor({state:'hidden',timeout:18000});
    assert.equal(await page.getAttribute('#tripControls','data-stage'),'solar');
    assert.equal(await page.innerText('#clockMode'),'此刻');
    await shot('home-end');
    assert.deepEqual(errors,[]);
    console.log(mobile?'Mobile viewport':'Desktop','Proxima OK');
    await page.context().close();
  }
}finally{await browser.close()}
