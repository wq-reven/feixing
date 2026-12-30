import {chromium} from 'playwright-core';
import {openViewer} from './viewer.mjs';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {bodies,diameterScale} from '../src/astronomy/bodies.mjs';
const mobile=process.argv.includes('--mobile');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const width=mobile?390:1440,height=mobile?844:860;
const issues=[];
try{
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
  const wait=t=>p.waitForTimeout(t);
  const click=id=>p.locator('#'+id)[mobile?'tap':'click']({timeout:9000});
  p.on('pageerror',e=>issues.push(e.message.slice(0,220)));
  p.on('console',m=>{if(m.type()==='error')issues.push(m.text().slice(0,420))});
  await mkdir('test-output',{recursive:true});
  const snap=async name=>{
    assert.deepEqual(issues,[]);
    await p.screenshot({path:'test-output/nav-'+(mobile?'mobile-':'')+name+'.jpg',type:'jpeg',quality:94});
  };
  // Observe the sphere draws, independently of UI labels or camera state.
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements;
    gl.drawElements=function(...args){
      if(window.sampling){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const loc=name=>this.getUniformLocation(program,name);
        if(loc('albedo')&&!loc('extent')){
          const read=name=>this.getUniform(program,loc(name));
          const m=read('modelViewMatrix'),a=read('projectionMatrix');
          const d=-m[14],q=a[15]===1?1:d;
          const units=Math.hypot(...m.slice(0,3));
          window.sampling.push({
            x:(1+(a[0]*m[12]-a[8]*d+a[12])/q)*innerWidth/2,
            y:(1-(a[5]*m[13]-a[9]*d+a[13])/q)*innerHeight/2,
            radius:units*a[5]*innerHeight/(2*q),
            model:units*Math.cbrt(read('polar')),distance:Math.hypot(...m.slice(12,15)),
            basis:Array.from(m.slice(0,12))
          });
        }
      }
      return draw.apply(this,args);
    };
  });
  await openViewer(p);
  await p.waitForSelector('#loading.done',{state:'attached',timeout:24000});
  await click('toggle');await wait(520);
  assert.equal(await p.locator('#scaleMenu button').count(),3);
  assert.equal((await p.locator('.brand').textContent()).trim(),'');
  await snap('home');
  let compare=false;
  async function sample(i=0){
    const rows=await p.evaluate(async()=>{
      window.sampling=[];
      window.dispatchEvent(new Event('resize'));
      await new Promise(requestAnimationFrame);
      const a=window.sampling;window.sampling=null;
      return a;
    });
    const b=bodies[i],size=compare?diameterScale*b.km:b.r*Math.cbrt(b.flat||1);
    const row=rows.find(r=>Math.abs(size-r.model)<.0001);
    assert.ok(row,b.name+' missing '+JSON.stringify(rows).slice(0,400));
    return row;
  }
  const drift=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  async function switchAt(i,free,via='key'){
    const before=await sample(i);
    const speed=await p.innerText('#rate');
    if(via==='menu'){
      await click('focus');
      const options=p.locator('#focusMenu');
      assert.equal(await options.locator('[aria-pressed=true]').innerText(),free?'正常视角':'自由视角');
      await options.getByText(free?'自由视角':'正常视角',{exact:true})[mobile?'tap':'click']();
    }else if(via==='button')await click('fly');
    else await p.keyboard.press('KeyV');
    await wait(330);
    assert.equal(await p.getAttribute('#fly','aria-pressed'),String(free));
    assert.equal(await p.innerText('#rate'),speed);
    const after=await sample(i);
    assert.ok(drift(before,after)<.1&&Math.abs(before.radius-after.radius)<.1,'Switch moved the disk');
    assert.ok(Math.abs(before.distance-after.distance)<.0001,'Switch moved the camera');
    assert.ok(before.basis.every((v,j)=>Math.abs(v-after.basis[j])<.00001),'Switch turned the camera');
    return after;
  }
  const home=await sample();
  if(!mobile){
    const drag=async(x,y,dx,dy,button='left')=>{
      await p.mouse.move(x,y);await p.mouse.down({button});
      await p.mouse.move(x+dx,y+dy,{steps:6});await p.mouse.up({button});
      await wait(280);
    };
    async function zoom(i){
      const b=await sample(i);
      await p.mouse.move(Math.round(b.x),Math.round(b.y));
      await p.mouse.wheel(0,-330);await wait(810);
      const after=await sample(i);
      console.log('Zoom',bodies[i].en,'anchor drift',drift(b,after).toFixed(3),'factor',(after.radius/b.radius).toFixed(3));
      assert.ok(drift(b,after)<1.5&&after.radius/b.radius>1.45);
      return after;
    }
    await zoom(5);
    assert.ok(drift(home,await sample())>28);
    await snap('point');
    const movedFrom=await sample();
    await drag(440,505,125,-57,'right');
    const movedTo=await sample();
    console.log('Pan',movedTo.x-movedFrom.x,movedTo.y-movedFrom.y);
    assert.ok(movedTo.x-movedFrom.x>80&&movedTo.y-movedFrom.y< -35);
    await click('fly');await wait(130);
    const pressed=()=>p.locator('#fly').getAttribute('aria-pressed');
    assert.equal(await pressed(),'true');
    const start=await sample();
    assert.ok(drift(movedTo,start)<1);
    await drag(440,505,45,13);
    const turned=await sample();
    console.log('Look around',drift(start,turned),'distance change',turned.distance-start.distance);
    assert.ok(drift(start,turned)>50&&Math.abs(turned.distance-start.distance)<.01);
    await snap('free');
    for(const code of ['KeyD','KeyE','KeyW']){
      const a=await sample();
      await p.keyboard.down(code);await wait(125);await p.keyboard.up(code);await wait(450);
      const b=await sample();
      console.log(code,'delta',b.x-a.x,b.y-a.y,b.distance-a.distance);
      if(code==='KeyW')assert.ok(b.distance<a.distance-3);
      else assert.ok(drift(a,b)>14);
    }
    await switchAt(0,false);
    await switchAt(0,true,'button');
    await p.keyboard.press('Escape');await wait(1250);
    assert.equal(await pressed(),'false');
    assert.ok(drift(home,await sample())<1);
    await click('heliocentric');await wait(1250);
    await zoom(3);
    await p.keyboard.press('Digit3');await wait(1450);
    const earth=await sample(3);
    await p.keyboard.press('KeyV');await wait(270);
    const released=await sample(3);
    assert.ok(drift(earth,released)<1&&Math.abs(released.radius-earth.radius)<.01);
    await snap('from-earth');
    const stopped=await switchAt(3,false,'button');
    await drag(440,505,45,13);
    const orbited=await sample(3);
    assert.ok(drift(stopped,orbited)<.1&&Math.abs(stopped.radius-orbited.radius)<.1,'Drag must orbit the Earth');
    assert.ok(orbited.basis.some((v,j)=>Math.abs(v-stopped.basis[j])>.01),'Orbit drag had no effect');
    await zoom(3);
    await switchAt(3,true,'menu');
    await switchAt(3,false,'menu');
    await p.keyboard.down('KeyW');await wait(160);
    assert.equal(await pressed(),'true');
    await p.keyboard.press('KeyV');await p.keyboard.up('KeyW');
    const halted=await sample(3);await wait(420);
    assert.equal(await pressed(),'false');
    assert.ok(Math.abs(halted.distance-(await sample(3)).distance)<.0001,'Residual velocity after exit');
    await p.keyboard.press('Digit3');await wait(1250);
    for(let i=0;i<5;i++)await click('earthIn');
    await wait(1150);
    await p.keyboard.press('KeyV');await wait(350);
    const detail=await switchAt(3,false);
    await p.mouse.move(860,450);await p.mouse.wheel(0,330);await wait(840);
    const wider=await sample(3);
    assert.ok(wider.radius<detail.radius*.7,'Telephoto zoom-out after flight');
    await p.mouse.wheel(0,-330);await wait(950);
    const restored=await sample(3);
    assert.ok(drift(detail,restored)<.2&&Math.abs(detail.radius-restored.radius)<.2,'Telephoto zoom round trip');
    await p.keyboard.press('KeyR');await wait(1200);
    await click('scale');await snap('scales');
    await p.locator('#scaleMenu button').nth(1).click();await wait(1250);compare=true;
    await zoom(6);
    await p.keyboard.press('KeyV');
    const r=(await sample()).radius;
    await p.keyboard.down('w');await wait(190);await p.keyboard.up('w');await wait(420);
    assert.ok((await sample()).radius>r*1.1);
  }else{
    const cdp=await p.context().newCDPSession(p);
    const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    const positions=t=>[{id:1,x:90-t*12,y:276+t*22},{id:2,x:200+t*52,y:276+t*22}];
    await touch('touchStart',positions(0));
    for(let i=1;i<=8;i++)await touch('touchMove',positions(i/8));
    await touch('touchEnd',[]);await wait(780);
    const pinched=await sample();
    console.log('Pinch ratio',pinched.radius/home.radius,'pan',pinched.x-home.x,pinched.y-home.y);
    assert.ok(pinched.radius>home.radius*1.4&&pinched.x>home.x+16);
    await click('fly');await wait(220);
    assert.equal(await p.locator('#fly').getAttribute('aria-pressed'),'true');
    await snap('free');
    await switchAt(0,false,'button');
    await touch('touchStart',positions(0));
    for(let i=1;i<=8;i++)await touch('touchMove',positions(i/8));
    await touch('touchEnd',[]);await wait(780);
    assert.ok((await sample()).radius>pinched.radius*1.4,'Pinch after leaving free flight');
    await switchAt(0,true,'menu');
    await switchAt(0,false,'menu');
    await click('home');await wait(1100);
    assert.ok(drift(home,await sample())<1);
  }
  for(const [w,h] of (mobile?[[390,844],[320,568],[844,390]]:[[1440,860],[1051,700],[900,600],[800,510],[720,590],[640,395]])){
    await p.setViewportSize({width:w,height:h});await wait(180);
    const boxes=await p.evaluate(()=>['#calendar','#timeControls','.view','#tripControls'].map(sel=>document.querySelector(sel).getBoundingClientRect().toJSON()));
    for(let a=0;a<boxes.length;a++)for(let b=a+1;b<boxes.length;b++){
      const p=boxes[a],q=boxes[b];
      assert.ok(p.right<=q.x||p.x>=q.right||p.bottom<=q.y||p.y>=q.bottom,'Footer overlap at '+w+'x'+h);
    }
  }
  assert.deepEqual(issues,[]);console.log('Navigation checks passed.');
}finally{await browser.close()}
