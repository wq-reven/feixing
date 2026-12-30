import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {mockOnlineEarth} from './mock-online-earth.mjs';
import {visibleOnline,xyzURL} from '../src/core/online-earth.mjs';

const base=process.argv.find(a=>a.startsWith('--url='))?.slice(6)||'http://127.0.0.1:5173/';
const mobile=process.argv.includes('--mobile');
const width=mobile?390:1440,height=mobile?844:860;
const hit={u:.5-20.08/360,v:.5+9.62/180,density:150000,rank:1};
const tile=visibleOnline([hit],44,true)[0];
assert.match(xyzURL(tile),/trek\.nasa\.gov.*\/8\/114\/227\.jpg$/);
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
 const p=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?2:1});
 const errors=[],local=new Set();
 p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,230))});
 p.on('response',r=>{if(r.url().includes('/surfaces/v1/moon/'))local.add(r.url().split('/moon/')[1].split('/')[0])});
 const net=await mockOnlineEarth(p);
 const wait=t=>p.waitForTimeout(t),click=id=>p.locator('#'+id)[mobile?'tap':'click']({timeout:12000});
 const press=async key=>{await p.keyboard.press(key);await wait(820)};
 const state=s=>p.locator('#tileSwitch[data-state="'+s+'"]').waitFor({timeout:25000});
 const shot=async name=>{
   assert.deepEqual(errors,[]);
   await p.screenshot({path:'test-output/lunar-'+(mobile?'phone-':'')+name+'.png'});
 };
 const name=()=>p.innerText('#details h2');
 const panelButton=async expanded=>{
   const toggle=p.locator('#panelToggle');
   assert.equal(await toggle.innerText(),expanded?'收起资料':'展开资料');
   assert.equal(await toggle.getAttribute('aria-expanded'),String(expanded));
   assert.equal(await p.isVisible('#details'),expanded);
   const rect=await toggle.boundingBox();
   const {width,height}=p.viewportSize();
   assert.ok(rect&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=height);
   if(expanded){
     const panel=await p.locator('#details').boundingBox();
     assert.ok(Math.abs(panel.x+panel.width-rect.x-rect.width)<1&&Math.abs(panel.y-rect.y)<8);
   }else{
     assert.equal(rect.x,0,'Folded tab should touch the left edge');
     assert.ok(rect.width<=44&&rect.height>rect.width);
     if(width>700||height<=500)assert.ok(Math.abs(rect.y+rect.height/2-height/2)<1);
     else assert.ok(rect.y+rect.height<(await p.locator('#calendar').boundingBox()).y);
     await toggle.click({trial:true});
   }
   return rect;
 };
 await mkdir('test-output',{recursive:true});
 await p.goto(new URL('?moon=copernicus',base).href,{timeout:80000});
 await p.waitForSelector('#loading.done',{state:'attached',timeout:65000});
 await state('ready');await wait(480);
 assert.equal(await name(),'月球');
 await panelButton(true);
 assert.equal(await p.innerText('#earthReset'),'48×');
 assert.equal(await p.innerText('#tileSource'),'Moon Trek');
 assert.ok(net.calls.some(t=>t.path.endsWith('/8/114/227.jpg')));
 assert.ok(net.calls.every(t=>t.path.includes('/Moon/')));
 assert.ok(await p.isVisible('#moonCredit'));
 assert.ok(local.has('16384')&&local.has('8192')&&local.has('4096'));
 console.log('Lunar layers',Array.from(local),net.calls.length);
 await click('earthIn');await wait(930);
 assert.ok(await p.isDisabled('#earthIn'));
 assert.equal(await p.innerText('#earthReset'),'64×');
 await click('tileSwitch');await state('local');await wait(240);
 assert.ok(await p.isHidden('#tileCredit'));
 await click('earthReset');await wait(830);
 await shot('whole');
 await click('daySide');await wait(620);
 assert.equal(await p.getAttribute('#daySide','aria-pressed'),'true');
 await click('alternate');await wait(620);
 assert.equal(await p.getAttribute('#alternate','aria-pressed'),'true');
 await press('KeyM');assert.equal(await name(),'地球');
 assert.equal(await p.getAttribute('#satView','aria-pressed'),'true');
 assert.ok(await p.isHidden('#panelToggle'));
 await click('satView');await wait(1120);
 await shot('earth');
 assert.equal(await p.innerText('#tileSource'),'VersaTiles');
 assert.equal(await p.getAttribute('#tileSwitch','aria-pressed'),'true');
 await panelButton(true);
 await click('panelToggle');await wait(750);await shot('folded');
 const docked=await panelButton(false);
 if(mobile){
   for(const [w,h] of [[320,568],[844,390],[width,height]]){
     await p.setViewportSize({width:w,height:h});await wait(180);
     await panelButton(false);
   }
 }
 assert.ok(await p.isVisible('#earthZoom'));
 assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector('#shade'),'::before').opacity),'0');
 await click('earthIn');await wait(900);
 assert.equal(await p.innerText('#earthReset'),'2×');
 await press('KeyH');await panelButton(true);
 await click('moonClose');await wait(830);assert.equal(await name(),'月球');
 assert.equal(await p.getAttribute('#tileSwitch','aria-pressed'),'false');
 await panelButton(true);
 await click('panelToggle');await wait(700);
 assert.deepEqual(await panelButton(false),docked);
 await press('Digit3');await wait(540);assert.ok(await p.isVisible('#details'));
 await press('KeyN');await panelButton(false);
 await click('panelToggle');await panelButton(true);
 await click('scale');await p.locator('#scaleMenu button:nth-child(3)')[mobile?'tap':'click']();await wait(820);
 await press('KeyN');assert.equal(await name(),'月球');
 await click('earthIn');await wait(1020);await shot('near');
 await press('KeyV');assert.equal(await p.getAttribute('#fly','aria-pressed'),'true');
 await press('KeyR');await wait(620);
 assert.ok(await p.isHidden('#panelToggle'));
 assert.ok(await p.isHidden('#earthZoom'));
 assert.ok(await p.isHidden('#tileCredit'));
 assert.deepEqual(errors,[]);
 console.log('Moon, controls, local and online layers, hidden details and flight OK',{mobile});
}finally{await browser.close()}
