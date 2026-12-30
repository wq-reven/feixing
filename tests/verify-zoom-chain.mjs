import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {openViewer} from './viewer.mjs';

const mobile=process.argv.includes('--mobile');
const width=mobile?390:1360,height=mobile?844:820;
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const output='test-output/zoom-review/'+(mobile?'phone':'desktop')+'-';
await mkdir('test-output/zoom-review',{recursive:true});
try{
  const p=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-350))});
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements;
    gl.drawElements=function(...args){
      if(window.measure){
        const program=this.getParameter(this.CURRENT_PROGRAM),get=k=>this.getUniformLocation(program,k);
        if(get('surfaceMap')){
          const uniform=k=>this.getUniform(program,get(k));
          const v=uniform('modelViewMatrix'),f=uniform('projectionMatrix');
          const r=Math.hypot(...v.slice(0,3)),d=-v[14];
          const disk={x:(1+v[12]*f[0]/d-f[8])*innerWidth*.5,y:(1-v[13]*f[5]/d+f[9])*innerHeight*.5,
            radius:innerHeight*f[5]*.5*r/Math.sqrt(d*d-r*r),depth:d/r};
          if(get('inspect')&&uniform('inspect'))measure.selected=disk;
          if(uniform('kind')===1)measure.moon=disk;
          if(Math.abs(uniform('radiusR')-198.2/60268)<.0001)measure.mimas=disk;
        }
      }
      return draw.apply(this,args);
    };
  });
  async function sample(){
    const result=await p.evaluate(async()=>{
      window.measure={};
      window.dispatchEvent(new Event('resize'));
      await new Promise(requestAnimationFrame);
      const result=window.measure;
      window.measure=null;
      result.error=document.querySelector('#sky').getContext('webgl2').getError();
      return result;
    });
    assert.equal(result.error,0);
    assert.deepEqual(errors,[]);
    return result;
  }
  const wheel=(x,y,factor,label)=>p.evaluate(({x,y,factor,label})=>{
    const count=Math.ceil(Math.abs(Math.log(factor))/.37);
    const deltaY=Math.log(factor)/(.00124*count);
    for(let i=0;i<count;i++){
      const node=document.querySelector(i===0&&label?label:'#sky');
      node.dispatchEvent(new WheelEvent('wheel',{deltaY,clientX:x,clientY:y,bubbles:true,cancelable:true}));
    }
  },{x:Math.round(x),y:Math.round(y),factor,label});
  const wait=n=>p.waitForTimeout(n);
  const shot=name=>p.screenshot({path:output+name+'.jpg',quality:94});
  const here=name=>p.waitForFunction(name=>document.querySelector('#focus span').innerText===name,name,{timeout:15000});
  const ready=async()=>{
    await p.waitForSelector('#loading.done',{state:'attached',timeout:55000});
    await wait(850);
  };
  const home=async()=>{
    await here('全景视角');
    await wait(380);
    assert.ok(await p.locator('#labels button.name:visible').count()>=4,'Missing solar system labels');
    assert.deepEqual(errors,[]);
  };
  await openViewer(p,{timeout:65000,search:'?view=saturn&at=20261230T12:00:00'});
  await ready();
  await p.keyboard.press('m');await wait(1450);
  const mimas=(await sample()).mimas;
  assert.ok(mimas?.radius>0&&mimas.radius<4,JSON.stringify(mimas));
  const point={x:mimas.x+4,y:mimas.y};
  const gain=(mobile?width*.295:height*.29)*.98*5/mimas.radius;
  await wheel(point.x,point.y,1/gain);
  await here('土卫一');await wait(1900);
  const close=(await sample()).selected;
  const drift=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  assert.ok(close?.depth>1&&close.radius>Math.min(width,height)&&drift(close,mimas)<1,'Offset wheel lost Mimas '+JSON.stringify(close));
  await shot('mimas');
  await wheel(point.x,point.y,gain);await here('土星');await wait(200);
  const back=(await sample()).mimas;
  assert.ok(back&&drift(back,mimas)<1,'Mimas moved on return');
  const label='[data-moon="enceladus"]';
  const box=await p.locator(label).boundingBox();
  assert.ok(box,'Missing Enceladus label');
  await wheel(box.x+box.width/2,box.y+box.height/2,1/400,label);
  await here('土卫二');await wait(1650);
  assert.ok((await sample()).selected?.radius>Math.min(width,height)*.7);
  // First undo the full 400x approach, then continue past the wide
  // Saturn frame without pausing for the intermediate camera to settle.
  await wheel(width*.5,height*.5,400*(mobile?4.35:3.65));
  await home();
  await shot('system');
  console.log('Offset zoom, reverse, label and full retreat OK',mimas,close);
  await p.goto(new URL('?view=moon&at=20261230T12:00:00',p.url()).href,{timeout:65000});await ready();
  const start=(await sample()).moon;
  assert.ok(start?.radius>100);
  await wheel(start.x,start.y,1/64);await wait(1650);
  const large=(await sample()).moon;
  assert.ok(large?.depth>1&&Math.abs(large.radius/start.radius-64)<.1,'Lunar lens or clearance '+JSON.stringify(large));
  await shot('lunar-detail');
  await wheel(start.x,start.y,64);await wait(1650);
  const reset=(await sample()).moon;
  assert.ok(reset&&drift(reset,start)<1&&Math.abs(reset.radius/start.radius-1)<.01,'Lunar drift');
  await wheel(start.x,start.y,14);await here('地球');await wait(680);
  const pair=(await sample()).moon;
  assert.ok(pair?.radius>5&&pair.x>0&&pair.x<width&&pair.y>0&&pair.y<height,'Lunar return '+JSON.stringify(pair));
  await shot('earth-moon');
  await wheel(width/2,height/2,mobile?14:13);await home();
  console.log('Moon 1x / 64x / Earth / solar system OK',start.radius,large.radius,pair.radius);
}finally{await browser.close()}
