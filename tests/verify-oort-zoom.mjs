import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {openViewer} from './viewer.mjs';

const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const errors=[];
try{
  const p=await browser.newPage({viewport:{width:1360,height:820}});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,250))});
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype;
    for(const key of ['drawElements','drawArrays']){
      const draw=gl[key];
      gl[key]=function(...args){
        if(window.measure){
          const program=this.getParameter(this.CURRENT_PROGRAM);
          const loc=name=>this.getUniformLocation(program,name);
          if(loc('pixelAngle')&&loc('extent')&&loc('galaxy')){
            window.measure.field=this.getUniform(program,loc('extent'))[0];
            window.measure.axis=Array.from(this.getUniform(program,loc('viewMatrix'))).slice(0,12);
          }
          if(loc('fieldLy')&&loc('selected'))window.measure.ice=this.getUniform(program,loc('selected'));
        }
        return draw.apply(this,args);
      };
    }
  });
  await openViewer(p,{timeout:60000});
  await p.goto(new URL('?view=kuiper&at=20261230T12:00:00',p.url()).href);
  await p.waitForSelector('#loading.done',{state:'attached',timeout:45000});
  const level=()=>p.evaluate(()=>{
    const rail=document.querySelector('#tripStops');
    return parseFloat(rail.style.getPropertyValue('--step'))*(rail.childElementCount-1)/100;
  });
  const sun=()=>p.locator('[data-pin=sun]').evaluate(el=>{
    const {x,y}=el.getBoundingClientRect();return {x,y};
  });
  const play=p.locator('#tripPlay');
  const sample=()=>p.evaluate(async()=>{
    window.measure={};
    window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const result=window.measure;
    window.measure=null;
    return result;
  });
  const kuiper=await sample();
  await p.locator('#tripPace').click();await p.locator('#tripPace').click();
  await play.click();
  await p.waitForFunction(()=>{
    const rail=document.querySelector('#tripStops');
    return parseFloat(rail.style.getPropertyValue('--step'))*(rail.childElementCount-1)/100>=2.91;
  });
  await p.mouse.move(40,180);
  await play.click();
  await p.waitForTimeout(270);
  const stop=await level(),pin=await sun();
  const oort=await sample();
  assert.ok(Math.abs(oort.field/kuiper.field-1)<1e-5,'Sky field changed between Kuiper and Oort');
  assert.ok(oort.axis.some((v,i)=>Math.abs(v-kuiper.axis[i])>.01),'Sky orientation stayed frozen');
  await p.waitForTimeout(250);
  assert.equal(await level(),stop,'Camera still playing');
  assert.equal(await p.getAttribute('#tripControls','data-stage'),'oort');
  const gesture=async dy=>{await p.mouse.wheel(0,dy);await p.waitForTimeout(900);return level()};
  const dock=await gesture(-290);
  const dockPin=await sun();
  const reverse=await gesture(290);
  await p.mouse.move(pin.x,pin.y);
  const onSun=await gesture(-290);
  const afterSun=await sun();
  await gesture(290);
  await p.mouse.move(1220,300);
  const before=await sample();
  const onSky=await gesture(-290);
  const zoomed=await sample();
  await gesture(-290);
  const closer=await sample();
  await gesture(290);await gesture(290);
  const restored=await sample();
  console.log('Oort pause and resume', {stop,pin,dock,dockPin,reverse,onSun,afterSun,onSky});
  assert.ok(dock<stop-.015,'Wheel dropped over pause button');
  assert.ok(Math.hypot(dockPin.x-pin.x,dockPin.y-pin.y)<1,'Dock moved the Sun');
  assert.ok(Math.abs(reverse-stop)<.001);
  assert.ok(onSun<stop-.015&&onSky<stop-.015,'Wheel failed after returning to the canvas');
  assert.ok(Math.hypot(afterSun.x-pin.x,afterSun.y-pin.y)<1);
  console.log('Background angular half-width',before.field,zoomed.field,closer.field,restored.field);
  assert.ok(zoomed.field<before.field*.75&&closer.field<zoomed.field*.75,'Distant sky did not magnify');
  assert.ok(Math.abs(restored.field/before.field-1)<.0002,'Background lens drift');
  // Pause again and go directly to a distant fleck with no prior solar pick.
  await play.click();await p.waitForTimeout(430);await play.click();
  const mark=await sun();
  await p.mouse.move(mark.x-43,mark.y+34);
  await gesture(-290);
  const first=await sample();
  assert.ok(first.ice>=0,'Unresolved particle missing from pick ray');
  for(let i=0;i<23;i++)await p.mouse.wheel(0,-320);
  await p.waitForTimeout(2300);
  const last=await sample();
  assert.equal(last.ice,first.ice,'Zoom switched to another ice particle');
  assert.match(await p.innerText('#tripTitle strong'),/冰质天体/);
  console.log('Continuous approach to the same particle',last.ice);
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
