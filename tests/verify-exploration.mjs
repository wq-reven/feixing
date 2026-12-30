import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {openViewer,referenceDate} from './viewer.mjs';
import {PLUTO,BELT,MOON} from '../src/astronomy/bodies.mjs';
import {elementsAt} from '../src/astronomy/orbits.mjs';
import {ringAngle} from '../src/planets/rings.mjs';

assert.equal(BELT,PLUTO+1);
assert.equal(MOON,BELT+1);
const pluto=elementsAt(PLUTO-1,0);
assert.ok(pluto.a>39&&pluto.a<40&&pluto.e>.24&&pluto.e<.26);
assert.ok(ringAngle(.01,1.3)>ringAngle(.01,2.2));

const mobile=process.argv.includes('--mobile');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const width=mobile?390:1280,height=mobile?844:780;
  const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
  const wait=ms=>page.waitForTimeout(ms);
  const key=async(code,ms=210)=>{await page.keyboard.press(code);await wait(ms)};
  const click=async selector=>{
    await page.locator(selector)[mobile?'tap':'click']({timeout:7500});
    await wait(150);
  };
  const shot=async name=>{
    await wait(250);
    await page.screenshot({path:'test-output/explore-'+(mobile?'mobile-':'')+name+'.jpg',quality:93});
    assert.deepEqual(errors,[]);
  };
  await mkdir('test-output',{recursive:true});
  await page.addInitScript(()=>{
    // Inspect the actual program uniforms and draws. A working HTML overlay
    // alone cannot prove that the scene moves or that the GPU received ice.
    const gl=WebGL2RenderingContext.prototype;
    for(const kind of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const draw=gl[kind];
      gl[kind]=function(...args){
        const probe=window.probe;
        if(probe){
          const program=this.getParameter(this.CURRENT_PROGRAM);
          const val=name=>{
            const loc=this.getUniformLocation(program,name);
            return loc===null?null:this.getUniform(program,loc);
          };
          if(kind.endsWith('Instanced')&&val('ringTime')!==null)probe.ice=args.at(-1);
          if(kind==='drawArrays'&&args[0]===this.POINTS&&args[2]===15800)probe.kuiper=true;
          if(kind==='drawElements'){
            const phase=val('stormPhase');
            if(phase!==null){probe.phase=phase;probe.study=val('stormStudy')}
            if(val('ringmap')!==null&&val('spin')===null){
              probe.ring=[...val('modelViewMatrix'),...val('projectionMatrix')];
              probe.eye=[...val('eye')];
            }
            if(val('spin')!==null&&this.getAttachedShaders(program).some(s=>this.getShaderSource(s).includes('#define PLUTO 1'))){
              probe.pluto=[...val('modelViewMatrix'),...val('projectionMatrix')];
            }
            if(val('night')!==null||phase!==null){
              probe.matrix=[...val('viewMatrix')||val('modelViewMatrix')||[],...val('projectionMatrix')||[]];
            }
          }
        }
        return draw.apply(this,args);
      };
    }
  });
  const probe=()=>page.evaluate(async()=>{
    window.probe={};window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
    const result=window.probe;window.probe=null;
    result.error=document.querySelector('#sky').getContext('webgl2').getError();
    return result;
  });
  const active=async mode=>{
    assert.equal(await page.getAttribute('#experience','data-mode'),mode);
    assert.ok(await page.isHidden('header'));
  };
  const drag=async (selector,dx,dy)=>{
    const box=await page.locator(selector).boundingBox();
    const x=box.x+box.width*.5,y=box.y+box.height*.5;
    if(mobile){
      const session=await page.context().newCDPSession(page);
      for(const type of ['touchStart','touchMove','touchEnd']){
        const touchPoints=type==='touchEnd'?[]:type==='touchStart'?[{x,y}]:[{x:x+dx,y:y+dy}];
        await session.send('Input.dispatchTouchEvent',{type,touchPoints});
        await wait(type==='touchMove'?350:45);
      }
      await session.detach();
    }else{
      await page.mouse.move(x,y);await page.mouse.down();
      await page.mouse.move(x+dx,y+dy,{steps:5});await page.mouse.up();
    }
    await wait(175);
  };
  async function wheel(x,y,dy,n){
    await page.mouse.move(x,y);
    for(let i=0;i<n;i++){await page.mouse.wheel(0,dy);await wait(95)}
    await wait(730);
  }
  async function pinch(x,y,a,b){
    const s=await page.context().newCDPSession(page);
    const send=(type,d)=>s.send('Input.dispatchTouchEvent',{type,
      touchPoints:d?[-1,1].map((sign,id)=>({x:x+sign*d,y,id})):[]});
    await send('touchStart',a);
    for(let i=1;i<=7;i++){await send('touchMove',a+(b-a)*i/7);await wait(28)}
    await send('touchEnd',0);await s.detach();await wait(350);
  }
  await openViewer(page,{timeout:65000});
  await page.waitForSelector('#loading.done',{state:'attached',timeout:50000});
  await referenceDate(page);
  await wait(1220);
  if(!mobile){
    await wheel(640,390,370,2);
    const pluto=page.locator('[aria-label="近看冥王星"]');
    const box=await pluto.boundingBox();assert.ok(box);
    await wheel(box.x+box.width/2,box.y+box.height/2,-370,3);
    assert.ok((await probe()).pluto,'Pluto was culled while zooming in on the heliocentric map');
    assert.ok(await pluto.isVisible());
    await shot('pluto-on-map');
  }
  await key('KeyK',1200);assert.ok((await probe()).kuiper);
  assert.equal(await page.innerText('#focus span'),'柯伊伯带');
  await shot('outer');
  await key('KeyP',1250);assert.equal(await page.innerText('#details h2'),'冥王星');
  await shot('pluto');
  const wide=await probe();
  if(mobile)await pinch(25,300,9,23);
  else await wheel(135,440,-330,5);
  const near=await probe();
  assert.ok(near.pluto&&Math.abs(near.pluto[14])<Math.abs(wide.pluto[14])*.58,'Pluto failed to zoom');
  assert.ok(Math.abs(near.pluto[12]/near.pluto[14])<.1,'Pluto moved out of frame');
  await shot('pluto-close');
  await key('Digit9',320);assert.equal(await page.innerText('#focus span'),'小行星带');
  await key('KeyN',510);assert.equal(await page.innerText('#details h2'),'月球');
  await key('Digit5',1250);
  await click('#specialStudy');await wait(920);
  const storm=await probe();
  assert.equal(storm.study,true);
  await shot('jupiter');
  await click('#toggle');await wait(730);await click('#toggle');
  const live=await probe();
  assert.ok(live.phase!==storm.phase&&live.study);
  await wait(340);assert.equal((await probe()).phase,live.phase);
  await key('Digit6',1280);
  assert.ok(await page.isHidden('#specialStudy'));
  assert.equal(await page.locator('#siteList,#walkPad,#liftPad,#centreRing').count(),0);
  await key('KeyY');await key('KeyU');assert.ok(await page.isHidden('#experience'));
  const start=await probe();
  assert.ok(start.ring&&!start.ice);
  if(mobile){
    for(let i=0;i<3;i++)await pinch(305,241,12,62);
    // Allow the final eased pinch to settle before comparing exact matrices.
    await wait(520);
  }else await wheel(1018,265,-343,10);
  const ice=await probe();assert.equal(ice.ice,mobile?1550:3200);
  assert.ok(Math.abs(ice.eye[1])<.1,'Eye did not approach the ring plane');
  assert.ok(await page.isHidden('#experience'));
  await shot('rings');
  await drag('#sky',48,-30);
  const rotated=await probe();assert.notDeepEqual(rotated.ring,ice.ring);
  await key('BracketLeft',650);
  assert.deepEqual((await probe()).ring,ice.ring,'Zoom history did not recover the ring camera');
  if(mobile){
    for(let i=0;i<3;i++)await pinch(305,241,62,12);
    await wait(550);
  }else await wheel(1018,265,343,10);
  const back=await probe();
  assert.ok(!back.ice);
  assert.deepEqual(back.ring,start.ring,'Reverse zoom did not restore the framing');
  assert.equal(await page.innerText('#details h2'),'土星');
  assert.equal(await page.getAttribute('#toggle','aria-label'),'继续');
  if(!mobile){
    await key('KeyV');await wheel(1018,265,-343,15);
    assert.ok((await probe()).ice,'Free flight could not reach the ring');
    await key('KeyV');
  }
  await key('Digit3',1350);await click('#fast');await wait(450);
  const rate=await page.innerText('#rate span');
  const original=await probe();assert.equal(original.matrix.length,32);
  await click('#focus');await click('#exploreTab');await shot('menu');
  assert.deepEqual(await page.locator('#exploreList button').allTextContents(),[
    '穿行至可观测宇宙Z','银心黑洞 · 人马座 A*','比邻星 · 三体模拟','电影运镜T','沉浸模式I','跟随大红斑J'
  ]);
  await click('#exploreList [data-mode=cinema]');await wait(880);await active('cinema');
  await shot('tour');
  await key('Space');const progress=()=>page.locator('#shotProgress i').evaluate(e=>e.style.transform);
  const before=await progress();await wait(380);assert.equal(await progress(),before);
  for(let i=1;i<=8;i++){
    assert.match(await page.innerText('#modeCaption span'),new RegExp('0'+i+' / 08'));
    if(i===6)assert.ok((await probe()).ice>0);
    await key('ArrowRight',190);
  }
  await key('ArrowLeft');assert.match(await page.innerText('#modeCaption strong'),/冥王星/);
  await key('Space',420);await key('Escape',500);
  assert.deepEqual((await probe()).matrix,original.matrix);
  assert.equal(await page.innerText('#rate span'),rate);
  assert.equal(await page.getAttribute('#toggle','aria-label'),'继续');
  await key('KeyI',2960);await active('immersive');
  assert.ok(await page.locator('#experience').evaluate(e=>e.classList.contains('quiet')));
  if(mobile)await page.touchscreen.tap(20,300);else await page.mouse.move(5,50);
  await click('#leaveMode');assert.ok(await page.isVisible('header'));
  await key('KeyV');await key('KeyT');await key('Escape');
  assert.equal(await page.getAttribute('#fly','aria-pressed'),'true');
  await key('KeyV');assert.equal(await page.getAttribute('#fly','aria-pressed'),'false');
  assert.equal((await probe()).error,0);
  assert.deepEqual(errors,[]);
  console.log('Exploration OK',mobile?'mobile':'desktop',ice.ice,'ice instances');
}finally{await browser.close()}
