import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {openViewer} from './viewer.mjs';
import {viewHistory,validView} from '../src/core/view-memory.mjs';

let value=0;
const history=viewHistory(()=>({value}),s=>{value=s.value});
history.record('wheel');value=1;history.record('wheel');value=2;
history.move(-1);assert.equal(value,0);
history.move(1);assert.equal(value,2);
history.move(-1);history.record();value=3;assert.equal(history.next,false);
assert.equal(validView({scene:{}}),false);

const mobile=process.argv.includes('--mobile');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const width=mobile?390:1440,height=mobile?844:860;
  const p=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,260))});
  const wait=ms=>p.waitForTimeout(ms);
  const click=id=>p.locator('#'+id)[mobile?'tap':'click']({timeout:8000});
  const key=async(code,ms=650)=>{await p.keyboard.press(code);await wait(ms)};
  const ready=()=>p.waitForSelector('#loading.done',{state:'attached',timeout:45000});
  const shot=async name=>{
    await p.mouse.move(1,1);await wait(270);
    await p.screenshot({path:'test-output/views-'+(mobile?'mobile-':'')+name+'.jpg',quality:94});
  };
  await mkdir('test-output',{recursive:true});
  // Read the live view of Earth independently of the saved object.
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements;
    gl.drawElements=function(...args){
      if(window.readView){
        const prog=this.getParameter(this.CURRENT_PROGRAM);
        const loc=k=>this.getUniformLocation(prog,k);
        if(loc('night')&&loc('spin')&&loc('modelViewMatrix')){
          const read=k=>this.getUniform(prog,loc(k));
          window.readView=[...read('modelViewMatrix'),...read('projectionMatrix'),read('spin')];
        }
      }
      return draw.apply(this,args);
    };
  });
  const matrix=()=>p.evaluate(async()=>{
    window.readView=[];
    window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const result=window.readView;window.readView=null;
    return result;
  });
  async function matches(saved){
    const actual=await matrix();
    assert.equal(actual.length,33,'Earth missing');
    const max=Math.max(...actual.map((n,i)=>Math.abs(n-saved[i])));
    assert.ok(max<.0001,'Camera or spin changed '+max);
  }
  const bookmarks=async()=>{await click('focus');await click('bookmarks')};
  const save=async name=>{
    await bookmarks();
    await p.fill('#viewName',name);await click('saveView button');
    assert.match(await p.innerText('#viewStatus'),/已收藏/);
    await shot('bookmarks');await click('closeViews');
  };
  await openViewer(p,{timeout:60000});await ready();
  await click('toggle');await click('focus');
  assert.ok(await p.isDisabled('#previousView'));
  await click('focus');await key('Digit3',1300);
  await shot('earth');await click('focus');await shot('menu');await click('focus');
  const size=await p.locator('#details').boundingBox();
  assert.ok(mobile?size.height<175:size.height<380&&size.width<270);
  await click('daySide');await wait(920);
  await click('earthIn');await click('earthIn');await wait(1060);
  const earth=await matrix();assert.equal(earth.length,33);
  await save('地球 · 测试 A');
  const date=await p.innerText('time');
  await key('KeyN');
  await click('focus');await click('previousView');await wait(680);
  assert.equal(await p.innerText('#details h2'),'地球');
  assert.equal(await p.innerText('#earthReset'),'4×');
  await matches(earth);
  await key('BracketRight');assert.equal(await p.innerText('#details h2'),'月球');
  await key('BracketLeft');await matches(earth);
  await key('Digit6',1150);await shot('saturn');
  await click('panelToggle');assert.ok(await p.isHidden('#details'));
  await click('panelToggle');assert.ok(await p.isVisible('#details'));
  await click('focus');assert.ok(await p.isDisabled('#nextView'));await click('focus');
  await click('scale');await click('scaleMenu button:nth-child(3)');await wait(760);
  await key('Digit3',1300);await key('KeyV');
  await p.keyboard.down('KeyD');await wait(175);await p.keyboard.up('KeyD');await wait(650);
  await key('KeyV');
  const inSpace=await matrix();
  assert.equal(inSpace.length,33);
  await save('近真实 · 地球附近');
  const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('solar.views.v1')));
  assert.equal(saved.length,2);
  assert.ok(saved.every(e=>validView(e.view)),'Invalid stored camera');
  await key('KeyR');await key('BracketLeft');await matches(inSpace);
  await p.reload();await ready();
  await bookmarks();assert.equal(await p.locator('.openView').count(),2);
  await click('savedList .openView >> nth=0');await wait(830);
  await matches(inSpace);
  assert.equal(await p.innerText('#scale span'),'近真实比例');
  assert.equal(await p.getAttribute('#fly','aria-pressed'),'false');
  assert.equal(await p.getAttribute('#toggle','aria-label'),'继续');
  // After sideways flight the Earth is off-axis. Dragging its disk should
  // keep that centre in the same place while changing the visible terrain.
  const d=-inSpace[14],x=width*(1-inSpace[24]+inSpace[16]*inSpace[12]/d)/2;
  const y=height*(1+inSpace[25]-inSpace[21]*inSpace[13]/d)/2;
  await p.mouse.move(x,y);await p.mouse.down();
  await p.mouse.move(x+30,y+12,{steps:6});await p.mouse.up();await wait(400);
  const turned=await matrix();
  assert.ok(turned.slice(0,12).some((v,i)=>Math.abs(v-inSpace[i])>.00001),'Missing orbit rotation');
  assert.ok(turned.slice(12,15).every((v,i)=>Math.abs(v-inSpace[i+12])<.000001),'Shifted orbit centre');
  await key('BracketLeft');await matches(inSpace);
  await key('KeyV');assert.equal(await p.getAttribute('#fly','aria-pressed'),'true');
  await bookmarks();await click('savedList .openView >> nth=1');await wait(850);
  assert.equal(await p.innerText('time'),date);
  await matches(earth);
  await bookmarks();await click('savedList .removeView >> nth=0');
  await click('savedList .confirmDelete');
  assert.equal(await p.locator('.openView').count(),1);
  await click('closeViews');await click('earthReset');await wait(930);
  if(mobile){
    await p.setViewportSize({width:320,height:568});await shot('narrow');
    await p.setViewportSize({width:844,height:390});await shot('landscape');
  }
  assert.deepEqual(errors,[]);
  console.log('Views OK',mobile?'mobile':'desktop',size);
}finally{await browser.close()}
