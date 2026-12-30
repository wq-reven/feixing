import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {openViewer} from './viewer.mjs';
import {satellites} from '../src/astronomy/satellites.mjs';
import {MOON} from '../src/astronomy/bodies.mjs';
import {clearSun} from '../src/core/sky.mjs';

assert.equal(clearSun(1,2,.2),0);
assert.equal(clearSun(1,.5,.12),.75);
assert.equal(clearSun(1,.5,1.6),1);
const visibility=Array.from({length:100},(_,i)=>clearSun(1,2,i*.04));
assert.ok(visibility.every((v,i)=>!i||v>=visibility[i-1]));
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const mobile=process.argv.includes('--mobile'),errors=[];
const width=mobile?390:1440,height=mobile?844:860;
const dir='test-output/satellites-v2/'+(mobile?'phone':'desktop')+'-';
try{
  await mkdir('test-output/satellites-v2',{recursive:true});
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||m.text().includes('无法加载细节贴图'))errors.push(m.text().slice(-1100))});
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements;
    gl.drawElements=function(){
      if(window.sample){
        const program=this.getParameter(this.CURRENT_PROGRAM),loc=k=>this.getUniformLocation(program,k);
        const get=k=>this.getUniform(program,loc(k));
        const moon=loc('surfaceMap');
        if(moon||loc('albedo')&&loc('spin')){
          const m=get('modelViewMatrix'),f=get('projectionMatrix'),r=Math.hypot(...m.slice(0,3)),d=-m[14];
          const disk={x:(1+m[12]*f[0]/d-f[8])*innerWidth*.5,y:(1-m[13]*f[5]/d+f[9])*innerHeight*.5,
            radius:innerHeight*f[5]*.5*r/Math.sqrt(d*d-r*r),basis:Array.from(m.slice(0,3)).map(x=>x/r)};
          if(moon){
            disk.kind=get('kind');
            if(loc('inspect')&&get('inspect'))sample.target=disk;
            if(disk.kind===3)sample.io=disk;
          }else if(loc('stormCentre')||loc('ringmap'))sample.host=disk;
        }
      }
      return draw.apply(this,arguments);
    };
  });
  const sample=()=>p.evaluate(async()=>{
    window.sample={};window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const result=sample;window.sample=null;
    result.gl=document.getElementById('sky').getContext('webgl2').getError();
    return result;
  });
  const wait=n=>p.waitForTimeout(n);
  const click=id=>p.locator(id)[mobile?'tap':'click']({timeout:6000});
  const shot=async name=>{assert.deepEqual(errors,[]);await p.screenshot({path:dir+name+'.jpg',quality:95})};
  const key=async(k,t=720)=>{await p.keyboard.press(k);await wait(t)};
  const focus=()=>p.innerText('#focus span');
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  await openViewer(p,{unexpected:errors});
  const base=new URL(p.url());
  const go=async params=>{
    await p.goto(new URL('?'+params+'&at=20261230T12:00:00',base).href);
    await p.waitForSelector('#loading.done',{state:'attached',timeout:35000});
    await wait(1010);assert.deepEqual(errors,[]);
  };
  await go('view=jupiter');
  await key('m',1290);
  const start=await sample(),a=start.io;
  console.log('Jupiter system',a);
  assert.ok(a?.radius>1);
  await shot('system');
  if(!mobile){
    await p.mouse.move(a.x,a.y);
    for(let i=0;i<9;i++)await p.mouse.wheel(0,-310);
    await wait(1470);
    const zoomed=await sample();
    console.log('Satellite zoom',zoomed.target);
    assert.equal(await focus(),'木卫一');
    assert.ok(zoomed.target.radius>130);
    assert.ok(distance(a,zoomed.target)<10,'Mouse anchor moved');
    assert.ok(a.basis.every((v,i)=>Math.abs(v-zoomed.target.basis[i])<.0001),'Wheel turned the camera');
    await shot('wheel');
    // Exactly undo the nine ticks. An extra tick now continues outwards.
    for(let i=0;i<9;i++)await p.mouse.wheel(0,310);
    await wait(1480);
    const back=await sample();
    assert.equal(await focus(),'木星');
    assert.ok(distance(back.io,a)<.4&&Math.abs(back.io.radius-a.radius)<.1,'Wheel did not restore the moon');
    console.log('Return drift in px',distance(back.io,a));
  }
  const label=p.locator('.sat-tag[data-moon]:visible').first();
  const name=await label.locator('span').innerText();
  await label[mobile?'tap':'click']({timeout:6000});await wait(620);
  assert.equal(await focus(),name);
  await click('#daySide');await wait(910);
  const pair=await sample();
  console.log('Pair',pair);
  assert.ok(pair.host?.x>0&&pair.host.x<pair.target?.x&&pair.target.x<width);
  assert.ok(distance(pair.target,pair.host)>pair.host.radius+pair.target.radius);
  await shot('pair');
  await key('Escape',710);assert.equal(await focus(),'木星');
  if(!mobile){
    let parent=5;
    for(let i=1;i<satellites.length;i++){
      const m=satellites[i];
      if(parent!==m.parent){parent=m.parent;await key(String(parent),1080)}
      await p.selectOption('#satellitePicker',String(MOON+i));await wait(730);
      const result=await sample();
      assert.equal(await focus(),m.name);
      assert.ok(result.target?.radius>150&&result.gl===0,m.en+' missing');
      assert.deepEqual(errors,[]);
      if(['Io','Europa','Titan','Enceladus','Triton'].includes(m.en))await shot(m.en);
    }
    await go('moon=titan&look=parent');
    await shot('titan-saturn');
    await click('#alternate');await wait(240);
    assert.equal(await p.innerText('#alternate'),'看大气');
    await click('#normal');await wait(680);await shot('surface');
    await key('m');assert.equal(await focus(),'土星');
    await key('BracketLeft');assert.equal(await focus(),'土卫六');
    await key('v');assert.equal(await p.getAttribute('#fly','aria-pressed'),'true');
    await key('r');assert.equal(await focus(),'全景视角');
  }
  assert.deepEqual(errors,[]);
  console.log('Satellite views OK',mobile?'portrait':'all 20 additional moons');
}finally{await browser.close()}
