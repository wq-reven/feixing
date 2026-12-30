import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {openViewer} from './viewer.mjs';

// Measure the rendered photosphere, not just the waypoint indicator.
const width=960,height=560,errors=[];
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const p=await browser.newPage({viewport:{width,height}});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements;
    gl.drawElements=function(){
      if(window.probeSun){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const loc=name=>this.getUniformLocation(program,name);
        if(loc('solarPixels')&&loc('umbra')){
          const read=name=>this.getUniform(program,loc(name));
          const f=read('projectionMatrix'),m=read('modelViewMatrix');
          const r=Math.hypot(m[0],m[1],m[2]),d=-m[14];
          window.disk={x:(1-f[8]+f[0]*m[12]/d)*innerWidth/2,y:(1+f[9]-f[5]*m[13]/d)*innerHeight/2,
            distance:d/r,radius:innerHeight*f[5]*.5*r/Math.sqrt(d*d-r*r),
            angles:Array.from(m.slice(0,12),n=>n/r)};
        }
      }
      return draw.apply(this,arguments);
    };
  });
  const ready=()=>p.waitForSelector('#loading.done',{state:'attached',timeout:45000});
  const burst=(x,y,factor)=>p.evaluate(({x,y,factor})=>{
    const n=Math.ceil(Math.abs(Math.log(factor))/.4);
    const args={clientX:Math.round(x),clientY:Math.round(y),deltaY:Math.log(factor)/(.00124*n),bubbles:true,cancelable:true};
    for(let i=0;i<n;i++)document.querySelector('#sky').dispatchEvent(new WheelEvent('wheel',args));
  },{x,y,factor});
  const disk=async()=>{
    const result=await p.evaluate(async()=>{
      window.probeSun=true;
      let prev,stable=0;
      try{
        for(let i=0;i<170;i++){
          window.disk=null;
          window.dispatchEvent(new Event('resize'));
          await new Promise(requestAnimationFrame);
          const d=window.disk;
          stable=d&&prev&&Math.abs(d.radius-prev.radius)<.001?stable+1:0;
          if(stable>=3)return d;
          prev=d;
        }
        throw Error('Sun did not settle '+JSON.stringify(prev));
      }finally{window.probeSun=false}
    });
    assert.ok(result.distance>1.075,'Eye reached the solar surface');
    assert.deepEqual(errors,[]);
    return result;
  };
  const home=async()=>{
    await p.waitForSelector('#tripControls',{state:'hidden',timeout:60000});
    assert.equal(await p.getAttribute('#fly','aria-pressed'),'true','Lost free look');
    return disk();
  };
  await openViewer(p,{timeout:60000});
  const url=p.url();
  await ready();
  await p.locator('#toggle').click();
  await p.keyboard.press('v');
  const start=await disk(),out=1.5e8;
  await burst(start.x,start.y,out);
  await p.waitForSelector('#tripControls[data-stage=galaxy]:not([hidden])',{timeout:60000});
  await p.waitForFunction(()=>{
    const value=document.querySelector('#tripStops').style.getPropertyValue('--step');
    window.still=value===window.previousStep?window.still+1:0;
    window.previousStep=value;
    return window.still>=3;
  });
  const marker=async()=>{
    // The Sun is a distance reference at galactic scales, hidden by default.
    await p.click('#tripMeasure');
    await p.waitForSelector('[data-pin=sun]:not([hidden]) .caption');
    return p.locator('[data-pin=sun]').evaluate(el=>{
      const {x,y}=el.getBoundingClientRect();return {x,y};
    });
  };
  const pin=await marker();
  // A single burst must pass through the map boundary and into the lens.
  await burst(pin.x,pin.y,.055/out);
  const close=await home();
  assert.ok(close.radius>height*1.4&&close.radius<height*2,'Lost or doubled the remaining wheel travel');
  assert.ok(close.angles.every((n,i)=>Math.abs(n-start.angles[i])<.0001),'Unrequested turn');
  assert.ok(Math.hypot(close.x-pin.x,close.y-pin.y)<1.5,'Sun slipped off its marker');
  const x=Math.round(close.x+85),y=Math.round(close.y+48);
  await p.mouse.move(x,y);
  await p.mouse.wheel(0,-260);
  const detail=await disk(),gain=detail.radius/close.radius;
  assert.ok(gain>1.3&&Math.abs(detail.distance-close.distance)<.001,'Free lens stopped or eye moved');
  assert.ok(Math.hypot(detail.x-x-(close.x-x)*gain,detail.y-y-(close.y-y)*gain)<.1,'Pointer drift');
  await p.mouse.wheel(0,260);
  const back=await disk();
  assert.ok(Math.hypot(back.x-close.x,back.y-close.y,back.radius-close.radius)<.2,'Reverse wheel drift');
  console.log('Free flight, galaxy return, magnification and reverse (px)',start.radius,close.radius,detail.radius,back.radius);

  // The galaxy deep link was originally opened from Earth. Aiming at the
  // Sun must select the solar boundary, without requiring Earth on screen.
  await p.goto(new URL('?view=galaxy&at=20261230T12:00:00',url).href);
  await ready();
  await p.keyboard.press('v');
  const sun=await marker();
  await burst(sun.x,sun.y,1/9e11);
  const arrival=await home();
  assert.ok(Math.hypot(arrival.x-sun.x,arrival.y-sun.y)<1.5);
  assert.ok(arrival.radius>height*.45&&arrival.radius<height*.85);
  await burst(sun.x,sun.y,.3);
  const near=await disk();
  assert.ok(near.radius>height,'Stopped at the closest free camera distance');
  console.log('Galaxy link to the Sun (px)',arrival.radius,near.radius);
}finally{await browser.close()}
