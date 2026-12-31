import {skyVS,skyFS,starsVS,starsFS} from '../shaders/sky.mjs';
import * as T from 'three';
import {AU,AU_KM} from '../astronomy/orbits.mjs';
import {bodies} from '../astronomy/bodies.mjs';
import {galacticFrame} from '../astronomy/frames.mjs';

// NASA SVS Deep Star Maps 2020. The six WebP faces and the point catalogue
// come from the same local three-body HD sky. Keep them in a single frame.
export async function loadSky(faces,renderer,side) {
  const limit=Math.min(renderer.capabilities.maxCubemapSize,side);
  const loader=new T.ImageLoader();
  const images=await Promise.all(faces.map(async url=>{
    const image=await loader.loadAsync(url);
    if(image.width<=limit)return image;
    const surface=document.createElement('canvas');
    surface.width=surface.height=limit;
    surface.getContext('2d',{alpha:false}).drawImage(image,0,0,limit,limit);
    return surface;
  }));
  const cube=new T.CubeTexture(images);
  cube.needsUpdate=true;
  return cube;
}

// The source cube was baked with a 0.32 rad longitude offset and 0.44 rad
// roll. Undo that transform before aligning both layers to Galactic axes.
const baked=new T.Quaternion().setFromEuler(new T.Euler(0,-.32,.44,'ZYX'));
const starFrame=galacticFrame.clone().multiply(baked.invert());
function catalogue(raw) {
  const count=raw.length/6;
  const positions=new Float32Array(count*3);
  const light=new Float32Array(count*4);
  const direction=new T.Vector3();
  const word=i=>(raw[i]+256*raw[i+1])/65536;
  for(let i=0;i<count;i++) {
    const k=6*i,lon=(word(k)*2-1)*Math.PI,lat=(.5-word(k+2))*Math.PI;
    direction.set(Math.sin(lon)*Math.cos(lat),Math.sin(lat),-Math.cos(lon)*Math.cos(lat))
      .applyQuaternion(galacticFrame).toArray(positions,3*i);
    const mag=raw[k+4]/255,tint=raw[k+5]/255;
    const dust=.55+.17*Math.exp(-18*lat*lat)+.28*Math.exp(-1.54*lon*lon-5.8*lat*lat);
    const flux=(.042+1.1*mag)*dust;
    light[4*i]=flux*(1.11-.45*tint);
    light[4*i+1]=flux*(.88+.037*tint+.11*(1-Math.abs(2*tint-1)));
    light[4*i+2]=flux*(.67+.51*tint);
    light[4*i+3]=mag;
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(positions,3));
  geo.setAttribute('starlight',new T.BufferAttribute(light,4));
  return geo;
}

const clamp=T.MathUtils.clamp;
export function skyFocal(w,h,zoom){
  const lens=clamp(.915*h/w,.48,.86)*Math.pow(clamp(zoom,.42,3.6),.235);
  return .5*h/lens;
}
const apparentRadius=distanceKm=>bodies[0].km/distanceKm;

// Visible fraction of a finite source, including grazing occultations.
export function clearSun(radius,occluder,separation){
  if(separation>=radius+occluder)return 1;
  if(separation<=Math.abs(radius-occluder))return Math.max(0,1-(occluder/radius)**2);
  const segment=x=>{
    x=clamp(x,-1,1);
    return Math.acos(x)-x*Math.sqrt(1-x*x);
  };
  const s=radius*radius,r=occluder*occluder,d=separation*separation;
  return clamp(1-(s*segment((d+s-r)/(2*separation*radius))+
    r*segment((d+r-s)/(2*separation*occluder)))/(Math.PI*s),0,1);
}

// Align the Sun just outside the upper limb using the same lens as the sky.
// This sets only the initial orbit camera. The light itself stays in space.
export function limbView(b,radiusPx,focal,screen){
  const solarLat=Math.asin(-b.pos.y/b.pos.length());
  const angle=apparentRadius(b.orbit.distanceAU*AU_KM);
  const outerRadius=b.en==='Saturn'?2.42:b.en==='Uranus'?2.09:1;
  const reach=(radiusPx*outerRadius+5)/focal+angle*1.42+.008;
  // Approach ringed planets from the open side. Keep clear of the left
  // detail panel and start outside even a face-on ring.
  const horizontal=outerRadius>1?clamp(screen.x*.31/(reach*focal),.61,.86):-.803;
  const dx=reach*horizontal,dy=reach*Math.sqrt(1-horizontal*horizontal);
  // Inverse of the yaw/pitch projection, including orbital inclination.
  const pitch=Math.atan(dy)-Math.asin(Math.sin(solarLat)*Math.hypot(1,dx,dy)/Math.hypot(1,dy));
  return {yaw:Math.PI+Math.atan2(dx,Math.cos(pitch)+dy*Math.sin(pitch)),pitch};
}

