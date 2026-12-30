import {chromium} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import {openViewer} from './viewer.mjs';
import assert from 'node:assert/strict';
const mobile=process.argv.includes('--mobile');
const width=mobile?390:1440,height=mobile?844:860;
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const issues=[];
try {
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
  p.on('console',m=>{if(m.type()==='error'){if(!issues.length)console.log(m.text().slice(-1500));issues.push(m.text().slice(0,240))}});
  p.on('pageerror',e=>issues.push(e.message.slice(0,256)));
  const wait=n=>p.waitForTimeout(n);
  const click=id=>p.locator('#'+id)[mobile?'tap':'click']({timeout:5500});
  const touch=mobile?await p.context().newCDPSession(p):null;
  await mkdir('test-output',{recursive:true});
  async function snap(name){
    await p.mouse.move(5,5);
    await wait(140);
    const data=await p.screenshot({type:'jpeg',quality:95});
    await writeFile('test-output/'+(mobile?'phone-':'')+name+'.jpg',data);
    console.log('Saved',name);
    return data;
  }
  async function drag(dx,dy){
    // Live orbital positions change which labels cover the old fixed pixel.
    const [x,y]=await p.evaluate(([dx,dy])=>{
      for(const a of [.61,.50,.72,.8,.43])for(const b of [.36,.45,.32,.52,.26,.58]){
        const x=innerWidth*a,y=innerHeight*b;
        if(x+dx>1&&x+dx<innerWidth&&y+dy>1&&y+dy<innerHeight&&
          document.elementFromPoint(x,y)?.id==='sky')return [x,y];
      }
      throw Error('No clear drag origin');
    },[dx,dy]);
    if(touch){
      const input=(type,points)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:points});
      await input('touchStart',[{x,y}]);
      for(let i=1;i<=10;i++)await input('touchMove',[{x:x+dx*i/10,y:y+dy*i/10}]);
      await input('touchEnd',[]);
    }else{
      await p.mouse.move(x,y);
      await p.mouse.down();
      await p.mouse.move(x+dx,y+dy,{steps:10});
      await p.mouse.up();
    }
    await wait(120);
  }
  // Read the actual WebGL output before compositing the UI. The top-left
  // patch stays outside the orbits; it should change even with time paused.
  async function pixels(){
    return p.evaluate(async()=>{
      const proto=WebGL2RenderingContext.prototype,draw=proto.drawElements;
      let pitch,solar,visible,f;
      proto.drawElements=function(...args){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const loc=k=>this.getUniformLocation(program,k);
        if(loc('solarCenter')&&loc('extent')&&loc('viewMatrix')){
          const read=k=>this.getUniform(program,loc(k));
          pitch=Math.asin(read('viewMatrix')[6]);
          solar=Array.from(read('solarCenter'));
          visible=read('uncovered');
          f=innerHeight*.5/read('extent')[1];
        }
        return draw.apply(this,args);
      };
      window.dispatchEvent(new Event('resize'));
      return new Promise(resolve=>requestAnimationFrame(()=>{
        proto.drawElements=draw;
        const gl=document.querySelector('#sky').getContext('webgl2');
        const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
        const data=new Uint8Array(4*w*h),sky=[];
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
        let hot=0;
        for(let j=0;j<data.length;j+=4){
          if(data[j]>248&&data[j+1]>229&&data[j+2]>170)hot++;
        }
        for(let y=Math.floor(.86*h);y<h;y+=3)for(let x=0;x<.22*w;x+=3){
          sky.push(data[(y*w+x)*4+1]);
        }
        resolve({sky,hot,pitch,solar,visible,f});
      }));
    });
  }
  await openViewer(p,{unexpected:issues});
  await p.waitForSelector('#loading.done',{state:'attached',timeout:16000});
  await wait(420);
  await snap('preview');
  await click('toggle');
  const before=await pixels();
  await drag(width*-.15,height*.13);await snap('drag');
  const after=await pixels();
  const diff=before.sky.filter((v,i)=>Math.abs(v-after.sky[i])>=3).length/before.sky.length;
  console.log('Changed sky samples:',diff);
  assert.ok(diff>.08,'Sky must rotate during paused drag');
  await click('heliocentric');await wait(940);await snap('orbits');
  await p.keyboard.press('Digit3');await wait(1240);await snap('earth');
  const speed=3.9/Math.max(320,Math.min(width,height));
  // Set the Earth at the same elevation as the Sun, independent of the
  // lunar phase that determined the initial inspection camera.
  const pitch=(await pixels()).pitch;
  await drag((1.51-Math.PI+.151)/speed,-pitch/speed);await snap('manual');
  const manualView=await pixels(),manual=manualView.hot;
  assert.ok(manualView.visible>.99);
  assert.ok(Math.abs(manualView.f-width*380/226)<.1,'Sky uses a different perspective lens');
  const cover=async view=>drag(Math.atan(view.solar[0])/speed,-Math.atan(view.solar[1])/speed);
  await click('backlight');await wait(850);await snap('sunrise');
  const preset=await pixels(),lit=preset.hot;
  assert.equal(await p.locator('#backlight').getAttribute('aria-pressed'),'true');
  await cover(preset);await snap('eclipse');
  const covered=await pixels(),eclipsed=covered.hot;
  assert.ok(preset.visible>.99&&covered.visible===0,'Solar disk must be occulted');
  console.log('Bright pixels on manual orbit, backlight preset, occultation:',manual,lit,eclipsed);
  const minimum=mobile?12:60;
  assert.ok(manual>eclipsed+minimum&&lit>eclipsed+minimum);
  assert.equal(await p.locator('#backlight').getAttribute('aria-pressed'),'false');
  await click('alternate');await wait(800);await snap('night');
  await p.keyboard.press('Digit6');await wait(1220);
  await p.keyboard.press('KeyB');await wait(860);await snap('rings');
  if(!mobile){
    await p.keyboard.press('Digit8');await wait(1120);
    await click('backlight');await wait(900);await snap('neptune');
    await p.keyboard.press('Digit0');await wait(1150);await snap('sun');
    if(process.argv.includes('--all')){
      for(const key of ['1','2','4','5','7']){
        await p.keyboard.press('Digit'+key);await wait(1100);
        await click('backlight');await wait(820);
        await snap('lit-'+key);
        assert.equal(await p.locator('#backlight').getAttribute('aria-pressed'),'true');
      }
      for(const n of [2,1]){
        await click('scale');await p.click('#scaleMenu button:nth-child('+n+')');await wait(1200);
        await p.keyboard.press('Digit3');await wait(1100);await click('backlight');await wait(850);
        await snap('earth-scale-'+n);
        const frame=await pixels(),exposed=frame.hot;
        await cover(frame);
        const hidden=(await pixels()).hot;
        console.log('Solar visibility in mode',n,exposed,hidden);
        assert.ok(exposed>hidden+12);
      }
    }
  }
  assert.deepEqual(issues,[]);
} finally {await browser.close()}
