import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PerspectiveCamera,OrthographicCamera,Vector3,Quaternion} from 'three';
import {loadKernel} from '../src/astronomy/ephemeris.mjs';
import {AU,pointAt,elementsAt} from '../src/astronomy/orbits.mjs';
import {solarBodies,mapKm} from '../src/astronomy/bodies.mjs';
import {satelliteDimensions,satelliteOrbit,satellites} from '../src/astronomy/satellites.mjs';
import {cosmicZoom,validCosmic,solarSkyWeight,sunDeparture,LY} from '../src/core/cosmic-zoom.mjs';
import {solarLandmarks,shanghaiStart} from '../src/core/solar-departure.mjs';
import {earthFrame,earthTurns,galacticFrame} from '../src/astronomy/frames.mjs';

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
const earth={equator:6378.137,flat:solarBodies[3].flat};
for(const [w,h] of [[1536,864],[390,844],[2560,1080]]){
  const view=cosmicZoom(),cam=new PerspectiveCamera(),axis=new Vector3();
  for(const days of [9500,9500.5,9682]){
    const o=elementsAt(2,days);
    earth.pos=new Vector3().fromArray(pointAt(o,o.a*AU));
    earthFrame(days,cam.quaternion,axis);
    earth.group=cam;
    view.begin(3,{dist:3,target:earth.pos,x:.61,y:.4},cam,1200,w,h,1,1);
    shanghaiStart(view.current,earth,days,w,h);
    assert.ok(validCosmic(view.snapshot()));
    const p=view.frame(w,h,earth.pos,origin);
    const local=offset.subVectors(p.camera.position,earth.pos).normalize().applyQuaternion(cam.quaternion.clone().invert());
    const lon=(Math.atan2(local.z,-local.x)*180/Math.PI-earthTurns(days)*360+720)%360-180;
    const lat=Math.atan2(local.y/earth.flat,Math.hypot(local.x,local.z))*180/Math.PI;
    assert.ok(Math.abs(lon-121.49)<1e-6&&Math.abs(lat-31.237)<1e-6,'Wrong Shanghai map centre');
    assert.ok(axis.clone().transformDirection(p.camera.matrixWorldInverse).y>.8,'North is not up');
    const radius=earth.equator*mapKm;
    const px=p.f*radius/Math.sqrt(p.dist*p.dist-radius*radius);
    assert.ok(px>Math.hypot(w*.5,h*Math.max(p.y,1-p.y)),'Sky already visible above Shanghai');
    view.toggle();
    for(let i=0;i<5*60;i++){view.advance(1/60);view.frame(w,h,earth.pos,origin)}
    assert.ok(view.frame(w,h,earth.pos,origin).dist>radius*4,'Earth failed to emerge');
  }
}
assert.equal(satelliteDimensions(satellites[0],earth,0).axis,3.5);
assert.equal(satelliteDimensions(satellites[0],earth,1).axis,5.5);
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
    const axis=satelliteDimensions(satellites[0],earth,ortho?1:0).axis;
    const moon={orbit:l,km:1737.4,screen:{x:w*.25},pos:pos.clone().addScaledVector(vector,rad*factor*axis/vector.length())};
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

// The Sun's map should stay bright in the cloud and throughout the nearby
// stars. Changing altitude affects it sooner than moving along the disc.
assert.equal(solarSkyWeight(1.6,0),1);
assert.equal(solarSkyWeight(-35,20),1);
assert.ok(solarSkyWeight(700,0)<solarSkyWeight(0,700));
assert.equal(solarSkyWeight(-700,0),solarSkyWeight(700,0));
assert.equal(solarSkyWeight(2000,0),0);
const catalog=await readFile(new URL('../assets/data/neighbours.bin',import.meta.url));
const neighbours=[0,8,20,12].map(i=>new Vector3(...[0,2,4].map(k=>catalog.readInt16LE(8*i+k)*3.26156/375))
  .applyQuaternion(galacticFrame).multiplyScalar(LY*AU));
