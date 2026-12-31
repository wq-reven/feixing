import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {Vector3,PerspectiveCamera} from 'three';
import {openViewer} from './viewer.mjs';
import {LY,R0,solarDiameter,stages,lastStop,cosmicZoom,validCosmic,tourDuration} from '../src/core/cosmic-zoom.mjs';
import {localGroup} from '../src/astronomy/local-group.mjs';
import {equatorialToScene} from '../src/astronomy/ephemeris.mjs';
import {galacticFrame,galacticCenter,galacticVelocity} from '../src/astronomy/frames.mjs';
import {AU} from '../src/astronomy/orbits.mjs';

const mobile=process.argv.includes('--mobile');
const width=mobile?390:1280,height=mobile?844:780;
assert.ok(Math.abs(LY-63241.08)<.01);
assert.ok(R0>26500&&R0<26700);
assert.ok(new Vector3(0,0,-1).applyQuaternion(galacticFrame).distanceTo(galacticCenter)<1e-9);
assert.ok(new Vector3(-1,0,0).applyQuaternion(galacticFrame).distanceTo(galacticVelocity)<1e-9);
const data=await readFile(new URL('../assets/data/neighbours.bin',import.meta.url));
assert.equal(data.length,19463*8);
const proximaDistance=Math.hypot(data.readInt16LE(0),data.readInt16LE(2),data.readInt16LE(4))*3.26156/375;
assert.ok(proximaDistance>4.21&&proximaDistance<4.25);
// Independent J2000 directions, allowing for the different choices of
// centroid within the irregular Clouds. The Sun is at the origin.
const checks={m31:[10.6847,41.269,2482047],m33:[23.462,30.66,2739710],
  lmc:[80.89,-69.76,161741],smc:[13.18,-72.83,203652]};
for(const item of localGroup){
  const [a,d,range]=checks[item.id],ra=a*Math.PI/180,dec=d*Math.PI/180;
  const icrs=equatorialToScene(new Vector3(Math.cos(ra)*Math.cos(dec),Math.sin(ra)*Math.cos(dec),Math.sin(dec)));
  assert.ok(Math.abs(item.pos.length()-range)<1);
  assert.ok(item.pos.clone().applyQuaternion(galacticFrame).angleTo(icrs)<.004,item.id+' direction');
  assert.ok(Math.abs(item.rotation.length()-1)<1e-9);
}

const observer=cosmicZoom(),camera=new PerspectiveCamera(),earth=new Vector3(32,0,0),origin=new Vector3();
camera.rotation.y=2;
const start={x:.61,y:.49,dist:28,target:earth};
observer.begin(3,start,camera,1400,width,height,1);
const at=n=>{
  observer.seek(n,true);
  return observer.frame(width,height,earth,origin);
};
const a=at(0);
assert.ok(Math.abs(a.dist-start.dist)<1e-8&&a.camera.quaternion.angleTo(camera.quaternion)<1e-6);
let prev=0,last=null;
for(let i=0;i<=lastStop*100;i++){
  const frame=at(i/100);
  assert.ok(frame.span>prev&&(!prev||frame.span/prev<1.12));
  if(last)assert.ok(frame.camera.quaternion.angleTo(last)<.035,'camera cut');
  last=frame.camera.quaternion.clone();prev=frame.span;
  if(i>=480)assert.equal(frame.skyWeight,0,'old sky must be gone');
  if(i<=640)assert.equal(frame.neighbourWeight,0,'Companions appeared before the Milky Way reveal');
  if(i>=690)assert.equal(frame.neighbourWeight,1,'Companions missing from the local map');
}
assert.ok(Math.abs(at(2).span-134)<1e-6);
assert.ok(Math.abs(at(4).span/LY-26)<1e-6);
// Project the catalogue entry, and a far source initially on exactly the
// same ray. Rotation moves both. Translation separates only the near one.
const [proxima,sirius]=[0,8].map(i=>new Vector3(...[0,2,4].map(k=>data.readInt16LE(8*i+k)*3.26156/375))
  .applyQuaternion(galacticFrame).multiplyScalar(LY*AU));
