import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import {openViewer} from './viewer.mjs';
import * as T from 'three';
import {bodies,diameterScale} from '../src/astronomy/bodies.mjs';
import {makeBelt} from '../src/planets/belt.mjs';
import diameters from '../assets/data/belt-diameters.json' with {type:'json'};

// Check the actual marker buffer as well as each resolution of the closest
// asteroid mesh. The simulated positions must never change with size mode.
function checkDiameters(){
  const scene=new T.Group(),belt=makeBelt(scene,{value:1},{});
  const group=scene.getObjectByName('Asteroid belt');
  const far=group.children.find(o=>o.isPoints).geometry;
  const {stone,position}=far.attributes;
  const original=stone.array.slice(),orbits=position.array.slice();
  const mars=bodies[4].km*diameterScale;
  belt.setScale(1,true);
  assert.equal(stone.count,12000);
  const radii=Array.from({length:stone.count},(_,i)=>stone.getX(i)).sort((a,b)=>b-a);
  for(let i=0;i<stone.count;i++){
    assert.ok(position.getZ(i)>42&&position.getZ(i)<54);
    assert.ok(Math.abs(2*radii[i]/diameterScale-diameters[i])<.0001);
  }
  assert.ok(Math.abs(radii[0]/mars-939.4/6779)<1e-7);
  const rock=belt.guide,camera=new T.OrthographicCamera(-1,1,1,-1,.01,1000);
  belt.advance(120,rock);
  const target=rock.pos.clone();
  camera.position.copy(target);camera.position.z+=380;camera.updateMatrixWorld();
  for(const pixels of [4,22,100]){
    const k=pixels/rock.rad;
    belt.render(camera,{target,dist:1000/k,x:.5,y:.5},1440,860,1000,1,rock);
    let found=false;
    group.traverse(mesh=>{
      if(!mesh.isInstancedMesh||mesh.count===0)return;
      const transform=new T.Matrix4(),p=new T.Vector3();
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,transform);
        const mean=mesh.geometry.userData.meanRadius*Math.cbrt(transform.determinant());
        assert.ok(mean<mars);
        if(p.setFromMatrixPosition(transform).length()>1e-7)continue;
        found=true;
        assert.ok(Math.abs(mean/rock.rad-1)<1e-5);
        const vertices=mesh.geometry.attributes.position;
        for(let j=0;j<vertices.count;j++)assert.ok(p.fromBufferAttribute(vertices,j).applyMatrix4(transform).length()<mars);
      }
    });
    assert.ok(found,'Expected a centred asteroid at radius '+pixels);
  }
  belt.setScale(0,true);
  assert.deepEqual(original,stone.array);
  assert.deepEqual(orbits,position.array);
  console.log('All diameters, three mesh levels and presentation scale restored. Maximum relative to Mars:',radii[0]/mars);
}
checkDiameters();

