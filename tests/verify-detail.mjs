// Test projected geometry and pixels independently of labels and UI state.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import {Vector3,Matrix4} from 'three';
import {openViewer} from './viewer.mjs';
import {zoomStep} from '../src/core/navigation.mjs';

for(const fps of [30,60,120]){
  let near=1,far=1;
  for(let j=0;j<fps*2;j++){
    const prev=near;
    near=zoomStep(near,1/64,1/fps);
    far=zoomStep(far,64,1/fps);
    assert.ok(near<=prev&&near/prev>=Math.exp(-.230001));
    assert.ok(Math.abs(near*far-1)<1e-8,'Asymmetric zoom');
  }
  assert.equal(far,64);
}
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const width=1440,height=860,errors=[];
try{
  await mkdir('test-output',{recursive:true});
  const p=await browser.newPage({viewport:{width,height}});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||m.text().includes('无法加载细节贴图'))errors.push(m.text().slice(0,800))});
  await p.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements;
    gl.drawElements=function(){
      if(window.measureWorld){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const key=name=>this.getUniformLocation(program,name);
        const get=name=>this.getUniform(program,key(name));
        if((key('albedo')||key('surfaceMap'))&&key(measureWorld)){
          const v=get('modelViewMatrix'),f=get('projectionMatrix');
          const r=Math.hypot(v[0],v[1],v[2]),d=-v[14];
          window.result={v:[...v],f:[...f],radius:innerHeight*f[5]*r*.5/Math.sqrt(d*d-r*r),
            x:(1+v[12]*f[0]/d-f[8])*innerWidth/2,y:(1-v[13]*f[5]/d+f[9])*innerHeight/2};
          if(key('eclipseCount')){
            result.shadows=Array.from({length:get('eclipseCount')},(_,i)=>[...get('eclipse['+i+']')]);
            result.sun=[...get('sunward')];result.polar=get('polar');
          }
        }
      }
      return draw.apply(this,arguments);
    };
  });
  const wait=t=>p.waitForTimeout(t);
  const sample=(mode='stormCentre',pins=[])=>p.evaluate(async({mode,pins})=>{
    window.result=null;window.measureWorld=mode;
    window.dispatchEvent(new Event('resize'));await new Promise(requestAnimationFrame);
    window.measureWorld=null;
    if(pins.length){
      const g=document.querySelector('#sky').getContext('webgl2'),rgb=new Uint8Array(4);
      const read=(x,y)=>{g.readPixels(Math.round(x),innerHeight-1-Math.round(y),1,1,g.RGBA,g.UNSIGNED_BYTE,rgb);return rgb[0]+rgb[1]+rgb[2]};
      result.pixels=pins.map(([x,y])=>[read(x,y),read(x-46,y),read(x+46,y)]);
      result.gl=g.getError();
    }
    return result;
  },{mode,pins});
  const burst=async(x,y,scale)=>{
    const n=Math.ceil(Math.abs(Math.log(scale))/.405);
    await p.evaluate(({x,y,deltaY,n})=>{
      const el=document.querySelector('#sky');
      for(let i=0;i<n;i++)el.dispatchEvent(new WheelEvent('wheel',{clientX:x,clientY:y,deltaY,bubbles:true,cancelable:true}));
    },{x:Math.round(x),y:Math.round(y),deltaY:-Math.log(scale)/(.00124*n),n});
  };
  const stamp='at=20270102T12:24:00';
  await openViewer(p,{unexpected:errors});
  const url=new URL(p.url());
  const go=async(view,date=stamp)=>{
    await p.goto(new URL('?'+view+'&'+date,url).href);
    await p.waitForSelector('#loading.done',{state:'attached',timeout:36000});await wait(1350);
    assert.deepEqual(errors,[]);
  };
  await go('view=jupiter&detail=shadows');
  const j=await sample();
  assert.equal(j.shadows.length,2,'double transit');
  const pins=j.shadows.map(c=>{
    const m=new Vector3(...c),L=new Vector3(...j.sun);
    const s=m.clone(),dir=L.clone();
    s.y/=j.polar;dir.y/=j.polar;dir.normalize();
    // Use the sunward (near) intersection of the incoming shadow ray.
    const t=s.dot(dir)-Math.sqrt(1-s.clone().cross(dir).lengthSq());
    const point=s.addScaledVector(dir,-t);point.y*=j.polar;
    point.applyMatrix4(new Matrix4().fromArray(j.v)).applyMatrix4(new Matrix4().fromArray(j.f));
    return [(1+point.x)*width/2,(1-point.y)*height/2];
  });
  const frame=await sample('stormCentre',pins);
  console.log('Io and Europa, shadow centres vs. adjacent clouds',pins,frame.pixels);
  assert.equal(frame.gl,0);
  for(const [centre,left,right] of frame.pixels)assert.ok(centre<135&&Math.min(left,right)>centre+120);
  await p.screenshot({path:'test-output/double-transit.jpg',quality:96});
  await p.keyboard.press('r');await wait(1200);
  const from=await sample();
  assert.ok(from?.radius>4);
  const zoom=height*1.48/from.radius;
  await burst(from.x,from.y,zoom);await wait(1700);
  const close=await sample();
  console.log('Map to Jupiter, px',from.radius,close?.radius,'shadows',close?.shadows.length);
  assert.ok(close.radius>height*1.2,'Map stopped before telephoto');
  assert.equal(close.shadows.length,2,'Direct map approach lost the shadows');
  await burst(from.x,from.y,1/zoom);await wait(1750);
  const back=await sample();
  const drift=Math.hypot(back.x-from.x,back.y-from.y,back.radius-from.radius);
  console.log('Reverse zoom drift',drift);
  assert.ok(drift<1.6);
  await go('view=sun');
  const sun=await sample('umbra');
  await burst(sun.x,sun.y,.62);await wait(950);
  assert.ok(await p.isHidden('#tripTitle'),'Keep the Sun and planets in one continuous local camera');
  const receding=await sample('umbra');
  assert.ok(Math.abs(receding.radius/sun.radius-.62)<.02,'Sun did not recede at the wheel ratio');
  await burst(sun.x,sun.y,4);await wait(1950);
  const home=await sample('umbra');
  assert.ok(await p.isVisible('#tripControls')&&await p.isHidden('#tripTitle'));
  console.log('Solar close-up reverse zoom',home.radius/sun.radius);
  assert.ok(Math.abs(home.radius/sun.radius-2.48)<.02,'Dropped wheel travel at the boundary');
  const brightness=[];
  for(const hour of ['15','19']){
    await go('view=moon','at=20260303T'+hour+':30:00');
    const moon=await sample('parentDir');
    assert.ok(moon?.radius>150,'Lunar shader missing in inspection');
    const region=await sample('parentDir',[[moon.x,moon.y]]);
    brightness.push(region.pixels[0].reduce((a,b)=>a+b,0));
    await p.screenshot({path:'test-output/lunar-shadow-'+hour+'.jpg',quality:95});
  }
  console.log('Lunar disk before and during Earth shadow',brightness);
  assert.ok(brightness[1]>0&&brightness[1]<brightness[0]*.48,'Earth shadow missing on the Moon');
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