assert.ok(Math.abs(sirius.length()/(LY*AU)-8.60)<.02);
let crossing;
for(const fps of [24,60,120]){
  observer.seek(3,true);observer.toggle();
  let far,delta=0,entry,exit,lastProxima,peakSpeed=0;
  const entered=new Map();
  for(let i=0;i<fps*18;i++){
    observer.advance(1/fps);
    const view=observer.frame(width,height,earth,origin).camera;
    const pin=proxima.clone().project(view);
    if(pin.z<1&&Math.abs(pin.x)<1&&Math.abs(pin.y)<1){
      if(lastProxima)peakSpeed=Math.max(peakSpeed,fps*Math.hypot(
        (pin.x-lastProxima.x)*width/2,(pin.y-lastProxima.y)*height/2));
      lastProxima=pin;
    }
    for(const star of [proxima,sirius]){
      if(entered.has(star))continue;
      const projected=star.clone().applyMatrix4(view.matrixWorldInverse);
      if(projected.z>=0)continue;
      projected.applyMatrix4(view.projectionMatrix);
      if(Math.abs(projected.x)<1&&Math.abs(projected.y)<1)entered.set(star,(i+1)/fps);
    }
    const pt=sirius.clone().applyMatrix4(view.matrixWorldInverse);
    if(pt.z>=0)continue;
    pt.applyMatrix4(view.projectionMatrix);
    if(Math.abs(pt.x)>1||Math.abs(pt.y)>1)continue;
    if(!far){
      far=sirius.clone().sub(view.position).normalize().multiplyScalar(LY*AU*1e4).add(view.position);
      entry=pt.x;
    }
    delta=Math.max(delta,Math.abs(pt.x-far.clone().project(view).x));
    exit=pt.x;
    if((i+1)===fps*13){
      if(crossing)assert.ok(crossing.distanceTo(pt)<1e-6,'frame rate must not change the stellar track');
      crossing=pt.clone();
    }
  }
  assert.ok(entered.get(proxima)>1.5&&entered.get(proxima)<3&&entered.get(sirius)>8&&entered.get(sirius)<13,
    'The Proxima system should enter before Sirius at '+fps+' fps');
  assert.ok(peakSpeed<height*.55,'Proxima entered too quickly at '+fps+' fps');
  assert.ok(entry<-.55&&Math.abs(exit)<.16&&delta>.55,'Edge entry and gentle parallax at '+fps+' fps');
}
assert.ok(crossing);
assert.ok(at(6).target.clone().normalize().angleTo(galacticCenter)<1e-6);
assert.ok(Math.abs(at(6).target.length()/(LY*AU)-R0)<1e-6);
assert.equal(at(4).sunMarkerWeight,1);
assert.ok(at(4.18).sunMarkerWeight>0&&at(4.18).sunMarkerWeight<1);
for(const n of [4.4,4.55,5,6])assert.equal(at(n).sunMarkerWeight,0);
observer.current.measuring=true;
assert.equal(at(6).sunMarkerWeight,1);
assert.ok(at(6.45).sunMarkerWeight>0&&at(6.45).sunMarkerWeight<1);
for(const level of [6.55,6.8,7,7.5,8]){
  const frame=at(level);
  assert.ok(frame.stage>=7&&frame.sunMarkerWeight===0,'Sun glow on the galaxy map');
}
at(6);
const saved=observer.snapshot();
assert.ok(validCosmic(saved)&&!validCosmic({...saved,level:Infinity}));
observer.reset();observer.restore(saved);
assert.deepEqual(observer.snapshot(),saved);
observer.seek(0);
observer.advance(.06);
const turning=observer.current.level;
observer.wheel(1.09);observer.advance(.04);
assert.ok(observer.current.level>turning,'wheel must interrupt a longer zoom at the current position');
observer.seek(2);observer.advance(.04);observer.toggle();
assert.ok(!observer.moving,'pause should work between any two stops');
assert.equal(tourDuration,217);
for(const speed of [1,.5,2]){
  observer.seek(0,true);observer.toggle();
  assert.equal(observer.pace,speed);
  let i=0,previousSpan=0;
  while(observer.moving&&i<(tourDuration+1)*60/speed){
    observer.advance(1/60);i++;
    const seconds=i*speed/60;
    if(seconds<84||seconds>103)continue;
    const {level,span}=observer.frame(width,height,earth,origin);
    if(seconds===84||seconds===95||seconds===103){
      assert.ok(Math.abs(level-(seconds===84?5:seconds===95?6:7))<1e-5,'wrong galactic waypoint at '+seconds);
    }
    // Check the on-screen scale, including frames on either side of the
    // former pauses. A non-zero timeline step can still hide a long ease.
    if(previousSpan)assert.ok(Math.log(span/previousSpan)*60/speed>.09,'galactic slowdown at '+seconds);
    previousSpan=span;
  }
  assert.ok(Math.abs(i*speed/60-tourDuration)<.04);
  assert.equal(observer.current.level,lastStop);
  observer.cyclePace();
}

