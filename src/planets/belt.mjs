import {markerVS,markerFS,stoneVS,stoneFS} from '../shaders/asteroids.mjs';
import * as T from 'three';
import {AU,TAU} from '../astronomy/orbits.mjs';
import {diameterScale,flightAU} from '../astronomy/bodies.mjs';
import diameters from '../../assets/data/belt-diameters.json' with {type:'json'};

// Effective diameters in km, sorted largest first, stored for offline use.
// https://ssd-api.jpl.nasa.gov/sbdb_query.api?fields=pdes,diameter&sb-class=MBA&sort=-diameter&limit=12000
// Apply the size distribution to our schematic orbits, not as ephemerides.
const count=diameters.length,types=4;

// Reuse the same ridges, impact basins and broken edges at all resolutions.
function shape(type,segments){
  const geo=new T.SphereGeometry(1,segments,Math.round(segments*.65));
  const xyz=geo.attributes.position,shade=new Float32Array(xyz.count);
  const s=type*3.31+1.04;
  const craters=[];
  for(let j=0;j<11;j++){
    const lon=s+j*2.4,z=Math.sin(s*2.3+j*1.83)*.88,r=Math.sqrt(1-z*z);
    const radius=j<2?.42-.125*j:.09+.082*(.5+.5*Math.sin(lon));
    craters.push([Math.cos(lon)*r,z,Math.sin(lon)*r,radius]);
  }
  const vec=new T.Vector3();
  for(let i=0;i<xyz.count;i++){
    const {x,y,z}=vec.fromBufferAttribute(xyz,i);
    const ridge=Math.sin(4*x+1.7*y+s)*Math.cos(3.6*z-y*2.9+s);
    let r=.982+.135*ridge+.062*Math.cos(6*y+4*z-s)*Math.cos(7*x-3*z);
    r+=.035*Math.sin(12*x+4*y+s)*Math.cos(15*z-8*y)+.011*Math.sin(32*z+23*y-s)*Math.cos(38*x-25*z);
    let ao=.95+.05*ridge;
    for(const [a,b,c,width] of craters){
      const d2=2*(1-x*a-y*b-z*c)/(width*width);
      if(d2>1.65)continue;
      const d=Math.sqrt(Math.max(0,d2)),pit=1-T.MathUtils.smoothstep(d,.16,.94);
      r+=width*(.079*Math.exp(-90*(d-.94)**2)-.31*pit);
      ao*=1-.28*pit;
    }
    const clip=Math.abs(x*.68+y*.57-z*.45);
    r=Math.min(r,(.83+.045*Math.sin(s))/Math.max(.1,clip));
    if(type===types)r=1.+(r-1.)*.022;
    xyz.setXYZ(i,x*r,y*r,z*r);shade[i]=ao;
  }
  geo.setAttribute('shade',new T.BufferAttribute(shade,1));
  geo.computeVertexNormals();
  // Equal-volume radius of this particular triangulation. Compensate for
  // the irregular shape and the different tessellation at each level.
  const ids=geo.index.array,a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  let sum=0;
  for(let i=0;i<ids.length;i+=3){
    a.fromBufferAttribute(xyz,ids[i]);
    b.fromBufferAttribute(xyz,ids[i+1]);
    c.fromBufferAttribute(xyz,ids[i+2]);
    sum+=a.dot(b.cross(c));
  }
  geo.userData.meanRadius=Math.cbrt(Math.abs(sum)/(8*Math.PI));
  return geo;
}

