import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PerspectiveCamera,OrthographicCamera,Vector3,Quaternion} from 'three';
import {loadKernel} from '../src/astronomy/ephemeris.mjs';
import {AU,pointAt,elementsAt} from '../src/astronomy/orbits.mjs';
import {solarBodies,mapKm} from '../src/astronomy/bodies.mjs';
import {satelliteDimensions,satelliteOrbit,satellites} from '../src/astronomy/satellites.mjs';
import {cosmicZoom,validCosmic} from '../src/core/cosmic-zoom.mjs';
import {solarLandmarks,polarStart} from '../src/core/solar-departure.mjs';
import {earthFrame} from '../src/astronomy/frames.mjs';

const file=await readFile(new URL('../assets/data/de440s.bin',import.meta.url));
loadKernel(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength));
const origin=new Vector3(),back=new Vector3(),offset=new Vector3(),prev=new Vector3();
for(const [w,h] of [[1536,864],[390,844]]){
  for(const id of [3,5,6,8])for(const days of [9540,9720,9860,10030]){
    const orbit=elementsAt(id-1,days);
    const pos=new Vector3().fromArray(pointAt(orbit,orbit.a*AU));
    const radial=pos.clone().normalize();
    for(const [factor,ortho] of [[1,false],[20,false],[500,true]]){
      const view=cosmicZoom();
      const eye=ortho?new OrthographicCamera():new PerspectiveCamera();
      eye.rotation.set(-.23,Math.atan2(-pos.x,-pos.z)+(id===3?1.51:.88),.25,'YXZ');
      const body={pos,rad:solarBodies[id].km*mapKm*factor};
      const side=Math.min(w,h),f=side*1.76,r=side*.27;
      const dist=body.rad*(ortho?f/r:Math.hypot(f/r,1));
      view.begin(id,{dist,skyFocal:f,target:pos,x:.61,y:.47},eye,f,w,h,1,1/factor,body);
      assert.ok(validCosmic(view.snapshot()));
      const ray=new Vector3().fromArray(view.current.departure.ray);
      assert.ok(ray.dot(radial)>=-1e-9,'Retreat directed towards the Sun');
      let previous=-1;
      for(let i=0;i<=240;i++){
        view.seek(i/120,true);
        const p=view.frame(w,h,pos,origin,pos);
        if(!i){
          assert.ok(p.camera.quaternion.angleTo(eye.quaternion)<1e-6);
          const rad=body.rad/factor;
          const px=rad*p.f/Math.sqrt(p.dist*p.dist-rad*rad);
          assert.ok(Math.abs(px-r)<1e-6,'Disc size changed at launch');
          prev.copy(p.camera.position);
        }
        offset.subVectors(p.camera.position,prev);
        assert.ok(offset.dot(ray)>=previous-1e-7);
        previous=offset.dot(ray);
        assert.ok(back.crossVectors(offset,ray).length()<1e-6,'Detour to a planet');
        assert.ok(p.camera.position.dot(radial)>pos.length()*.91,'Crossed the Sun');
        assert.ok(p.camera.position.distanceTo(pos)>body.rad/factor);
        assert.ok(Math.abs(p.f-p.skyFocal)<1e-5);
      }
    }
  }
  console.log(w,h,'True-scale entry and straight departure through Kuiper OK');
}
const earth={equator:6378.137};
for(const [w,h] of [[1536,864],[390,844],[2560,1080]]){
  const view=cosmicZoom(),cam=new PerspectiveCamera(),axis=new Vector3();
  for(const days of [9500,9682]){
    const o=elementsAt(2,days);
    earth.pos=new Vector3().fromArray(pointAt(o,o.a*AU));
    earthFrame(days,cam.quaternion,axis);
    view.begin(3,{dist:3,target:earth.pos,x:.61,y:.4},cam,1200,w,h,1,1);
    polarStart(view.current,earth,axis,w,h);
    assert.ok(validCosmic(view.snapshot()));
    const p=view.frame(w,h,earth.pos,origin);
    assert.ok(offset.subVectors(p.camera.position,earth.pos).normalize().dot(axis)<-.999999);
    const radius=earth.equator*mapKm;
    const px=p.f*radius/Math.sqrt(p.dist*p.dist-radius*radius);
    assert.ok(px>Math.hypot(w*.5,h*Math.max(p.y,1-p.y)),'Sky already visible at polar start');
    view.toggle();
    for(let i=0;i<5*60;i++){view.advance(1/60);view.frame(w,h,earth.pos,origin)}
    assert.ok(view.frame(w,h,earth.pos,origin).dist>radius*4,'Earth failed to emerge');
  }
}
assert.equal(satelliteDimensions(satellites[0],earth,0).axis,2.32);
assert.equal(satelliteDimensions(satellites[0],earth,1).axis,2.75);
assert.equal(satelliteDimensions(satellites[0],earth,2).axis,384400/earth.equator);
for(const [w,h] of [[1536,864],[390,844]]){
  for(const ortho of [false,true])for(let days=9840;days<9870;days+=2){
    const o=elementsAt(2,days),l=satelliteOrbit(satellites[0],days);
    const pos=new Vector3().fromArray(pointAt(o,o.a*AU));
    const vector=new Vector3().fromArray(pointAt(l,l.axisKm*mapKm));
    const real=pos.clone().add(vector);
    const eye=ortho?new OrthographicCamera():new PerspectiveCamera();
    const view=cosmicZoom(),rad=earth.equator*mapKm,side=Math.min(w,h);
    const factor=ortho?610:10000,f=side*2.7;
    const body={pos,rad:rad*factor};
    const moon={orbit:l,km:1737.4,screen:{x:w*.25},pos:pos.clone().addScaledVector(vector,rad*factor*2.75/vector.length())};
    view.begin(3,{dist:body.rad*12,skyFocal:side,target:pos,x:.57,y:.5},eye,f,w,h,1,1/factor,body,moon);
    assert.ok(validCosmic(view.snapshot()));
    let max=0;
    for(let i=0;i<=800;i++){
      const n=i/2000;
      view.seek(n,true);
      const p=view.frame(w,h,pos,origin);
      const v=offset.copy(real).applyMatrix4(p.camera.matrixWorldInverse);
      if(i===0)assert.ok(v.z>0,'The Moon must start behind the eye');
      assert.ok(v.length()>3.9*moon.km*mapKm,'Lunar surface clearance');
      assert.ok(p.camera.position.dot(pos)>pos.lengthSq()*.91,'Crossed to far side of Sun');
      if(v.z<0&&Math.abs(v.x*p.f/v.z)<.40*w&&Math.abs(v.y*p.f/v.z)<.44*h){
        max=Math.max(max,-p.f*moon.km*mapKm/v.z);
      }
    }
    assert.ok(max>side*.043,'No resolved lunar pass');
  }
  console.log(w,h,'Moon starts behind the camera and enters on the real orbit across 15 dates');
}
const clock=solarLandmarks();
const bodies=solarBodies.map((b,i)=>({depth:1,px:1,screen:{x:300+i*100,y:400},onScreen:false,
  orbit:i?elementsAt(i-1,9860):null}));