const mobile=process.argv.includes('--mobile');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const issues=[];
try {
  const page=await browser.newPage({isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1,
    viewport:mobile?{width:390,height:844}:{width:1440,height:860}});
  const wait=ms=>page.waitForTimeout(ms);
  const click=selector=>page.locator(selector)[mobile?'tap':'click']({timeout:9000});
  page.on('pageerror',e=>issues.push(e.message.slice(0,350)));
  page.on('console',msg=>{if(msg.type()==='error')issues.push(msg.text().slice(0,400))});
  await mkdir('test-output',{recursive:true});
  // Check real geometry submissions, not the unknown number of stars in
  // the screenshot. The belt uses a distinct instanced surface shader.
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,draw=gl.drawElementsInstanced;
    const points=gl.drawArrays;
    gl.drawArrays=function(...args){
      if(window.beltCapture&&args[0]===this.POINTS&&this.getUniformLocation(this.getParameter(this.CURRENT_PROGRAM),'locators')){
        window.beltCapture.markers+=args[2];
      }
      return points.apply(this,args);
    };
    gl.drawElementsInstanced=function(...args){
      if(window.beltCapture&&this.getUniformLocation(this.getParameter(this.CURRENT_PROGRAM),'rockMap')){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const proj=this.getUniform(program,this.getUniformLocation(program,'projectionMatrix'));
        window.beltCapture.scale=proj[5]*innerHeight/2;
        window.beltCapture.rocks+=args[4];
        if(args[1]>10000)window.beltCapture.detailed+=args[4];
      }
      return draw.apply(this,args);
    };
  });
  async function snap(view,detail=false){
    await wait(360);
    assert.deepEqual(issues,[]);
    const counts=await page.evaluate(async()=>{
      document.activeElement?.blur();
      window.beltCapture={rocks:0,detailed:0,markers:0};
      window.dispatchEvent(new Event('resize'));
      await new Promise(requestAnimationFrame);
      const result=window.beltCapture;window.beltCapture=null;
      return result;
    });
    console.log(view,counts);
    if(view==='diameter-zoom'){
      // At this magnification even the largest body is subpixel in radius.
      assert.equal(counts.rocks,0);
      assert.ok(counts.markers>0);
    }else assert.ok(counts.rocks>0,view+' should show 3D rocks');
    if(detail)assert.ok(counts.detailed>=1,view+' should show detailed geometry');
    await page.screenshot({type:'jpeg',quality:95,path:'test-output/belt-'+(mobile?'phone-':'')+view+'.jpg'});
    return counts;
  }
  await openViewer(page);
  await page.waitForSelector('#loading.done',{state:'attached',timeout:25000});
  await click('#toggle');await click('#restart');await click('#toggle');await wait(1050);
  if(!mobile){
    await click('#heliocentric');await wait(1250);
    // Replay the off-axis wheel position where the previous build flew
    // straight past the near side of the belt into an empty star field.
    await page.mouse.move(941,465);
    for(const [n,name] of [[6,'approach'],[7,'zoom']]){
      for(let i=0;i<n;i++){await page.mouse.wheel(0,-329);await wait(55)}
      await wait(530);await snap(name,n===7);
    }
    await page.mouse.click(941,465);await wait(1240);
    assert.equal(await page.innerText('#focus span'),'小行星带');
    await snap('selected',true);
    await page.keyboard.press('Digit0');await wait(1350);
    await page.keyboard.press('Digit9');await wait(1320);
  }else{
    await click('#focus');await click('#focusMenu button:has-text("小行星带")');await wait(1300);
  }
  assert.equal(await page.innerText('#focus span'),'小行星带');
  assert.equal(await page.innerText('#rate span'),'实时 1×');
  await snap('view',true);
  await click('#toggle');await wait(480);await click('#toggle');
  await snap('rotated',true);
  await click('#fly');await wait(290);
  assert.equal(await page.getAttribute('#fly','aria-pressed'),'true');
  await snap('flight');
  await click('#home');await wait(1250);
  assert.equal(await page.innerText('#focus span'),'全景视角');
  await click('#scale');await click('#scaleMenu button:nth-child(2)');await wait(1200);
  if(!mobile){
    await page.mouse.move(922,538);
    for(let i=0;i<7;i++){await page.mouse.wheel(0,-329);await wait(75)}
    await wait(600);await snap('diameter-zoom');
  }
  await click('#focus');await click('#focusMenu button:has-text("小行星带")');await wait(1340);
  const shown=await snap('diameter');
  const ring=await page.locator('#marsReference').boundingBox();
  assert.ok(Math.abs(ring.width-shown.scale*diameterScale*6779)<.1);
  assert.match(await page.innerText('#details'),/13\.86%/);
  await click('#alternate');await wait(860);
  const close=await snap('detail',true);
  assert.ok(close.scale>shown.scale*4);
  assert.equal(await page.locator('#marsReference').isVisible(),false);
  await click('#normal');await wait(990);
  assert.ok(await page.locator('#marsReference').isVisible());
  await click('#names');await wait(150);
  assert.equal(await page.locator('#marsReference').isVisible(),false);
  assert.deepEqual(issues,[]);
  console.log('Belt checks passed.');
} finally {await browser.close()}