export function backdrop(scene,textures,dpr) {
  const u={
    galaxy:textures.skyFaces,glare:{value:textures.glare},dpr,
    coreRadiance:textures.coreRadiance,hasCore:{value:false},
    galacticFromWorld:{value:new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(galacticFrame.clone().invert()))},
    skyFromWorld:{value:new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(starFrame.clone().invert()))},
    extent:{value:new T.Vector2()},shift:{value:new T.Vector2()},exposure:{value:.88},catalogueWeight:{value:1},
    darkAdaptation:{value:0},
    solarCenter:{value:new T.Vector2()},solarAngle:{value:.01},sunWeight:{value:0},
    uncovered:{value:1},pixelAngle:{value:.001},flightGlow:{value:0}
  };
  textures.link(u);
  const sky=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:u,vertexShader:skyVS,fragmentShader:skyFS,depthWrite:false,depthTest:false
  }));
  const stars=new T.Points(catalogue(textures.starCatalogue),new T.ShaderMaterial({
    uniforms:u,vertexShader:starsVS,fragmentShader:starsFS,depthWrite:false,depthTest:false,
    blending:T.AdditiveBlending
  }));
  sky.renderOrder=-20;stars.renderOrder=-19;
  sky.frustumCulled=stars.frustumCulled=false;
  scene.add(sky,stars);

  const light=new T.Vector3(),sun=new T.Vector3(),direction=new T.Vector3();
  const disk=new T.Vector3();
  const pole=new T.Vector3(),ray=new T.Vector3();
  function occultation(worlds,camera,angle,f,distance=Infinity){
    let visible=1;
    const half=Math.max(angle,u.pixelAngle.value*.63);
    for(const b of worlds){
      if(!b.group.visible||!b.orbit||b.px<.45||b.depth<=0)continue;
      direction.copy(b.pos).add(b.group.parent.position).sub(camera.position);
      if(direction.length()>=distance)continue;
      // Stretch into the body's unit-sphere frame before testing its limb.
      ray.copy(sun);
      if(b.flat){
        pole.set(0,1,0).applyQuaternion(b.group.quaternion);
        const stretch=1/b.flat-1;
        ray.addScaledVector(pole,stretch*ray.dot(pole));
        direction.addScaledVector(pole,stretch*direction.dot(pole));
      }
      const angular=Math.asin(Math.min(1,b.rad/direction.length()));
      const separation=ray.angleTo(direction);
      visible=Math.min(visible,clearSun(half,angular,separation));
      if(b.u.backscatter)b.u.backscatter.value=u.sunWeight.value*
        Math.exp(-Math.abs(separation-angular)/Math.max(9/f,angular*.39));
    }
    u.uncovered.value=visible;
    for(const b of worlds)if(b.group.visible&&b.u.backscatter)b.u.backscatter.value*=Math.sqrt(visible);
  }
  return function updateSky(camera,pose,body,zoom,screen,sunPosition,planets) {
    const weight=pose.skyWeight??1;
    sky.visible=weight>0;
    // Nearby stars acquire parallax long before the sky changes from an
    // inside view of the Milky Way to an external view of the disc.
    u.catalogueWeight.value=pose.catalogueWeight??1;
    stars.visible=sky.visible&&u.catalogueWeight.value>0;
    if(!sky.visible)return 0;
    u.hasCore.value=!!textures.coreRadiance.value;
    const w=screen.x,h=screen.y,f=pose.skyFocal??skyFocal(w,h,zoom)*pose.lens;
    u.extent.value.set(w/(2*f),h/(2*f));
    u.shift.value.set((.5-pose.x)*w/f,(pose.y-.5)*h/f);
    u.exposure.value=(.865-(.27+.475*pose.solarCloseup)*pose.isolation)*weight;
    u.darkAdaptation.value=pose.level==null?0:T.MathUtils.smoothstep(pose.level,1.45,2.25);
    u.pixelAngle.value=1/(f*dpr.value);
    u.flightGlow.value=pose.passLight?1:0;
    if(sunPosition){
      // In flight the disk is live 3D geometry. Keep the inspection sky's
      // distant glare behind it, even when the Sun falls below one pixel.
      sun.subVectors(sunPosition,camera.position);
      const distance=sun.length(),radius=planets[0].rad/distance;
      light.copy(sun).transformDirection(camera.matrixWorldInverse);
      u.sunWeight.value=light.z<-.001?1-T.MathUtils.smoothstep(f*radius,6,24):0;
      if(pose.departure)u.sunWeight.value*=1-T.MathUtils.smoothstep(u.flightGlow.value?distance/AU:pose.span,5,38);
      if(u.sunWeight.value){
        u.solarCenter.value.set(light.x,light.y).multiplyScalar(-1/light.z);
        u.solarAngle.value=radius;
        occultation(planets,camera,radius,f,distance);
        if(u.flightGlow.value){
          // The exposure trails the visible disk as it clears the limb.
          const dx=Math.abs(u.solarCenter.value.x-u.shift.value.x)-w/(2*f);
          const dy=Math.abs(u.solarCenter.value.y-u.shift.value.y)-h/(2*f);
          const influence=1-T.MathUtils.smoothstep(Math.max(dx,dy),-.12,.23);
          u.exposure.value*=1-.34*influence*u.uncovered.value*u.sunWeight.value;
        }
        if(pose.departure&&u.uncovered.value>0){
          disk.set(pose.x*w+f*u.solarCenter.value.x,pose.y*h-f*u.solarCenter.value.y,f*radius);
          pose.sunDisk=disk;
        }
      }
      return 0;
    }
    u.sunWeight.value=body?T.MathUtils.smoothstep(pose.isolation,.74,.968):0;
    if(!u.sunWeight.value)return 0;
    // Both the terminator and the far Sun follow the current planet-to-Sun
    // vector. The viewer is only a few planetary radii away, even if the
    // overview is using compressed orbital distances.
    const planet=body.parent?planets[body.parent]:body;
    sun.copy(planet.pos).normalize().multiplyScalar(-planet.orbit.distanceAU*AU_KM);
    if(planet!==body){
      // Moon-to-primary separation in km, even on the compressed map.
      direction.subVectors(planet.pos,body.pos).normalize();
      sun.addScaledVector(direction,body.u.distanceR.value*planet.equator);
    }
    if(camera.isPerspectiveCamera){
      direction.copy(body.pos).add(body.group.parent.position).sub(camera.position);
      sun.addScaledVector(direction,body.equator/body.rad);
    }
    u.solarAngle.value=apparentRadius(sun.length());
    sun.normalize();
    light.copy(sun).transformDirection(camera.matrixWorldInverse);
    if(light.z>=-.001){u.sunWeight.value=0;return 0}
    u.solarCenter.value.set(light.x,light.y).multiplyScalar(-1/light.z);
    if(Math.abs(u.solarCenter.value.x-u.shift.value.x)>u.extent.value.x+.64||
       Math.abs(u.solarCenter.value.y-u.shift.value.y)>u.extent.value.y+.64){
      u.sunWeight.value=0;
      return 0;
    }
    disk.set(pose.x*w+f*u.solarCenter.value.x,pose.y*h-f*u.solarCenter.value.y,f*u.solarAngle.value);
    const distance=Math.hypot(disk.x-body.screen.x,disk.y-body.screen.y);
    const penumbra=Math.max(1.3,f*u.solarAngle.value);
    const planetPx=body.px;
    if(camera.isPerspectiveCamera)occultation(planets,camera,u.solarAngle.value,f);
    else u.uncovered.value=clearSun(penumbra,planetPx,distance);
    if(u.uncovered.value>0)pose.sunDisk=disk;
    if(camera.isPerspectiveCamera)return body.u.backscatter?.value??0;
    return u.sunWeight.value*u.uncovered.value*
      Math.exp(-Math.abs(distance-planetPx)/Math.max(8,planetPx*.35));
  };
}
