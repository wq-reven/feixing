import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {loadKernel} from '../src/astronomy/ephemeris.mjs';
import {openViewer,referenceDate} from './viewer.mjs';
import {bodies,diameterScale,mapKm} from '../src/astronomy/bodies.mjs';
import {DAY,J2000,AU_KM,RAD,elementsAt,pointAt} from '../src/astronomy/orbits.mjs';
import {satellites,satelliteOrbit} from '../src/astronomy/satellites.mjs';

const mobile=process.argv.includes('--mobile');
const near=process.argv.includes('--near');
const viewport=mobile?{width:390,height:844}:{width:1440,height:860};
const epoch=(Date.UTC(2071,0,1)-J2000)/DAY;
loadKernel((await readFile('assets/data/de440s.bin')).buffer);
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
function at(i){
  if(i===0)return [0,0,0];
  const orbit=elementsAt(i-1,epoch);
  return pointAt(orbit,orbit.a*AU_KM);
}
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  await mkdir('test-output',{recursive:true});
  const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
  const wait=ms=>page.waitForTimeout(ms);
  const press=async(code,delay=710)=>{await page.keyboard.press(code);await wait(delay)};
  const button=selector=>page.locator(selector)[mobile?'tap':'click']();
  const snap=key=>page.screenshot({path:'test-output/'+(near?'real-':'flight-')+(mobile?'mobile-':'')+key+'.jpg',quality:94});
  // Read the matrices actually submitted for each disk, without depending
  // on the navigation module, overlay positions or light effects.
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements,instances=gl.drawElementsInstanced;
    gl.drawElementsInstanced=function(...args){
      if(window.readFlight){
        const program=this.getParameter(this.CURRENT_PROGRAM),loc=this.getUniformLocation(program,'localOrigin');
        if(loc)window.readFlight.rockOrigin=Array.from(this.getUniform(program,loc));
      }
      return instances.apply(this,args);
    };
    gl.drawElements=function(...args){
      const log=window.readFlight;
      if(log){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const location=n=>this.getUniformLocation(program,n);
        const read=n=>this.getUniform(program,location(n));
        if(location('solarAngle')&&location('shift')){
          const [x,y]=read('solarCenter'),[a,b]=read('extent'),[sx,sy]=read('shift');
          log.sky=[(1+(x-sx)/a)*innerWidth/2,(1-(y-sy)/b)*innerHeight/2];
        }
        if(location('alpha')&&location('map'))log.mix.push(read('alpha'));
        const lunar=location('surfaceMap');
        if((location('albedo')&&!location('extent'))||lunar){
          const m=read('modelViewMatrix'),p=read('projectionMatrix'),d=-m[14];
          const ortho=p[15]===1,q=ortho?1:d,r=Math.hypot(...m.slice(0,3));
          const pos=Array.from(m.slice(12,15)),dist=Math.hypot(...pos);
          log.bodies.push({ortho,pos,dist,r,mean:r*(lunar?1:Math.cbrt(read('polar'))),
            angle:ortho?0:2*Math.asin(r/dist),
            px:p[5]*innerHeight*.5*r/(ortho?1:Math.sqrt(d*d-r*r)),
            center:[(1+(p[0]*m[12]-p[8]*d+p[12])/q)*innerWidth*.5,
                    (1-(p[5]*m[13]-p[9]*d+p[13])/q)*innerHeight*.5]});
        }
      }
      return draw.apply(this,args);
    };
  });
  const sample=(physical=false)=>page.evaluate(async physical=>{
    window.readFlight={bodies:[],mix:[]};
    window.dispatchEvent(new Event('resize'));
    await new Promise(requestAnimationFrame);
    const result=window.readFlight;window.readFlight=null;
    result.compression=physical?0:document.querySelector('#compression').valueAsNumber;
    return result;
  },physical);
  const size=frame=>near&&frame.compression?frame.compression*mapKm:diameterScale;
  const find=(frame,km)=>frame.bodies.find(b=>Math.abs(b.mean/size(frame)-km)<km*.00001);
  function get(frame,index){
    const b=find(frame,bodies[index].km);
    assert.ok(b,bodies[index].en+' missing '+JSON.stringify(frame.bodies.map(b=>b.mean/size(frame))));
    return b;
  }
  async function switchHere(disk,km,free){
    await button('#fly');await wait(520);
    assert.equal(await page.getAttribute('#fly','aria-pressed'),String(free));
    assert.equal(await page.isVisible('#distanceGuide'),false);
    const frame=await sample(true),after=find(frame,km);
    assert.ok(after&&!after.ortho,'Switch must preserve the physical camera');
    assert.equal(frame.mix.length,0,'Switch must not start a map transition');
    assert.ok(distance(after.center,disk.center)<.1&&Math.abs(after.px-disk.px)<.1,'Switch changed framing');
    assert.ok(distance(after.pos,disk.pos)<.00001,'Switch changed relative position');
    return after;
  }
  await openViewer(page,{timeout:45000});
  await page.waitForSelector('#loading.done',{state:'attached'});
  assert.equal(await page.getAttribute('#heliocentric','aria-pressed'),'true');
  assert.equal(await page.getAttribute('#galactic','aria-pressed'),'false');
  await button('#scale');await button(near?'#scaleMenu button:nth-child(3)':'#scaleMenu button:nth-child(2)');
  await referenceDate(page);
  await wait(1250);
  const overview=await sample();
  for(const [i] of bodies.entries())assert.ok(get(overview,i).ortho);
  if(near){
    const check=async factor=>{
      const frame=await sample();
      assert.equal(frame.compression,factor);
      const sun=get(frame,0);
      for(let i=1;i<bodies.length;i++){
        const planet=get(frame,i);
        const relative=distance(sun.pos,planet.pos)/sun.r;
        const expected=elementsAt(i-1,epoch).distanceAU*AU_KM/(factor*bodies[0].km);
        assert.ok(Math.abs(relative/expected-1)<.00004,bodies[i].name+' distance '+relative+' expected '+expected);
      }
      console.log('Solar distances and diameters OK at 1/'+factor);
    };
    await button('#galactic');await wait(1200);
    await check(10);await snap('galaxy');
    await button('#heliocentric');await wait(1200);
    await check(10);await snap('home');
    assert.equal(await page.locator('#labels .name:visible').count(),9);
    assert.equal(await page.innerText('#inner'),'放大内行星');
    assert.match(await page.innerText('#distanceGuide > div span'),/AU/);
    for(const [key,value] of [['Home',1],['End',20]]){
      // sample() requests a resize redraw, which closes open menus.
      await button('#scale');
      await page.locator('#compression').press(key);await wait(240);await check(value);
    }
    await button('#scale');
    await page.locator('#compression').press('Home');await wait(180);
    await button('#scale');await button('#inner');await wait(900);
    const inner=get(await sample(),0);
    assert.ok(inner.px>get(overview,0).px,'Inner orbit zoom');
    assert.equal(await page.innerText('#inner'),'返回全景');
    await snap('inner');
    await press('Digit3',1280);await press('KeyM',900);
    const pair=await sample(),earth=get(pair,3),luna=find(pair,satellites[0].km);
    const o=satelliteOrbit(satellites[0],epoch);
    assert.ok(luna&&Math.abs(distance(earth.pos,luna.pos)/mapKm-o.distanceKm)<.5);
    await snap('pair');await press('KeyV');
    const free=await sample(true);
    assert.ok(distance(earth.center,get(free,3).center)<.1);
    assert.ok(distance(luna.center,find(free,satellites[0].km).center)<.1);
    await press('KeyR');await button('#scale');
    await page.locator('#compression').evaluate(el=>{el.value=10;el.dispatchEvent(new Event('input'))});
    await button('#scale');await wait(250);
  }
  for(const i of mobile?[4,3]:[4,3,5,8]){
    await press('Digit'+i,1150);
    await press('KeyB',830);
    const before=await sample(),disk=get(before,i);
    assert.equal(disk.ortho,!near);
    if(i===4){
      await page.evaluate(()=>{window.readFlight={bodies:[],mix:[]}});
      await button('#fly');await wait(800);
      const log=await page.evaluate(()=>{const result=window.readFlight;window.readFlight=null;return result});
      assert.ok(log.mix.length>=3&&log.mix[0]>.8&&log.mix.at(-1)<.15,JSON.stringify(log.mix));
      assert.ok(log.mix.every((x,j)=>j===0||x<log.mix[j-1]));
      for(const row of log.bodies)if(!row.ortho&&Math.abs(row.r-9.5)<.001)assert.ok(row.px<10);
    }else await press('KeyV');
    const current=await sample(true),local=get(current,i),sun=get(current,0);
    assert.ok(!local.ortho&&!sun.ortho);
    assert.ok(distance(local.center,disk.center)<.1&&Math.abs(disk.px-local.px)<.1);
    assert.ok(distance(sun.center,before.sky)<1,'Sun moved on release');
    if(near&&i===3)await snap('earth-flight');
    const au=distance(local.pos,sun.pos)/diameterScale/AU_KM;
    const expected=elementsAt(i-1,epoch).distanceAU;
    assert.ok(Math.abs(au/expected-1)<.000002);
    console.log(bodies[i].en,'orbit',au.toFixed(5),'AU, solar diameter',(sun.angle/RAD).toFixed(5),'degrees, disk drift',distance(local.center,disk.center).toFixed(4),'px');
    if(i!==4)continue;
    await snap('mars');
    let others=0;
    for(let j=1;j<bodies.length;j++){
      if(j===i)continue;
      const planet=find(current,bodies[j].km);
      if(!planet)continue;
      const km=distance(local.pos,planet.pos)/diameterScale;
      assert.ok(Math.abs(km/distance(at(i),at(j))-1)<.000002);
      others++;
    }
    assert.ok(others>0);
    let visibleMoons=0;
    for(const moon of satellites.filter(m=>m.parent===i)){
      const m=find(current,moon.km);
      if(!m)continue;
      const orbit=satelliteOrbit(moon,epoch);
      const expected=orbit.distanceKm??moon.axisKm*(1-orbit.e*Math.cos(orbit.E));
      assert.ok(Math.abs(distance(local.pos,m.pos)/diameterScale-expected)<.01);
      visibleMoons++;
    }
    assert.ok(visibleMoons>0);
    await button('#toggle');await wait(550);await button('#toggle');
    const moving=get(await sample(true),i);
    assert.ok(distance(local.center,moving.center)<.1);
    assert.ok(Math.abs(local.dist-moving.dist)<1e-5);
    const move=async code=>{
      // In the 2071 near-scale view Phobos passes much closer to the
      // observer than Mars does. Allow for clearance-based deceleration.
      await page.keyboard.down(code);await wait(near?620:230);await page.keyboard.up(code);await wait(470);
      return sample(true);
    };
    const closer=await move('KeyW');
    assert.ok(get(closer,i).angle>local.angle*1.07,'Forward angular ratio '+get(closer,i).angle/local.angle);
    assert.ok(Math.abs(get(closer,0).angle/sun.angle-1)<.001);
    const stopped=get(await move('KeyS'),i);
    assert.ok(stopped.angle<get(closer,i).angle*.95);
    const orbit=await switchHere(stopped,bodies[i].km,false);
    await switchHere(orbit,bodies[i].km,true);
    await press('KeyR');
    const reset=await sample();
    for(const [j] of bodies.entries()){
      assert.ok(get(reset,j).ortho);
      assert.ok(Math.abs(get(reset,j).px-get(overview,j).px)<.01);
    }
    await referenceDate(page);
    await wait(1050);
  }
  const last=mobile?3:8;
  await switchHere(get(await sample(true),last),bodies[last].km,false);
  await press('KeyR');
  assert.ok(get(await sample(),0).ortho);
  if(!mobile){
    const mars=get(await sample(),4);
    await page.evaluate(([x,y,ticks])=>{
      for(let i=0;i<ticks;i++)document.querySelector('#sky').dispatchEvent(new WheelEvent('wheel',
        {bubbles:true,cancelable:true,clientX:x,clientY:y,deltaY:-330}));
    },[...mars.center,near?22:11]);
    await wait(1050);
    const zoomed=get(await sample(),4);
    assert.ok(zoomed.px>15);
    await press('KeyV');
    const released=get(await sample(true),4);
    assert.ok(!released.ortho&&distance(zoomed.center,released.center)<.1&&Math.abs(zoomed.px-released.px)<.1);
    await press('KeyV',90);await press('KeyV',100);await press('KeyR');
    assert.ok(get(await sample(),0).ortho);
  }
  await press('KeyN',1000);
  for(let i=0;i<5;i++)await button('#earthIn');
  await wait(1200);
  await press('KeyV');
  const moon=find(await sample(true),satellites[0].km);
  assert.ok(moon&&moon.px>viewport.width,'Magnified Moon missing');
  await switchHere(moon,satellites[0].km,false);
  await press('Digit9',1150);
  await press('KeyV');
  const rock=await sample(true);
  assert.ok(rock.rockOrigin,'Selected rock must still be visible');
  const rockAU=Math.hypot(...rock.rockOrigin)/diameterScale/AU_KM;
  assert.ok(rockAU>1.95&&rockAU<3.55);
  await snap('asteroid');
  await press('Escape');
  assert.ok(get(await sample(),0).ortho);
  assert.deepEqual(errors,[]);
  console.log('Physical flight checks passed',mobile?'mobile':'desktop');
}finally{await browser.close()}
