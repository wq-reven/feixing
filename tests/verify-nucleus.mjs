import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {mkdir} from 'node:fs/promises';
import {openViewer} from './viewer.mjs';
const output='test-output/nucleus/';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  for(const mobile of [false,true]){
    const viewport=mobile?{width:390,height:844}:{width:1280,height:780};
    const {width:w,height:h}=viewport;
    const p=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?1.5:1});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.stack.slice(0,500)));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
    const wait=ms=>p.waitForTimeout(ms);
    const click=s=>p.locator(s)[mobile?'tap':'click']({timeout:8500});
    const capture=async name=>{
      const shot=await p.screenshot({path:output+(mobile?'phone':'desktop')+'-'+name+'.jpg',quality:95});
      return sharp(shot).resize(w,h).greyscale().raw().toBuffer();
    };
    const ready=()=>p.waitForSelector('#tripControls[data-stage=blackhole]',{timeout:35000});
    await openViewer(p,{timeout:70000});
    await p.waitForSelector('#loading.done',{state:'attached',timeout:40000});
    const base=p.url();
    if(mobile){
      await click('#focus');await click('#exploreTab');await click('[data-mode=blackhole]');
    }else{
      // Count resolved peaks in the WebGL buffer during the actual trip.
      // Neither DOM markers nor a smooth, bright bulge count as stars.
      await p.addInitScript(()=>{
        const gl=WebGL2RenderingContext.prototype,draw=gl.drawArrays;
        const bands=[[800,7000],[4,65],[.005,.08]];
        window.clusterCounts=[];
        gl.drawArrays=function(mode,first,count){
          draw.call(this,mode,first,count);
          if(mode!==this.POINTS||count<1000||!bands.length)return;
          const prog=this.getParameter(this.CURRENT_PROGRAM);
          const loc=this.getUniformLocation(prog,'eyeDistance');
          if(loc===null)return;
          const r=this.getUniform(prog,loc);
          if(r<bands[0][0]||r>bands[0][1])return;
          bands.shift();
          const w=this.drawingBufferWidth,h=this.drawingBufferHeight;
          const data=new Uint8Array(4*w*h);
          this.readPixels(0,0,w,h,this.RGBA,this.UNSIGNED_BYTE,data);
          let peaks=0;
          for(let y=3;y<h-3;y++)for(let x=3;x<w-3;x++){
            const k=4*(x+y*w)+1,b=data[k];
            if(b>95&&b>data[k-4]&&b>=data[k+4]&&b>data[k-4*w]&&b>=data[k+4*w]&&
              4*b>210+data[k-12]+data[k+12]+data[k-12*w]+data[k+12*w])peaks++;
          }
          window.clusterCounts.push({distance:r,peaks});
        };
      });
      await p.goto(new URL('?view=galaxy&at=20270101',base).href,{timeout:60000});
      const pin=p.locator('[data-pin=core] button');
      await pin.waitFor();
      await capture('waypoint');
      const where=()=>p.locator('[data-pin=core]').evaluate(el=>{
        const {x,y}=el.getBoundingClientRect();return {x,y};
      });
      const a=await where();
      await p.mouse.move(a.x,a.y);
      await p.mouse.wheel(0,-280);await wait(1000);
      const b=await where();
      assert.ok(Math.hypot(b.x-a.x,b.y-a.y)<.12,'core pixel slipped');
      await pin.click({timeout:5000});
      await p.waitForSelector('#tripControls[data-stage=nucleus]',{timeout:25000});
      await wait(1200);await capture('cluster');
      await ready();
      const counts=await p.evaluate(()=>window.clusterCounts);
      console.log('Nuclear cluster',counts);
      assert.equal(counts.length,3,'sample every distance band');
      counts.forEach(({peaks},i)=>assert.ok(peaks>[500,500,85][i],'stellar gap '+JSON.stringify(counts)));
      await p.waitForSelector('#tripPlay[aria-label="返回银河系"]',{timeout:20000});
      await capture('arrived');
      await p.goto(new URL('?view=blackhole&at=20270101',base).href,{timeout:60000});
    }
    await ready();
    await p.waitForSelector('#loading.done',{state:'attached'});
    await wait(700);
    assert.deepEqual(errors,[]);
    const first=await capture('main');
    const luminance=(x,y)=>first[Math.round(y*h)*w+Math.round(x*w)];
    const k=Math.min(w,h)/h;
    const col=Array.from({length:121},(_,i)=>luminance(.5,.485+(i-60)*k/150));
    assert.ok(Math.max(...col.slice(4,35))>150,'upper image');
    assert.ok(Math.max(...col.slice(84,115))>105,'lower image');
    assert.ok(luminance(.5,.485-.096*k)<80,'shadow interior');
    const cx=w*.51,cy=h*.46;
    await p.mouse.move(cx,cy);await p.mouse.down();
    await p.mouse.move(cx,cy-.24*Math.min(w,h),{steps:5});
    await p.mouse.up();await wait(520);
    const second=await capture('inclined');
    let change=0;
    for(let i=0;i<first.length;i++)change+=Math.abs(first[i]-second[i]);
    assert.ok(change/first.length>7,'inclination must change disk image');
    await p.mouse.move(w*.58,h*.48);
    await p.mouse.wheel(0,-260);await wait(750);
    await capture('close');
    assert.equal(await p.evaluate(()=>document.querySelector('#sky').getContext('webgl2').getError()),0);
    await p.keyboard.press('KeyR');await wait(620);
    assert.ok(await p.isVisible('#tripControls')&&await p.isHidden('#tripTitle'));
    assert.deepEqual(errors,[]);
    console.log(mobile?'phone':'desktop','Sgr A* OK',change/first.length);
    await p.context().close();
  }
}finally{await browser.close()}