const galacticPole=new Vector3(0,1,0).applyQuaternion(galacticFrame);
function planeOutside(p,w,h){
  // The sign of a dot product over a rectangular frustum is bounded by
  // its corners. Test the actual sky lens and off-centre projection.
  const pole=galacticPole.clone().transformDirection(p.camera.matrixWorldInverse);
  for(const x of [0,1])for(const y of [0,1]){
    const ray=new Vector3((x-p.x)*w,(p.y-y)*h,-p.skyFocal).normalize();
    if(ray.dot(pole)>=0)return false;
  }
  return true;
}
// Sample the live physical path as well as the local-camera fallback.
// These dates include a pair of giants, an empty outward sector, and
// orientations close to the 180 degree seam on the approach to Centauri.
for(const [w,h] of [[1536,864],[390,844]]){
  const reference=cosmicZoom(),sunCamera=new PerspectiveCamera();
  sunCamera.quaternion.copy(sunDeparture);
  reference.begin(0,{dist:30,target:origin,x:.5,y:.47},sunCamera,1200,w,h,1,.001);
  for(const days of [9860.7,9894.7,10020,10049.65,10102,10178.35,10511.35]){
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
    earth.group=cam;
    shanghaiStart(view.current,earth,days,w,h);
    frame();
    const route=view.current.departure.route;
    if(days===9860.7)assert.deepEqual(route,[4,5]);
    if(days===10020)assert.deepEqual(route,[]);
    if(days===10102)assert.deepEqual(route,[6,8]);
    assert.ok(validCosmic(view.snapshot()));
    const targets=[moon,...route.map(i=>worlds[i])];
    const visible=new Map(targets.map(body=>[body,0]));
    const orientation=new Quaternion(),v=new Vector3();
    let sunlight=0,slowSun=0,wideLens=0,firstPass=0,previousField=0;
    const fields=[];
    view.toggle();
    const seen=[0,0,0,0];
    let closest=Infinity,cleared=false;
    for(let n=0;n<4500&&view.current.level<4.04;n++){
      const p=frame(),eye=p.camera.position;
      assert.ok(Number.isFinite(eye.length())&&eye.distanceTo(earth.pos)>earth.rad);
      const sky=p.camera.quaternion,turn=orientation.angleTo(sky);
      if(n)assert.ok(turn<(p.level<2?.017:(p.level<3.13?.55:3.5)*Math.PI/180/30),'Unexpected turn at '+p.level);
      if(p.level>=2){
        const outside=planeOutside(p,w,h);
        if(p.level<3.13)assert.ok(!outside,'Lost the plane before Centauri');
        if(cleared)assert.ok(outside,'The plane came back during the pass');
        cleared=outside;
        closest=Math.min(closest,eye.distanceTo(neighbours[0])/(LY*AU));
        assert.equal(p.skyWeight,1,'Milky Way faded in the neighbourhood');
        if(p.level<2.97){
          const sun=v.copy(origin).project(p.camera);
          assert.ok(Math.abs(sun.x*w/2)<2&&Math.abs(sun.y*h/2)<.05*h,'Sun moved off the centre');
        }
        for(const [i,star] of neighbours.entries()){
          const field=p.environmentSpan/LY;
          if(field<[4,10.2,12.8,16][i]||field>(i?26:9.8))continue;
          const point=v.copy(star).project(p.camera);
          if(point.z<1&&Math.abs(point.x)<1&&Math.abs(point.y)<.9)seen[i]++;
        }
      }
      orientation.copy(sky);
      if(p.flybyTime<=21.5+13*route.length+5.1)
        assert.ok(eye.dot(earth.pos)>earth.pos.lengthSq()*.88,'Crossed the Sun between planets');
      else if(p.level<2)assert.ok(eye.length()>.95*targets.at(-1).pos.length(),'Turn cut through the solar system');
      if(p.belt>.15){
        const up=v.set(0,1,0).transformDirection(p.camera.matrixWorldInverse);
        assert.ok(Math.abs(up.x)<.02&&Math.abs(up.y)>.75,'Kuiper belt rolled out of the horizontal plane');
      }
      if(p.level<1){
        assert.ok(Math.abs(p.skyFocal-p.f)<1e-6);
        if(p.flybyTime<=21.5){
          const centre=v.copy(earth.pos).project(p.camera);
          assert.ok(centre.z<1&&Math.hypot(centre.x*w/2,centre.y*h/2)<.5,'Earth drifted off centre before the Moon');
        }
        // Ground scale includes the change in focal length. The city
        // should recede gently before the larger regional view speeds up.
        if(n<=16*30){
          const field=(eye.distanceTo(earth.pos)-earth.rad)/p.f;
          if(previousField){
            const rate=30*Math.log(field/previousField);
            assert.ok(rate>=-1e-6&&rate<.41,'Shanghai pullback too fast or reversed');
          }
          if(n%(4*30)===0)fields.push(field);
          previousField=field;
        }
        const sun=v.copy(origin).project(p.camera);
        if(p.flybyChapter==='sun'&&Math.abs(sun.x)<1&&Math.abs(sun.y)<1&&sun.z<1){
          assert.ok(eye.distanceTo(moon.pos)>moon.rad*100);
          if(!sunlight)assert.ok(n/30>21&&n/30<23,'Shanghai ascent duration');
          sunlight+=1/30;
          if(turn<.003)slowSun+=1/30;
        }
        if(p.flybyTime>10){
          wideLens||=p.f;
          assert.ok(Math.abs(p.f-wideLens)<1e-6,'Lens changed during the lunar or planetary pass');
        }
        if(p.flyby===moon){
          firstPass||=n/30;
          if(eye.distanceTo(moon.pos)<moon.rad*12){
            const diameter=2*p.f*earth.rad/eye.distanceTo(earth.pos);
            assert.ok(diameter<Math.min(w,h)*.055,'Magnified Earth near the Moon');
          }
        }
        for(const body of targets){
          const range=eye.distanceTo(body.pos)/body.rad;
          assert.ok(range>(body.en==='Saturn'?3.5:2.1),'Unsafe approach to '+body.en);
          if(body===moon&&p.flybyTime<19)assert.ok(range>9,'Repeated lunar approach');
          const centre=v.copy(body.pos).project(p.camera);
          if(p.flyby===body&&Math.abs(centre.x)<1&&Math.abs(centre.y)<1&&centre.z<1&&range<11)
            visible.set(body,visible.get(body)+1/30);
        }
      }
      if(n===6*30||n===28*30||n===36*30){
        const at=eye.clone();
        assert.ok(validCosmic(view.snapshot()));
        view.toggle();view.advance(.05);
        assert.ok(frame().camera.position.distanceTo(at)<1e-8,'Pause changed the flyby');
        view.toggle();
      }
      view.advance(1/30);
    }
    assert.ok(sunlight>2.5&&slowSun>2,'Missing slow solar reveal');
    assert.ok(cleared,'Galactic plane in frame at acceleration');
    assert.ok(closest>.6&&closest<.7,'Missed the close pass by Centauri');
    assert.ok(seen.every(count=>count>30),'Missing nearby star at '+days+' '+seen);
    assert.ok(fields[1]/fields[0]<1.7);
    for(let j=2;j<fields.length;j++)
      assert.ok(fields[j]/fields[j-1]>fields[j-1]/fields[j-2],'Climb should accelerate gradually');
    assert.ok(firstPass>33&&firstPass<35,'Lunar pass timing');
    for(const [body,time] of visible)assert.ok(time>1.8,body.en+' close-up too short: '+time);
    assert.ok(view.current.level>4);
    const restored=view.snapshot();
    assert.ok(validCosmic(restored));
    // The planetary exit can vary, but the Centauri track and the roll
    // during the arm reveal must match the established Sun tour.
    for(const level of [3,3.13,3.5,4,4.2,4.45,4.55,4.59,4.61,4.64,4.86,5,5.5,6,7.4,8]){
      view.seek(level,true);reference.seek(level,true);
      const shot=frame(),ref=reference.frame(w,h,origin,origin);
      assert.ok(shot.camera.quaternion.angleTo(ref.camera.quaternion)<1e-6,'Roll changed at '+level);
      // The Shanghai lens is still easing into the Sun lens at the pass.
      if(level===3.13&&w>h){
        const pin=v.copy(neighbours[0]).project(shot.camera);
        assert.ok(Math.hypot(pin.x-.329,pin.y+.619)<.01,'Centauri no longer enters at lower right');
      }
      if(level>=3.5)assert.ok(shot.camera.position.distanceTo(ref.camera.position)<ref.dist*1e-8,'Changed flight path at '+level);
      assert.ok(Math.hypot(shot.x-ref.x,shot.y-ref.y)<1e-6,'Reversed the map at '+level);
      if(level>=4&&shot.skyWeight>0)assert.ok(planeOutside(shot,w,h),'Plane re-entered as the eye accelerated');
      if(level>=4.86)assert.equal(shot.skyWeight,0);
    }
    view.restore(restored);
    view.seek(3.5,true);
    const start=frame().camera.quaternion.clone();
    view.drag(33,5,w,h,false);
    const turned=frame().camera.quaternion.clone();
    assert.ok(turned.angleTo(start)>.01,'Sky did not follow manual rotation');
    const held=view.snapshot();
    assert.ok(validCosmic(held));
    view.restore(held);
    assert.ok(frame().camera.quaternion.angleTo(turned)<1e-6,'Lost the manually rotated sky on restore');
    view.toggle();
    for(let i=0;i<32;i++){view.advance(1/30);frame()}
    const resumed=frame().camera.quaternion.clone();
    view.seek(view.current.level,true);
    assert.ok(frame().camera.quaternion.angleTo(resumed)<1e-6,'Lost heading on resume');
  }
  console.log(w,h,'Gentle Shanghai climb, Sun, fixed-lens lunar and planet passes and continuous Oort handoff OK');
}