const ratio=100000*LY/solarDiameter;
assert.ok(Math.abs(ratio/6.8e11-1)<.001,'Sun to optical Milky Way diameter');
const localHeading=at(7).camera.quaternion.clone();
const fullGroup=at(8);
const unit=LY*AU;
const centre=localGroup[0].pos.clone().applyQuaternion(galacticFrame).multiplyScalar(unit);
const from=origin.clone().applyMatrix4(fullGroup.camera.matrixWorldInverse);
const to=centre.clone().applyMatrix4(fullGroup.camera.matrixWorldInverse);
assert.ok(fullGroup.camera.quaternion.angleTo(localHeading)<1e-6);
assert.ok(Math.abs(to.distanceTo(from)/(unit*1e5)-24.82)<.005,'The ruler spans the actual 3D separation');
const aPin=from.clone().applyMatrix4(fullGroup.camera.projectionMatrix);
const bPin=to.clone().applyMatrix4(fullGroup.camera.projectionMatrix);
assert.ok(Math.abs(aPin.x+bPin.x)<1e-6&&Math.abs(aPin.y+bPin.y-.08)<1e-6,
  'The perspective view should frame the two ends symmetrically');
for(const n of [1.2,2.2,3.4,4.3,4.9,5.9,6.25]){
  const before=at(n).span;
  observer.wheel(10,true);
  for(let i=0;i<300&&observer.moving;i++)observer.advance(1/60);
  const after=observer.frame(width,height,earth,origin).span;
  assert.ok(Math.abs(after/before-10)<1e-5,'decade step at '+n);
  observer.wheel(.1,true);
  for(let i=0;i<300&&observer.moving;i++)observer.advance(1/60);
  assert.ok(Math.abs(observer.frame(width,height,earth,origin).span/before-1)<1e-5);
}

