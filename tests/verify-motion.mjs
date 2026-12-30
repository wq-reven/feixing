import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {openViewer} from './viewer.mjs';
import {bodies} from '../src/astronomy/bodies.mjs';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1440,height:860}});
const errors=[];
p.on('pageerror',e=>errors.push(e.message));
p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-400))});
const wait=t=>p.waitForTimeout(t);
try{
  await mkdir('test-output',{recursive:true});
  await p.addInitScript(()=>{
    // The clock uses actual elapsed time, not the browser's predicted
    // frame timestamp. Record the first monotonic reading in the draw
    // callback without changing any values returned to the application.
    const raf=window.requestAnimationFrame.bind(window),now=performance.now.bind(performance);
    let measuring=false,first;
    window.requestAnimationFrame=fn=>raf(t=>{
      first=undefined;measuring=true;
      try{return fn(t)}finally{measuring=false}
    });
    performance.now=()=>{
      const t=now();
      if(measuring)first??=t;
      return t;
    };
    const gl=WebGL2RenderingContext.prototype;
    const loc=gl.getUniformLocation,put=gl.uniform1f;
    const earth=new WeakSet();
    gl.getUniformLocation=function(program,name){
      const l=loc.call(this,program,name);
      if(l&&name==='spin'&&loc.call(this,program,'night'))earth.add(l);
      return l;
    };
    gl.uniform1f=function(l,v){
      if(earth.has(l)){window.earthSpin=v;window.earthAt=first}
      return put.call(this,l,v);
    };
  });
  await openViewer(p);
  await p.waitForSelector('#loading.done',{state:'attached',timeout:25000});
  await p.click('#toggle');await p.keyboard.press('Digit3');await wait(1400);
  await p.click('#toggle');
  for(const [label,s] of [['5 分钟',5/1440],['10 分钟',10/1440],['30 分钟',30/1440],['1 小时',1/24],['6 小时',.25],['12 小时',.5],['1 天',1],['3 天',3]]){
    await p.click('#rate');await p.locator('#rateMenu').getByText(label+' / 秒',{exact:true}).click();
    const [t,d]=await p.evaluate(async()=>{
      const sample=async()=>{
        await new Promise(requestAnimationFrame);
        return [window.earthAt,window.earthSpin];
      };
      let [t0,u0]=await sample(),wall=0,turns=0;
      for(let k=0;k<20;k++){
        const [t,u]=await sample();
        wall+=(t-t0)/1000;
        turns+=u-u0-Math.round(u-u0);
        t0=t;u0=u;
      }
      return [wall,turns];
    });
    const expected=s/bodies[3].day;
    console.log('Rate',s,'turns per second: observed',d/t,'expected',expected);
    assert.ok(Math.abs(d/t-expected)<.0001);
  }
  await p.click('#toggle');await wait(120);
  const angle=await p.evaluate(()=>window.earthSpin);
  await wait(320);assert.equal(await p.evaluate(()=>window.earthSpin),angle);
  await p.click('#backlight');await wait(1000);
  const round=async()=>{
    const bounds=await p.evaluate(async()=>{
      window.dispatchEvent(new Event('resize'));
      await new Promise(requestAnimationFrame);
      const gl=document.querySelector('canvas').getContext('webgl2');
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      const a=new Uint8Array(w*h*4),mask=new Uint8Array(w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,a);
      for(let j=0;j<mask.length;j++)if(a[j*4]>=250&&a[j*4+1]>=246&&a[j*4+2]>225)mask[j]=1;
      let biggest=0,out;
      for(let i=0;i<mask.length;i++){
        if(!mask[i])continue;
        let queue=[i],xmin=w,xmax=0,ymin=h,ymax=0;
        mask[i]=0;
        for(const id of queue){
          const x=id%w,y=Math.floor(id/w);
          xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);
          for(const n of [id+1,id-1,id+w,id-w])if(mask[n]){mask[n]=0;queue.push(n)}
        }
        if(queue.length>biggest){
          biggest=queue.length;out={x:(xmin+xmax)/2,y:h-(ymin+ymax)/2,width:xmax-xmin+1,height:ymax-ymin+1};
        }
      }
      return out;
    });
    console.log('Solar disk',bounds);
    assert.ok(bounds&&bounds.width>20&&Math.abs(bounds.width-bounds.height)<=2,'Expected a resolved round solar disk in the viewport');
    return bounds;
  };
  const start=await round();
  await p.mouse.move(825,440);await p.mouse.down();
  // The inspection sky shares the planet lens. Turn by about 15 degrees
  // to move the Sun across the screen without dragging it past the edge.
  const travel=Math.round(p.viewportSize().height*(Math.PI/12)/3.9);
  await p.mouse.move(825-travel,446,{steps:12});await p.mouse.up();await wait(240);
  const moved=await round();
  assert.ok(moved.x>1200&&moved.x-start.x>550);
  await p.screenshot({path:'test-output/round-sun.jpg',quality:95});
  assert.deepEqual(errors,[]);
  console.log('Spin, pause and limb tests passed.');
}finally{await b.close()}