export function makeBelt(scene,dpr,textures){
  const group=new T.Group();
  group.name='Asteroid belt';scene.add(group);
  const pointsGeo=new T.BufferGeometry(),buffer=new T.InterleavedBuffer(new Float32Array(count*7),7);
  buffer.setUsage(T.DynamicDrawUsage);
  pointsGeo.setAttribute('position',new T.InterleavedBufferAttribute(buffer,3,0));
  pointsGeo.setAttribute('stone',new T.InterleavedBufferAttribute(buffer,4,3));
  const close=new T.Group();
  const opacity={value:1},compare={value:false},locators={value:true},localOrigin={value:close.position};
  const markers=new T.Points(pointsGeo,new T.ShaderMaterial({uniforms:{dpr,opacity,compare,locators,localOrigin},
    vertexShader:markerVS,fragmentShader:markerFS,transparent:true,depthWrite:false}));
  markers.frustumCulled=false;
  close.add(markers);group.add(close);
  const material=new T.ShaderMaterial({uniforms:{localOrigin,rockMap:{value:textures.mercury},
    slopeMap:{value:textures.lunar_slope},grain:{value:textures.granules}},
    vertexShader:stoneVS,fragmentShader:stoneFS,alphaToCoverage:true});
  textures.link?.(material.uniforms);
  const levels=[[10,960],[28,192],[92,20]].map(([segments,limit])=>{
    return Array.from({length:types+1},(_,type)=>{
      const capacity=type===types?1:limit;
      const mesh=new T.InstancedMesh(shape(type,segments),material,capacity);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(3*capacity),3).setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled=false;mesh.count=0;close.add(mesh);
      return mesh;
    });
  });
  let seed=9283629;
  function random(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  const all=new Array(count);
  for(let i=0;i<count;i++){
    const ad=(random()+random()+random())/3+.41*(random()-.5);
    const phase=random()*TAU,tilt=(random()+random()+random()-1.5)*.071*(random()+.33);
    const node=random()*TAU,size=random(),tone=random(),energy=random()**1.8;
    const r=44.6+ad*6.6;
    const axisAU=2.18+ad*1.1;
    all[i]={index:i,phase,orbitRadius:r,axisAU,omega:.0172021/axisAU**1.5,
      sinY:r*tilt*Math.cos(node),cosY:r*tilt*Math.sin(node),tone,energy,
      rad:.015+.128*size**5.5,seed:phase/TAU,spin:(.92+tone*1.42)*(energy>.36?-1:1),
      pos:new T.Vector3(),screen:new T.Vector2(),depth:0,px:0};
  }
  // A recognisable guide rock for the menu's close-up. Keep the same orbit
  // and surface when approaching it directly or returning to the overview.
  const guide=all[0];guide.rad=.267;guide.spin=.89;
  // Preserve the ordering of apparent sizes when switching scale. As for
  // planets, km denotes mean radius, independent of orbital position.
  const ranked=all.slice().sort((a,b)=>b.rad-a.rad);
  ranked.forEach((b,i)=>{b.displayRadius=b.rad;b.km=diameters[i]*.5});
  // The overview keeps the complete orbit catalogue on the GPU. Only a
  // pick or close approach needs individual world-space positions on the CPU.
  const orbitGeo=new T.BufferGeometry();
  const orbits=new Float32Array(count*3),paths=new Float32Array(count*3),stones=new Float32Array(count*4);
  for(const b of all){
    orbits.set([b.phase,b.omega,b.orbitRadius],b.index*3);
    paths.set([b.cosY,b.sinY,b.index],b.index*3);
    stones.set([b.rad,b.tone,b.energy,b.seed],b.index*4);
  }
  orbitGeo.setAttribute('position',new T.BufferAttribute(orbits,3));
  orbitGeo.setAttribute('path',new T.BufferAttribute(paths,3));
  orbitGeo.setAttribute('stone',new T.BufferAttribute(stones,4));
  const u={opacity,dpr,compare,locators,days:{value:0},focal:{value:0},orthoDepth:{value:0},farCount:{value:count}};
  const distant=new T.Points(orbitGeo,new T.ShaderMaterial({defines:{DISTANT:1},uniforms:u,
    vertexShader:markerVS,fragmentShader:markerFS,transparent:true,depthWrite:false}));
  distant.frustumCulled=false;group.add(distant);
  let day=0,positionDay=NaN,visibleCount=0,projection=null,physical=false;
  const visible=new Array(count);
  let orbitUnit=0,kmScale=0;
  function setScale(scale,names,flight=false,sizeScale=diameterScale){
    physical=flight;
    locators.value=names&&!physical;
    const unit=physical?flightAU:scale===2?AU:0;
    const size=scale===0?0:sizeScale;
    if(unit===orbitUnit&&size===kmScale)return;
    const moved=unit!==orbitUnit;
    orbitUnit=unit;kmScale=size;
    compare.value=scale!==0;
    // Clicks, zoom, both point renderers, and the meshes share this radius.
    for(const b of all){
      b.rad=compare.value?b.km*size:b.displayRadius;
      stones[b.index*4]=b.rad;
      if(moved){
        const r=unit?unit*b.axisAU:b.orbitRadius;
        const k=r/b.orbitRadius;
        orbits[b.index*3+2]=r;
        paths[b.index*3]=b.cosY*k;
        paths[b.index*3+1]=b.sinY*k;
      }
    }
    if(moved){
      orbitGeo.attributes.position.needsUpdate=orbitGeo.attributes.path.needsUpdate=true;
      positionDay=NaN;
    }
    orbitGeo.attributes.stone.needsUpdate=true;
    projection=null;visibleCount=0;
  }
  function locate(b){
    const a=b.phase+day*b.omega,c=Math.cos(a),s=Math.sin(a);
    b.pos.set(b.orbitRadius*c,b.sinY*s+b.cosY*c,-b.orbitRadius*s);
    if(orbitUnit)b.pos.multiplyScalar(orbitUnit*b.axisAU/b.orbitRadius);
  }
  function advance(days,focus){
    day=days;
    if(focus&&all[focus.index]===focus)locate(focus);
  }
  const local=new T.Matrix4(),view=new T.Matrix4();
  const orientation=new T.Quaternion(),size=new T.Vector3(),angles=new T.Euler(),relative=new T.Vector3();
  function insert(b,mesh,coverage){
    const index=mesh.count++;
    const a=b.phase+day*b.spin;
    orientation.setFromEuler(angles.set(.48*b.phase,a,b.energy*4.1,'ZXY'));
    size.set(1.11+.21*b.seed,.68+.29*b.energy,.82+.2*b.tone);
    if(compare.value){
      // The largest sample uses the nearly spherical proportions of Ceres.
      if(b===guide)size.set(1,.925,1);
      size.multiplyScalar(1/(Math.cbrt(size.x*size.y*size.z)*mesh.geometry.userData.meanRadius));
    }
    size.multiplyScalar(b.rad);
    local.compose(relative.subVectors(b.pos,close.position),orientation,size);
    mesh.setMatrixAt(index,local);
    mesh.instanceColor.setXYZ(index,b.seed,b.tone,coverage);
  }
  function upload(attribute,length){
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0,length);
    attribute.needsUpdate=true;
  }
  function render(camera,pose,w,h,focal,alpha,focus,picking=false){
    visibleCount=0;
    projection=null;
    if(physical){
      // At real distances even the largest sample is far below a pixel
      // outside this band. Skip the catalogue rather than drawing map pins.
      const radius=relative.subVectors(camera.position,scene.position).length()/flightAU;
      if(radius<1.75||radius>3.8)alpha=0;
    }
    group.visible=alpha>.001;
    if(!group.visible)return;
    opacity.value=alpha;
    const orth=camera.isOrthographicCamera;
    if(orbitUnit===AU)opacity.value*=T.MathUtils.clamp(focal/pose.dist/95,.05,1);
    const e=view.multiplyMatrices(camera.matrixWorldInverse,local.makeTranslation(scene.position)).elements;
    const cx=w*pose.x,cy=h*pose.y,points=buffer.array;
    const farCount=Math.min(count,Math.max(3200,Math.round(w*8.8)));
    if(!picking){
      // The belt fades out during planet transitions. Keep it on the GPU
      // instead of rebuilding 12,000 near-field positions for a few frames.
      // The true-scale tour also has a perspective camera. Its belt is
      // already subpixel as Earth fades out, so keep the same GPU path.
      const unresolved=orbitUnit===AU&&(orth||pose.environmentSpan!=null)&&guide.rad*focal/pose.dist<1.5;
      const far=!physical&&(pose.planetTransition||(orth?pose.dist:-e[14]-54)>focal/14||unresolved);
      distant.visible=far;close.visible=!far;
      if(far){
        u.days.value=day;u.focal.value=focal;u.orthoDepth.value=orth?pose.dist:0;
        u.farCount.value=farCount;
        projection=[camera,pose,w,h,focal,alpha,focus];
        return;
      }
    }
    // Rebase before float32 upload so a kilometre-scale target stays stable
    // even when its compressed heliocentric position is many radii away.
    if(physical)close.position.copy(camera.position).sub(scene.position);
    else close.position.copy(pose.target);
    if(day!==positionDay){
      positionDay=day;
      for(let i=0;i<count;i++)locate(all[i]);
    }
    // Only in tracking mode, fade foreground stones as they pass between
    // the lens and the selected rock. Leave free flight unobstructed by UI.
    let tx=0,ty=0,tz=0,tr=0;
    if(focus&&all[focus.index]===focus){
      const p=focus.pos;
      tz=-(e[2]*p.x+e[6]*p.y+e[10]*p.z+e[14]);
      const k=focal/(orth?pose.dist:tz);
      tx=cx+(e[0]*p.x+e[4]*p.y+e[8]*p.z+e[12])*k;
      ty=cy-(e[1]*p.x+e[5]*p.y+e[9]*p.z+e[13])*k;
      tr=k*focus.rad;
    }
    for(const level of levels)for(const mesh of level)mesh.count=0;
    let n=0;
    for(let i=0;i<count;i++){
      const b=all[i],p=b.pos;
      const depth=-(e[2]*p.x+e[6]*p.y+e[10]*p.z+e[14]);
      if(depth<=camera.near||depth>camera.far)continue;
      const k=focal/(orth?pose.dist:depth),px=b.rad*k;
      if(physical&&px*dpr.value<.12)continue;
      // Keep a sparser overview on small screens, restoring the entire
      // population on approach, regardless of the projection type.
      if(i>=farCount&&k<4+(i-farCount)/900)continue;
      const x=cx+(e[0]*p.x+e[4]*p.y+e[8]*p.z+e[12])*k;
      const margin=px*1.8+1;
      if(x< -margin||x>w+margin)continue;
      const y=cy-(e[1]*p.x+e[5]*p.y+e[9]*p.z+e[13])*k;
      if(y< -margin||y>h+margin)continue;
      let coverage=orth||focus===b?1:T.MathUtils.smoothstep(depth/b.rad,1.42,3.7);
      if(tr>8&&b!==focus&&depth<tz){
        const gap=Math.hypot(x-tx,y-ty)-px*1.18;
        coverage*=1-T.MathUtils.smoothstep(tr,8,30)*(1-T.MathUtils.smoothstep(gap,tr*.92,tr*1.4));
      }
      if(coverage<.1)continue;
      b.depth=depth;b.px=px;b.screen.set(x,y);
      visible[visibleCount++]=b;
      if(picking)continue;
      if(px>=2.3){
        const mesh=levels[px<11?0:px<48?1:2][compare.value&&b===guide?types:i%types];
        if(mesh.count<mesh.instanceMatrix.count){insert(b,mesh,coverage);continue}
      }
      const j=n++*7;
      points[j]=p.x-close.position.x;points[j+1]=p.y-close.position.y;points[j+2]=p.z-close.position.z;
      points[j+3]=px;points[j+4]=b.tone;points[j+5]=b.energy;points[j+6]=b.seed;
    }
    if(picking)return;
    pointsGeo.setDrawRange(0,n);markers.visible=n>0;
    if(n)upload(buffer,n*7);
    for(const level of levels)for(const mesh of level){
      mesh.visible=mesh.count>0;
      if(mesh.visible){
        upload(mesh.instanceMatrix,mesh.count*16);
        upload(mesh.instanceColor,mesh.count*3);
      }
    }
  }
  function pick(x,y,padding=6,prefer=null){
    if(projection)render(...projection,true);
    let best=null,score=Infinity;
    for(let i=0;i<visibleCount;i++){
      const b=visible[i],dx=x-b.screen.x,dy=y-b.screen.y;
      const r=Math.max(padding,b.px*1.16);
      if(Math.abs(dx)>r||Math.abs(dy)>r)continue;
      const d=Math.hypot(dx,dy);
      if(d>r)continue;
      if(b===prefer)return b;
      const rank=d/(b.px+.28)+b.depth*.0002;
      if(rank<score){best=b;score=rank}
    }
    return best;
  }
  // Share the fixed, cratered geometry. Each population keeps its own
  // instance data, material and light direction.
  const rockGeometry=(type,detailed)=>levels[detailed?2:1][type].geometry;
  return {guide,rockGeometry,at:index=>all[index],setScale,advance,render,pick,get near(){return group.visible&&close.visible&&levels[2].some(mesh=>mesh.visible)}};
}