const directory='test-output/milkyway-model';
await mkdir(directory,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const p=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1});
  const errors=[],requests=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,600))});
  p.on('request',r=>{if(/galactic-disc|neighbours|galaxy-light.*\.webp/.test(r.url()))requests.push(r.url())});
  const key=k=>p.keyboard.press(k);
  const click=selector=>p.locator(selector)[mobile?'tap':'click']({timeout:7500});
  const wait=t=>p.waitForTimeout(t);
  const level=()=>p.evaluate(end=>parseFloat(document.querySelector('#tripStops').style.getPropertyValue('--step'))*end/100,lastStop);
  const settle=async n=>{
    await p.waitForFunction(([n,end])=>Math.abs(parseFloat(document.querySelector('#tripStops').style.getPropertyValue('--step'))*end/100-n)<.00001,[n,lastStop],{timeout:30000});
    await wait(350);
    assert.deepEqual(errors,[]);
  };
  const shot=async name=>{
    await p.mouse.move(2,height*.4);
    await p.screenshot({path:directory+'/'+(mobile?'phone':'desktop')+'-'+name+'.jpg',quality:95});
  };
  async function pinch(from,to){
    const session=await p.context().newCDPSession(p);
    const input=(type,r)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:r?[-1,1].map((sign,id)=>({x:width*.5+sign*r,y:height*.4,id})):[]});
    await input('touchStart',from);
    for(let i=1;i<=7;i++){await input('touchMove',from+(to-from)*i/7);await wait(38)}
    await input('touchEnd',0);
    await session.detach();
  }
  // Sample the actual WebGL back buffer before compositing any DOM markers.
  const sample=()=>p.evaluate(async()=>{
    window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const gl=document.querySelector('canvas').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,raw=new Uint8Array(w*h*4);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,raw);
    let flux=0,hot=0,cloud=0,sky=0,stars=0,brightStars=0,outerStars=0;
    for(let i=0;i<raw.length;i+=4){
      const sum=raw[i]+raw[i+1]+raw[i+2];
      flux+=sum;
      if(sum>725)hot++;
      if(sum>90)cloud++;
      if(sum<25)sky++;
      if(sum>220&&i>12*w&&i<raw.length-12*w){
        const blue=raw[i+2];
        if(blue>raw[i-2]&&blue>=raw[i+6]&&blue>raw[i+2-4*w]&&blue>=raw[i+2+4*w]){
          const prominence=4*blue-raw[i-10]-raw[i+14]-raw[i+2-12*w]-raw[i+2+12*w];
          if(prominence>150){
            stars++;
            if(Math.abs((i/4%w)/w-.5)>.21)outerStars++;
          }
          if(prominence>360)brightStars++;
        }
      }
    }
    const s=document.querySelector('[data-pin=sun]:not([hidden])')?.getBoundingClientRect();
    let peak=0;
    if(s){
      const x=Math.round(s.x*w/innerWidth),y=Math.round(h-s.y*h/innerHeight);
      for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++)peak=Math.max(peak,raw[4*((y+j)*w+x+i)]);
    }
    return {flux,peak,stars,brightStars,outerStars,hot:hot/(w*h),cloud:cloud/(w*h),sky:sky/(w*h),error:gl.getError()};
  });
  await openViewer(p,{timeout:65000});
  await p.waitForSelector('#loading.done',{state:'attached',timeout:40000});
  assert.ok(await p.isHidden('#tripMeasure'));
  assert.deepEqual(requests,[],'the root view must not request galaxy assets');
  if(mobile){
    await click('#focus');await click('#exploreTab');await click('[data-mode=galaxy]');
  }else await key('KeyZ');
  await p.waitForSelector('#tripControls[data-stage=earth]');
  await p.waitForSelector('#tripWidth');
  const [heading,scale]=await p.locator('#tripTitle strong,#tripWidth').evaluateAll(
    nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
  assert.ok(heading.right<scale.left&&scale.right<=width&&scale.top<heading.bottom&&scale.bottom>heading.top);
  await wait(400);
  await p.mouse.move(24,180);
  await click('#tripPlay');await wait(240);
  assert.ok(await p.isHidden('#tripWidth'));
  const paused=await level();await wait(340);
  assert.equal(await level(),paused);
  assert.equal(await p.innerText('#clockMode'),'此刻');
  for(const label of ['0.5×','2×','1×']){
    await click('#tripPace');
    assert.equal(await p.innerText('#tripPace'),label);
    assert.equal(await p.innerText('#clockMode'),'此刻');
    assert.equal(await level(),paused);
  }
  assert.equal(requests.length,3);
  assert.equal(requests.filter(url=>/galaxy-light.*\.webp/.test(url)).length,1,'Share one optical map across the local and Virgo views');
  if(mobile)await pinch(112,40);
  else{await p.mouse.move(width*.5,height*.42);await p.mouse.wheel(0,360)}
  await wait(700);
  assert.ok(await level()>paused+.008);
  await click('#tripPace');await click('#tripPace');
  let orion;
  for(const n of [1,2,3,4,5,6]){
    const [id,name]=stages[n];
    await click('[data-stop='+id+']');await settle(n);
    assert.equal(await p.innerText('#tripTitle strong'),name);
    assert.ok(await p.isHidden('.tripScale')&&await p.isHidden('#tripTitle small'));
    assert.doesNotMatch(await p.innerText('#galaxyPins'),/光年|直径/);
    if(n>=3)assert.equal(await p.isVisible('[data-pin=sun] .caption'),n<=4);
    if(n===4)assert.equal(await p.innerText('[data-pin=star0] .caption span'),'三体');
    if(n===5)assert.match(await p.innerText('#galaxyPins'),/猎户座旋臂/);
    if(n===4||n===5){
      const field=await sample();
      console.log(stages[n][1],field);
      assert.equal(field.error,0);
      assert.ok(field.stars>45,'Stellar peaks missing at '+stages[n][1]);
      if(n===5){
        orion=field;
        assert.ok(field.cloud>.25,'Stellar points visible but spiral arm missing');
        if(!mobile)assert.ok(field.brightStars>1500,'Too few resolved stars across the arm');
      }
    }
    await shot(id);
  }
  await click('#tripMeasure');
  await p.waitForSelector('.tripScale');
  assert.equal(await p.innerText('#tripTitle'),'银河系');
  assert.match(await p.innerText('#galaxyPins'),/2.66 万光年/);
  assert.match(await p.innerText('#galaxyPins'),/银心/);
  assert.doesNotMatch(await p.innerText('#galaxyPins'),/仙女座星系|三角座星系|麦哲伦星云/);
  const face=await sample();
  assert.equal(face.error,0);
  assert.ok(face.peak>220&&face.hot<.06&&face.cloud>.05&&face.sky>.32,JSON.stringify(face));
  if(!mobile)assert.ok(face.brightStars<orion.brightStars*.15,'Stars did not blend into the wide disc');
  await click('#orbits');const clean=await sample();
  assert.equal(clean.error,0);
  assert.equal(face.flux,clean.flux,'Planet orbit toggle must not draw a line across the galaxy');
  assert.ok(clean.peak>220,'Sun marker disappeared along with the galactic orbit');
  await click('#orbits');
  await click('#names');await wait(200);
  assert.equal(await p.locator('#galaxyPins > div:visible').count(),0);
  await click('#names');await wait(200);
  await p.mouse.move(width*.5,height*.6);await p.mouse.down();
  await p.mouse.move(width*.5,height*.6-Math.min(width,height)*(mobile?.8:.665)/3.35,{steps:5});
  await p.mouse.up();await wait(550);
  const edge=await sample();
  assert.ok(edge.cloud<face.cloud*.6,'a three-dimensional disc should narrow edge-on');
  await shot('edge');
  await key('BracketLeft');await wait(710);
  assert.equal(await p.getAttribute('#tripControls','data-stage'),'galaxy');
  assert.equal(await p.getAttribute('#tripMeasure','aria-pressed'),'true','restore the measurement preference with the view');
  await click('[data-stop=local]');await settle(7);
  assert.ok(await p.isHidden('[data-pin=sun] .caption'));
  assert.equal(await p.innerText('[data-pin=mw] .caption span'),'银河系');
  assert.ok(await p.isVisible('[data-pin=mw] .caption'));
  const distant=await sample();
  console.log('银河系近邻',distant);
  assert.ok(distant.hot<.00015&&distant.cloud>.009,'Distant disc missing or covered in saturated spots');
  const captions=await p.innerText('#galaxyPins');
  for(const text of ['仙女座星系','大麦哲伦星云','小麦哲伦星云','三角座星系','248 万光年','16.2 万光年','20.4 万光年','274 万光年']){
    assert.ok(captions.includes(text),text+' missing');
  }
  const cores=await p.evaluate(async()=>{
    window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const gl=document.querySelector('canvas').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    return Array.from(document.querySelectorAll('#galaxyPins .external:not([hidden])'),node=>{
      const box=node.getBoundingClientRect();
      const pix=new Uint8Array(4*9*9);
      gl.readPixels(Math.round(box.left*w/innerWidth)-4,Math.round(h-box.top*h/innerHeight)-4,9,9,gl.RGBA,gl.UNSIGNED_BYTE,pix);
      return [node.dataset.pin,pix.filter((_,i)=>i%4<3).reduce((sum,c)=>sum+c,0)];
    });
  });
  assert.equal(cores.length,5);
  for(const [name,flux] of cores)assert.ok(flux>660,name+' missing from the WebGL frame');
  await shot('local');
  await click('[data-stop=group]');await settle(8);
  assert.ok(await p.isHidden('[data-pin=sun] .caption'));
  assert.equal(await p.getAttribute('#tripControls','data-stage'),'group');
  assert.match(await p.innerText('#galaxyPins'),/仙女座星系/);
  assert.match(await p.innerText('#galaxyPins'),/银河系/);
  assert.equal((await p.getAttribute('#groupRuler path:last-child','d')).split('M').length,25);
  if(!mobile){
    await key('KeyI');
    await p.waitForSelector('body.immersive [data-pin=m31] .caption');
    assert.ok(await p.isVisible('[data-pin=mw] .caption'));
    assert.ok(await p.isHidden('#groupRuler')&&await p.isHidden('.tripScale'));
    await key('KeyL');
    await p.waitForSelector('[data-pin=m31] .caption',{state:'hidden'});
    await key('KeyL');
    await p.waitForSelector('[data-pin=m31] .caption');
    await key('KeyI');
    await p.waitForSelector('#groupRuler');
  }
  await click('#tripMeasure');
  await p.waitForSelector('#groupRuler',{state:'hidden'});
  assert.doesNotMatch(await p.innerText('#galaxyPins'),/光年|直径/);
  await shot('group');
  await click('[data-stop=virgo]');await settle(9);
  assert.equal(await p.getAttribute('#tripControls','data-stage'),'virgo');
  assert.ok(await p.isHidden('[data-pin=sun] .caption'));
  const cluster=await sample();
  assert.ok(cluster.error===0&&cluster.stars>100&&cluster.sky>.3,'Missing compact galaxy cores or dark sky at Virgo');
  await shot('virgo');
  if(!mobile){
    // Four seconds into the pullback Virgo is already small. The two
    // outer strips should still contain a resolved background population.
    await click('#tripPlay');
    await p.waitForFunction(end=>parseFloat(document.querySelector('#tripStops').style.getPropertyValue('--step'))*end/100>=9.17,lastStop);
    assert.ok(await p.isHidden('#tripPlay')&&await p.isVisible('#tripTitle strong'));
    assert.match(await p.innerText('#tripWidth'),/^[\d,.]+ [万亿]光年$/);
    await p.mouse.move(28,220);
    await p.waitForSelector('#tripPlay');
    await click('#tripPlay');await wait(350);
    assert.ok(await level()<9.27,'Missed the Virgo pullback');
    const deepField=await sample();
    console.log('室女座星系团外围',deepField.outerStars);
    assert.ok(deepField.error===0&&deepField.outerStars>300&&deepField.sky>.5,'Lost the deep field outside Virgo');
    await shot('virgo-background');
  }
  for(const [stop,n] of [['laniakea',10],['web',11]]){
    await click('[data-stop='+stop+']');await settle(n);
    assert.equal(await p.getAttribute('#tripControls','data-stage'),stop);
    const pic=await sample();
    assert.ok(pic.error===0&&pic.stars>100&&pic.sky>.1,'Missing web at '+stop);
    assert.match(await p.innerText('#galaxyPins'),n===10?/巨引源区域/:/拉尼亚凯亚/);
    if(!mobile){
      await key('KeyI');
      await p.waitForSelector('body.immersive #galaxyPins :is([data-pin^=cluster],[data-pin=laniakea]):not([hidden]) .caption');
      assert.ok(await p.isHidden('#tripControls'));
      await key('KeyI');
      await p.waitForSelector('#tripControls');
    }
    await shot(stop);
  }
  await click('[data-stop=galaxy]');await settle(6);
  assert.ok(await p.isHidden('[data-pin=sun] .caption'));
  await click('#tripMeasure');
  await p.waitForSelector('[data-pin=sun] .caption');
  assert.ok(await p.isVisible('[data-pin=sun] .caption'));
  assert.ok(await p.isHidden('[data-pin=mw] .caption'));
  if(mobile)await pinch(40,125);
  else{await p.mouse.move(width*.4,height*.35);await p.mouse.wheel(0,-385)}
  await wait(800);assert.ok(await level()<5.9);
  await key('KeyR');await wait(700);
  assert.ok(await p.isVisible('#tripControls')&&await p.isHidden('#tripTitle'));
  assert.equal(await p.innerText('#focus span'),'全景视角');
  if(!mobile){
    await p.mouse.move(width*.51,height*.44);
    for(let i=0;i<6;i++){await p.mouse.wheel(0,315);await wait(90)}
    await p.waitForSelector('body.cosmic #tripControls');
    assert.ok(await level()>1);
    await key('KeyR');await wait(720);
    await key('Digit3');await wait(1250);
    await p.mouse.move(width*.65,height*.48);await p.mouse.wheel(0,345);
    await wait(810);
    assert.ok(await p.isHidden('#tripTitle'),'Earth must pass through the local map before a Galactic zoom');
    assert.equal(await p.innerText('#focus span'),'地球');
    await p.mouse.wheel(0,-365);await p.mouse.wheel(0,-365);
    await wait(810);
    assert.equal(await p.innerText('#focus span'),'地球');
    await key('Digit0');await wait(1280);
    await key('KeyZ');await wait(350);await key('KeyZ');await wait(100);
    assert.equal(await p.getAttribute('#tripControls','data-stage'),'sun');
    assert.ok(await p.isHidden('.tripScale'));
    await click('#tripMeasure');await p.waitForSelector('.tripScale');
    const read=async()=>Number((await p.innerText('.tripScale em')).split('× ')[1].replaceAll(',',''));
    const before=await read();
    assert.ok(before>1&&before<10);
    await shot('sun');
    await click('.tripScale button:last-child');await wait(1300);
    assert.ok(Math.abs(await read()/before-10)<.17);
    await click('.tripScale button:first-child');await wait(1300);
    assert.ok(Math.abs(await read()/before-1)<.03);
  }
  // Exercise the same camera from the short link. Make the virtual frame
  // intervals reproducible, including on software WebGL in a headless tab.
  await p.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window);
    let last=-1,clock=performance.now();
    window.requestAnimationFrame=cb=>raf(t=>{
      if(last!==t){last=t;clock+=1000/30}
      cb(clock);
    });
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElementsInstanced,points=gl.drawArrays;
    gl.drawArrays=function(...args){
      if(args[0]===this.POINTS&&args[2]===245760&&!window.armPass){
        window.armPass={offscreen:!!this.getParameter(this.FRAMEBUFFER_BINDING),samples:this.getParameter(this.SAMPLES)};
      }
      return points.apply(this,args);
    };
    gl.drawElementsInstanced=function(...args){
      const program=this.getParameter(this.CURRENT_PROGRAM);
      const shutter=this.getUniformLocation(program,'exposureTime');
      if(shutter)window.lastShutter=this.getUniform(program,shutter);
      return draw.apply(this,args);
    };
  });
  await p.goto(new URL('?explore=stars',p.url()).href,{timeout:65000});
  await p.waitForSelector('#loading.done',{state:'attached'});
  await p.waitForSelector('#tripWidth');
  const openingWidth=await p.innerText('#tripWidth');
  assert.match(openingWidth,/^[\d,.]+ 光年$/);
  const unitOffset=()=>p.locator('#tripWidth').evaluate(label=>
    label.querySelector('span').getBoundingClientRect().left-label.getBoundingClientRect().left);
  const initialOffset=await unitOffset();
  await p.waitForFunction(()=>{
    const pins=[...document.querySelectorAll('#galaxyPins [data-pin]:not([hidden])')].map(el=>el.textContent).join(' ');
    if(!pins.includes('三体')||pins.includes('天狼星'))return false;
    document.querySelector('#tripPlay').click();
    return true;
  });
  await p.waitForSelector('[data-pin=star0] button');
  assert.doesNotMatch(await p.innerText('#galaxyPins'),/南门二|比邻星/);
  assert.equal(await p.locator('[data-pin=star0] button:visible').count(),1);
  assert.equal(await p.locator('[data-pin=star1],[data-pin=star2]').count(),0);
  await shot('centauri');
  await click('#tripPlay');
  await p.waitForFunction(()=>document.querySelector('[data-pin=star8]:not([hidden])'));
  assert.ok(Math.abs(await unitOffset()-initialOffset)<.1,'Keep the unit fixed as the field width gains digits');
  await p.mouse.move(24,180);
  const pass=await p.waitForFunction(()=>{
    const pin=document.querySelector('[data-pin=star8]:not([hidden])');
    if(!pin||+pin.style.opacity<.7)return false;
    const caption=pin.querySelector('.caption');
    const result={
      shutter:window.lastShutter,
      visible:caption.checkVisibility({opacityProperty:true,visibilityProperty:true}),
      name:caption.innerText.trim(),
      width:document.querySelector('#tripWidth').innerText,
      scaleHidden:document.querySelector('.tripScale').hidden&&getComputedStyle(document.querySelector('#groupRuler')).display==='none'
    };
    document.querySelector('#tripPlay').click();
    return result;
  });
  const {shutter,visible,name,scaleHidden,width:passWidth}=await pass.jsonValue();
  assert.ok(shutter>0&&visible&&scaleHidden,'show star names without rulers in motion');
  assert.notEqual(passWidth,openingWidth);
  assert.equal(name,'天狼星');
  await p.waitForFunction(()=>window.lastShutter===0);
  assert.match(await p.innerText('#galaxyPins'),/天狼星/);
  await shot('passage');
  await click('#names');await p.waitForSelector('[data-pin=star8] .caption',{state:'hidden'});
  await click('#names');await p.waitForSelector('[data-pin=star8] .caption');
  assert.ok(await p.isHidden('.tripScale'));
  await click('#tripMeasure');
  await p.waitForSelector('.tripScale');
  assert.match(await p.innerText('[data-pin=star8]'),/8.60 光年/);
  await p.goto(new URL('?explore=orion',p.url()).href,{timeout:65000});
  await p.waitForSelector('#loading.done',{state:'attached'});
  await p.waitForSelector('#tripControls[data-stage=orion]');
  await p.waitForSelector('#tripPlay[aria-label="暂停镜头"]');
  const initial=await level();
  const armPass=await p.evaluate(()=>window.armPass);
  assert.ok(armPass?.offscreen&&armPass.samples<=1,'Spiral stars should use a single-sample framebuffer');
  await p.waitForFunction(([n,end])=>parseFloat(document.querySelector('#tripStops').style.getPropertyValue('--step'))*end/100>n+.01,[initial,lastStop]);
  await click('#tripPlay');
  const stopped=await level();
  await wait(150);
  assert.ok(initial>=5&&stopped<5.51&&stopped===await level(),'Orion preview should play and pause on the regular tour');
  const pausedArm=await sample();
  assert.ok(pausedArm.error===0&&pausedArm.stars>500,'Star light missing after pausing direct playback');
  assert.deepEqual(errors,[]);
  console.log(mobile?'Mobile viewport':'Desktop','galaxy OK',{face,edge});
}finally{await browser.close()}