const moon={screen:{x:250,y:350},onScreen:true,depth:1,px:2};
for(const [span,body] of [[.004,moon],[1,bodies[0]],[6,bodies[5]],[12,bodies[6]],[48,bodies[8]]]){
  const pose={span,departure:3,level:.5};
  if(body!==moon){
    clock.observe(pose,bodies,moon,1536,864);
    assert.equal(pose.landmark,undefined,'Off-screen cue');
  }
  body.onScreen=true;
  clock.observe(pose,bodies,moon,1536,864);
  assert.equal(pose.landmark,body);
  let elapsed=0;
  for(let i=0;i<120;i++){
    const dt=clock.tick(1/60);
    assert.ok(dt>0&&dt<=1/60);
    elapsed+=dt;
  }
  assert.ok(2-elapsed>.65&&2-elapsed<.8);
}
console.log('Visible landmarks ease and continue without stopping');

// Sample the live physical path as well as the local-camera fallback.
// These dates include a pair of giants, an empty outward sector, and
// orientations close to the 180 degree seam on the approach to Centauri.
for(const [w,h] of [[1536,864],[390,844]]){
  for(const days of [9860.7,9894.7,10020,10102,10178.35,10511.35]){
    const view=cosmicZoom(),cam=new PerspectiveCamera(),axis=new Vector3();
    const worlds=solarBodies.map((body,i)=>{
      const equator=body.km/Math.cbrt(body.flat||1);
      const orbit=i&&elementsAt(i-1,days);
      const pos=i?new Vector3().fromArray(pointAt(orbit,orbit.a*AU)):origin;
      return {...body,pos,rad:equator*mapKm,equator};
    });
    const earth=worlds[3],l=satelliteOrbit(satellites[0],days);
    const moon={...satellites[0],rad:satellites[0].km*mapKm,
      pos:new Vector3().fromArray(pointAt(l,l.axisKm*mapKm)).add(earth.pos)};
    worlds.push(moon);
    const frame=()=>view.frame(w,h,earth.pos,origin,earth.pos,worlds);
    earthFrame(days,cam.quaternion,axis);
    view.begin(3,{dist:3,target:earth.pos,x:.5,y:.47},cam,1200,w,h,1,1);
    polarStart(view.current,earth,axis,w,h);
    frame();
    const route=view.current.departure.route;
    if(days===9860.7)assert.deepEqual(route,[4,5]);
    if(days===10020)assert.deepEqual(route,[]);
    if(days===10102)assert.deepEqual(route,[6,8]);
    assert.ok(validCosmic(view.snapshot()));
    const targets=[moon,...route.map(i=>worlds[i])];
    const visible=new Map(targets.map(body=>[body,0]));
    const orientation=new Quaternion(),v=new Vector3();
    let sunlight=0;
    view.toggle();
    for(let n=0;n<3000&&view.current.level<3.12;n++){
      const p=frame(),eye=p.camera.position;
      assert.ok(Number.isFinite(eye.length())&&eye.distanceTo(earth.pos)>earth.rad);
      if(n)assert.ok(orientation.angleTo(p.camera.quaternion)<.017,'Sudden turn on the way to the stars');
      orientation.copy(p.camera.quaternion);
      if(p.level<=2)assert.ok(eye.dot(earth.pos)>earth.pos.lengthSq()*.88,'Crossed the Sun');
      if(p.level<1){
        assert.ok(Math.abs(p.skyFocal-p.f)<1e-6);
        const sun=v.copy(origin).project(p.camera);
        if(p.flyby===moon&&Math.abs(sun.x)<1&&Math.abs(sun.y)<1&&sun.z<1)sunlight+=1/30;
        for(const body of targets){
          const range=eye.distanceTo(body.pos)/body.rad;
          assert.ok(range>(body.en==='Saturn'?3.5:2.1),'Unsafe approach to '+body.en);
          if(body===moon&&n<13*30)assert.ok(range>9,'Repeated lunar approach');
          const centre=v.copy(body.pos).project(p.camera);
          if(p.flyby===body&&Math.abs(centre.x)<1&&Math.abs(centre.y)<1&&centre.z<1&&range<11)
            visible.set(body,visible.get(body)+1/30);
        }
      }
      if(n===16*30){
        const at=eye.clone();
        view.toggle();view.advance(.05);
        assert.ok(frame().camera.position.distanceTo(at)<1e-8,'Pause changed the flyby');
        view.toggle();
      }
      view.advance(1/30);
    }
    assert.ok(sunlight>4,'The Sun disappeared during the lunar pass');
    for(const [body,time] of visible)assert.ok(time>1.8,body.en+' close-up too short: '+time);
    assert.ok(view.current.level>3);
  }
  console.log(w,h,'Polar launch, Sun, true lunar/planet passes and continuous Oort handoff OK');
}
