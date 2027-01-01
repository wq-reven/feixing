import * as T from 'three';
import {galacticFrame} from '../astronomy/frames.mjs';
import {AU} from '../astronomy/orbits.mjs';
import {LY,R0} from './cosmic-zoom.mjs';
import {discVS,discFS,speckVS,speckFS,armVS,armFS} from '../shaders/galaxy.mjs';
import {localGroup} from '../astronomy/local-group.mjs';
import {groupVS,groupFS,knotsVS,knotsFS} from '../shaders/local-group.mjs';
import {galaxyField} from './galaxy-field.mjs';
import {horizon} from './horizon.mjs';
import {cosmicWeb} from './cosmic-web.mjs';
import {stellarVS,stellarFS} from '../shaders/star-passage.mjs';
import {fillForeground,foregroundCapacity,foregroundWeight} from './stellar-foreground.mjs';
import {galacticCore} from './galactic-core.mjs';
import {oortCloud} from './oort-cloud.mjs';

const {smoothstep,clamp}=T.MathUtils;
const galacticInverse=galacticFrame.clone().invert();
const labels=new Map([[0,'三体'],[3,'巴纳德星'],[8,'天狼星'],[20,'南河三'],[4,'沃尔夫 359'],
  [5,'拉兰德 21185'],[12,'天苑四'],[67,'河鼓二'],[166,'织女星']]);
const variable=value=>({value});
const additive={transparent:true,blending:T.AdditiveBlending,depthTest:false,depthWrite:false};
const milkyUnit=AU*LY;
// Keep decode and the seeded star populations off the animation thread.
// One short-lived worker hands its typed arrays to the renderer by transfer.
async function loadFields(){
  const url=new URL('../../assets/data/galactic-disc.webp',import.meta.url);
  const blob=await fetch(url).then(r=>r.ok?r.blob():null).catch(()=>null);
  const input={blob,LY,R0};
  if(typeof Worker==='function'&&typeof OffscreenCanvas==='function'){
    let worker;
    try{
      worker=new Worker(new URL('./star-fields.worker.mjs',import.meta.url),{type:'module'});
      return await new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
        worker.onerror=e=>{e.preventDefault();reject(Error(e.message))};
        worker.postMessage(input);
      });
    }catch{ /* Fall back to the same deterministic fields on the main thread. */ }
    finally{worker?.terminate()}
  }
  const {buildFields}=await import('./star-fields.mjs');
  return buildFields(input);
}
function turbulence(raw){
  const noise=new T.DataTexture(raw,256,256);
  noise.wrapS=noise.wrapT=T.RepeatWrapping;
  noise.generateMipmaps=true;
  noise.magFilter=T.LinearFilter;
  noise.minFilter=T.LinearMipmapLinearFilter;
  noise.needsUpdate=true;
  return noise;
}
function points(group,kind,{pos,light},dpr,exposure=null){
  const count=pos.length/3;
  const u={opacity:variable(0),span:variable(1),unitLy:variable(milkyUnit),dpr,...exposure};
  const options={...additive,uniforms:u,defines:{[kind]:1}};
  const quads=!!exposure?.previousClip;
  const geo=quads?new T.InstancedBufferGeometry():new T.BufferGeometry();
  let layer;
  if(quads){
    // One instanced draw per population. Keep the whole footprint when
    // a bright core passes just outside the viewport or gl_PointSize limit.
    geo.setIndex([0,1,2,0,2,3]);
    geo.setAttribute('position',new T.Float32BufferAttribute([-.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,.5,0],3));
    geo.setAttribute('stellarPosition',new T.InstancedBufferAttribute(pos,3));
    geo.setAttribute('glow',new T.InstancedBufferAttribute(light,4));
    layer=new T.Mesh(geo,new T.ShaderMaterial({...options,vertexShader:stellarVS,fragmentShader:stellarFS}));
  }else{
    const arm=kind==='ARMS';
    geo.setAttribute('position',new T.BufferAttribute(pos,3));
    geo.setAttribute('glow',new T.BufferAttribute(light,4,arm));
    layer=new T.Points(geo,new T.ShaderMaterial({...options,
      vertexShader:arm?armVS:speckVS,fragmentShader:arm?armFS:speckFS}));
  }
  layer.renderOrder=kind==='REMOTE'?-17:-10;
  layer.frustumCulled=layer.visible=false;
  group.add(layer);
  function draw(span,opacity,quality=1){
    layer.visible=opacity>.001;
    if(!layer.visible)return;
    if(quads)geo.instanceCount=Math.round(count*quality);
    else geo.setDrawRange(0,Math.round(count*quality));
    u.opacity.value=opacity;u.span.value=span;
  }
  // Reuse the GPU input positions for ray selection. No per-star DOM or
  // raycaster objects, and no additional copy of the catalogue.
  draw.layer=layer;
  if(quads)draw.particles={pos,light,geo,layer};
  return draw;
}
function catalogue(data,group,dpr,names,exposure){
  const table=new DataView(data),count=data.byteLength/8;
  // HYG rows 0,1,2 are Proxima and Alpha Centauri B,A. The overview
  // uses one destination at Proxima. Omit the pair from both the draw
  // buffer and ray picking. Keep the original row IDs for every label.
  const p=new Float32Array((count-2)*3),c=new Float32Array((count-2)*4);
  for(let slot=0;slot<count-2;slot++){
    const i=slot===0?0:slot+2,j=slot*3,k=slot*4;
    for(let l=0;l<3;l++)p[j+l]=table.getInt16(i*8+2*l,true)*3.26156/375;
    const mag=table.getUint8(8*i+6)/10-5;
    const bv=table.getUint8(8*i+7)/100-.4;
    const tone=clamp((bv+.15)/1.97,0,1);
    c[k]=.65+.58*tone;c[k+1]=.87-.30*tone+.19*Math.sin(tone*Math.PI);
    c[k+2]=1.18-.81*tone;
    c[k+3]=clamp(1.1-.094*mag,.15,1);
    if(labels.has(i)){
      const v=new T.Vector3().fromArray(p,j);
      names.set(i,{name:labels.get(i),pos:v});
      c[k+3]=Math.max(.86,c[k+3]);
    }
  }
  return points(group,'CATALOG',{pos:p,light:c},dpr,exposure);
}
function starBuffer(group,kind,dpr,exposure,capacity){
  const local={pos:new Float32Array(capacity*3),light:new Float32Array(capacity*4)};
  const draw=points(group,kind,local,dpr,exposure);
  const {geo}=draw.particles;
  const attrs=[geo.attributes.stellarPosition,geo.attributes.glow];
  for(const attr of attrs)attr.setUsage(T.DynamicDrawUsage);
  function upload(count){
    for(const attr of attrs){
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,count*attr.itemSize);
      attr.needsUpdate=true;
    }
  }
  return {local,draw,upload,capacity};
}
// The transition shader reaches .52 of the Sun-eye distance. Keep a
// slightly wider sphere resident, so even a long sideways flight has no
// popping and only a few thousand instances need to reach the GPU.
function stellarPassage(data,group,dpr,exposure){
  const {pos,light,batch}=data;
  const {local,draw,upload,capacity}=starBuffer(group,'PASSAGE',dpr,exposure,6144);
  const close=starBuffer(group,'FLYBY',dpr,exposure,foregroundCapacity);
  const eye=new T.Vector3(),last=new T.Vector3();
  let count=0,radius=0,quality=0;
  function update(camera,origin,opacity,density,clip,spanLy){
    eye.subVectors(camera.position,origin).applyQuaternion(galacticInverse).divideScalar(milkyUnit);
    const d=eye.length(),fade=opacity*smoothstep(d,180,365)*(1-smoothstep(d,12400,22600));
    const weight=opacity*foregroundWeight(spanLy)*(1-smoothstep(d,12600,22600));
    const n=weight>.001?fillForeground(close.local,eye,clip,density):0;
    if(n)close.upload(n);
    close.draw(d,n?weight:0,n/close.capacity);
    if(fade<=.001){draw(d,0);return}
    if(quality!==density||eye.distanceToSquared(last)>(.028*radius)**2){
      const reach=d*.57,limit=reach*reach;
      count=0;radius=d;quality=density;last.copy(eye);
      for(let lo=0,r=280;lo<pos.length/3;lo+=batch,r*=2){
        if(d+reach<r||d-reach>r*2)continue;
        const end=lo+Math.round(batch*density);
        for(let i=lo;i<end&&count<capacity;i++){
          const p=i*3,x=pos[p]-eye.x,y=pos[p+1]-eye.y,z=pos[p+2]-eye.z;
          if(x*x+y*y+z*z>=limit)continue;
          const c=i*4;
          for(let k=0;k<3;k++)local.pos[3*count+k]=pos[p+k];
          for(let k=0;k<4;k++)local.light[4*count+k]=light[c+k];
          count++;
        }
      }
      upload(count);
    }
    draw(d,fade,count/capacity);
  }
  update.particles=draw.particles;
  update.close=close.draw;
  return update;
}
function sunMarker(group,dpr){
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute([0,0,0],3));
  const opacity=variable(0),diameter=variable(60);
  const pin=new T.Points(geo,new T.ShaderMaterial({...additive,uniforms:{dpr,opacity,diameter},
    vertexShader:`
      uniform float dpr,diameter;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=diameter*dpr;
      }`,
    fragmentShader:`
      uniform float opacity;
      void main(){
        vec2 p=(gl_PointCoord-.5)*60.;
        float d=length(p);
        float halo=exp(-d*.182)*.91+exp(-d*.093)*.32;
        vec3 c=vec3(1.,.51,.125)*halo+vec3(1.,.97,.81)*(1.-smoothstep(1.55,3.1,d));
        c+=vec3(1.,.76,.4)*.44*exp(-abs(p.y)*2.2-abs(p.x)*.115);
        gl_FragColor=vec4(c,opacity*(1.-smoothstep(22.,30.,d)));
      }`
  }));
  pin.visible=pin.frustumCulled=false;pin.renderOrder=6;
  group.add(pin);
  return (weight,size)=>{pin.visible=weight>.001;opacity.value=weight;diameter.value=size};
}

function companions(group,material){
  const bounds=new T.BoxGeometry(2.4,2.4,2.4);
  const survey=variable(null),observed=variable(0);
  const members=localGroup.map((item,kind)=>{
    const u={...material,viewer:variable(new T.Vector3()),weight:variable(0),kind:variable(kind),
      survey,observed,pixels:variable(0)};
    const body=new T.Mesh(bounds,new T.ShaderMaterial({...additive,side:T.BackSide,uniforms:u,
      vertexShader:groupVS,fragmentShader:groupFS}));
    body.quaternion.copy(item.rotation);
    body.position.copy(item.pos);
    // Keep the four optical radii in the same light-year units as their positions.
    body.scale.setScalar(item.radius);
    // Submit the four tiny bounding boxes together, even if clipped. This
    // binds the shared volume pipeline before M31 enters the viewport.
    body.frustumCulled=false;
    body.visible=false;
    body.renderOrder=-16.5;
    group.add(body);
    return {...item,body,u,inverse:item.rotation.clone().invert(),alpha:0};
  });
  function install({pos,power}){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(pos,3));
    geo.setAttribute('power',new T.BufferAttribute(power,2));
    for(const m of members){
      const points=new T.Points(geo,new T.ShaderMaterial({...additive,uniforms:m.u,vertexShader:knotsVS,fragmentShader:knotsFS}));
      points.scale.z=m.id==='lmc'?4:m.id==='smc'?8:1;
      points.renderOrder=-15;points.frustumCulled=points.visible=false;
      m.knots=points;
      m.body.add(points);
    }
  }
  // Hand each shrinking volume to a filtered point at the very same centre.
  const centres=[new T.Vector3(0,0,-R0),...members.map(m=>m.pos)];
  const dots=new T.BufferGeometry().setFromPoints(centres);
  const extent=new T.BufferAttribute(new Float32Array(2*centres.length),2);
  dots.setAttribute('extent',extent);
  const compact=new T.Points(dots,new T.ShaderMaterial({...additive,uniforms:{dpr:material.dpr},
    vertexShader:`
      uniform float dpr;
      attribute vec2 extent;
      varying vec3 spot;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=ceil((3.*extent.x+5.)*dpr);
        spot=vec3(extent,gl_PointSize/dpr);
      }`,
    fragmentShader:`
      varying vec3 spot;
      void main(){
        vec2 p=(gl_PointCoord-.5)*spot.z;
        float q=dot(p,p),r2=spot.x*spot.x;
        float core=.74*r2/(r2+.95)*exp(-q/(.48+.05*r2));
        float halo=.16*r2/(r2+2.2)*exp(-q/(.58+.30*r2));
        gl_FragColor=vec4(vec3(1.,.87,.76),spot.y*(core+halo));
      }`}));
  compact.frustumCulled=compact.visible=false;
  compact.renderOrder=-16.4;
  group.add(compact);
  const eye=new T.Vector3(),frustum=new T.Frustum(),bound=new T.Sphere();
  const view=new T.Matrix4(),point=new T.Vector3();
  function volumeWeight(index,radius,focal,alpha){
    const depth=-point.copy(centres[index]).applyMatrix4(view).z/milkyUnit;
    const px=radius*focal/Math.max(1,depth);
    const resolved=smoothstep(px,2.5,7);
    const weight=alpha*(1-resolved);
    extent.setXY(index,weight>0?px:0,weight);
    if(weight>.001)compact.visible=true;
    return alpha*resolved;
  }
  function update(camera,origin,focal,clip,fade,home){
    view.multiplyMatrices(camera.matrixWorldInverse,group.matrix);
    compact.visible=false;
    const discWeight=volumeWeight(0,50000,focal,home);
    if(fade>0)frustum.setFromProjectionMatrix(clip);
    eye.copy(camera.position).sub(origin).applyQuaternion(galacticInverse).divideScalar(milkyUnit);
    for(let i=0;i<members.length;i++){
      const member=members[i];
      const {pos,radius,inverse,body,u}=member;
      // Distant galaxies are progressively obscured when the sightline
      // crosses the Milky Way. The foreground Clouds keep their own parallax.
      const dy=eye.y-pos.y,t=dy?eye.y/dy:-1;
      const r=t>0&&t<1?Math.hypot(eye.x+t*(pos.x-eye.x),eye.z+t*(pos.z-eye.z)+R0):Infinity;
      const range=eye.distanceTo(pos);
      u.pixels.value=radius*focal/Math.max(range,1);
      member.alpha=fade*(.035+.965*smoothstep(r,23500,54000));
      u.weight.value=volumeWeight(i+1,radius,focal,member.alpha);
      body.visible=u.weight.value>.001;
      // Pixel size alone also selects large companions *behind* the eye.
      // Cull their 56k point sets in the same coordinate system as the disc.
      if(member.knots)member.knots.visible=body.visible&&u.pixels.value>65&&
        frustum.intersectsSphere(bound.set(pos,radius*1.21));
      if(body.visible)u.viewer.value.subVectors(eye,pos).applyQuaternion(inverse).divideScalar(radius);
    }
    if(compact.visible)extent.needsUpdate=true;
    return discWeight;
  }
  return {members,update,install,useSurvey(texture){survey.value=texture;observed.value=1}};
}

export function milkyWay(scene,screen,dpr,redraw,{textures,upload},compile,rockGeometry){
  const group=new T.Group(),ecliptic=new T.Group();
  // On MSAA back buffers many drivers expand every point into multisampled
  // geometry. The 245,760 Gaussian star profiles are already antialiased.
  // Isolate just their additive pass and reuse the disc for compositing.
  const armScene=new T.Scene(),armLight=variable(null),armSize=new T.Vector2();
  armScene.matrixAutoUpdate=false;
  let armTarget=null,starsBound=false;
  function renderArms(renderer,camera){
    armLight.value=null;
    if(!ready||!group.visible)return;
    web.render(renderer,camera);
    const layer=arms.layer,live=disc.visible&&layer.visible;
    // Upload the static buffers on an earlier frame of a continuous tour.
    // One transparent point is enough to prime the actual GPU pipeline.
    if(!live&&(starsBound||lastSpan>9500))return;
    renderer.getDrawingBufferSize(armSize);
    const w=live?armSize.x:1,h=live?armSize.y:1;
    if(!armTarget)armTarget=new T.WebGLRenderTarget(w,h,{depthBuffer:false,samples:0});
    else armTarget.setSize(w,h);
    if(!live){
      layer.visible=true;
      layer.geometry.setDrawRange(0,1);
    }
    armScene.matrix.copy(group.matrix);
    armScene.matrixWorldNeedsUpdate=true;
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(armTarget);
    try{renderer.render(armScene,camera)}
    finally{
      renderer.setRenderTarget(previous);
      if(!live)layer.visible=false;
    }
    starsBound=true;
    if(live)armLight.value=armTarget.texture;
  }
  group.add(ecliptic);scene.add(group);
  group.scale.setScalar(milkyUnit);
  const web=cosmicWeb(group,milkyUnit,screen,redraw,compile);
  const background=horizon(group,milkyUnit,screen,dpr,redraw,compile,upload);
  group.quaternion.copy(galacticFrame);
  ecliptic.quaternion.copy(galacticInverse);
  group.visible=false;
  const names=new Map(),orientation=new T.Quaternion(),matrix=new T.Matrix4();
  const lastClip=new T.Matrix4();
  const exposure={screen,previousClip:variable(new T.Matrix4()),exposureTime:variable(0),inbound:variable(0)};
  let lastSpan=0,lastWidth=0,lastHeight=0;
  const u={atlas:variable(null),clouds:variable(null),extent:variable(new T.Vector2()),shift:variable(new T.Vector2()),
    galacticView:variable(new T.Matrix3()),origin:variable(new T.Vector3()),opacity:variable(0),footprint:variable(1),
    extentLy:variable(1),samples:variable(15),dpr,armLight};
  let ice,near,passage,field,arms,galaxies,marker,disc;
  let neighbours,core,outerField,fieldMissing=false,surveyLoaded=false;
  let ready=false,started=false,unavailable=false,iceWarmed=false;
  function prepare(){
    if(started)return;
    started=true;
    core=galacticCore(scene,textures,u.clouds,dpr,compile);
    const material={clouds:u.clouds,dpr,optical:variable(null),hasOptical:variable(0)};
    neighbours=companions(group,material);
    marker=sunMarker(group,dpr);
    // Submit the hidden layers while approaching the solar system. The
    // driver can link them without a first-use wait in the middle of a zoom.
    disc=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({...additive,uniforms:u,
      vertexShader:discVS,fragmentShader:discFS}));
    disc.visible=disc.frustumCulled=false;disc.renderOrder=-16;
    group.add(disc);
    compile(group);
    async function lightMap(url,install){
      try{
        const texture=await new T.TextureLoader().loadAsync(url.href);
        texture.flipY=false;
        await upload(texture,()=>true);
        install(texture);
      }catch(e){console.warn('星系观测图暂时不可用，使用基础模型',url.pathname,e)}
    }
    Promise.all([
      lightMap(new URL('../../assets/data/neighbour-light.webp',import.meta.url),neighbours.useSurvey),
      lightMap(new URL('../../assets/data/galaxy-light.webp',import.meta.url),texture=>{
        material.optical.value=texture;material.hasOptical.value=1;
      })
    ]).then(()=>{surveyLoaded=true;redraw()});
    fetch(new URL('../../assets/data/galaxy-field.bin',import.meta.url)).then(async response=>{
      if(!response.ok)throw Error('Galaxy catalogue');
      outerField=galaxyField(group,await response.arrayBuffer(),milkyUnit,screen,material);
      compile(outerField.mesh);redraw();
    }).catch(e=>{fieldMissing=true;console.warn('河外星系数据暂时不可用',e);redraw()});
    fetch(new URL('../../assets/data/neighbours.bin',import.meta.url)).then(async response=>{
      if(!response.ok)throw Error('HYG');
      const data=await response.arrayBuffer();
      if(data.byteLength!==19463*8)throw Error('HYG');
      near=catalogue(data,group,dpr,names,exposure);
      compile(near.particles.layer);redraw();
    }).catch(e=>console.warn('近邻星表暂时不可用',e));
    loadFields().then(async data=>{
      ice=oortCloud(ecliptic,data.ice,screen,dpr,textures,rockGeometry);
      passage=stellarPassage(data.passage,group,dpr,exposure);
      galaxies=points(group,'REMOTE',data.remote,dpr);
      core.installStars(data.stars);
      if(!data.atlas)throw Error('Atlas unavailable');
      field=points(group,'TRACERS',data.tracers,dpr,exposure);
      arms=points(armScene,'ARMS',data.arms,dpr,{screen});
      compile(armScene);
      neighbours.install(data.associations);
      compile(group);
      const {pixels,width,height}=data.atlas;
      const atlas=new T.DataTexture(pixels,width,height);
      atlas.generateMipmaps=true;
      atlas.minFilter=T.LinearMipmapLinearFilter;
      atlas.magFilter=T.LinearFilter;
      atlas.needsUpdate=true;
      const noise=turbulence(data.clouds.pixels);
      // Use the same strip budget as the high-resolution planet maps.
      await upload(atlas,()=>true);
      await upload(noise,()=>true);
      u.atlas.value=atlas;u.clouds.value=noise;
      ready=true;redraw();
    }).catch(e=>{unavailable=true;console.warn('银河分布图暂时不可用',e);redraw()});
  }
  function update(pose,state,origin,moving,sunSize=0,dt=0){
    group.visible=!!pose;
    if(!pose){
      lastSpan=0;core?.hide();
      web.release();
      if(armTarget){armTarget.dispose();armTarget=null;armLight.value=null}
      return;
    }
    prepare();
    group.position.copy(origin);
    const {camera,f}=pose,span=pose.environmentSpan;
    const ly=span/LY,w=screen.value.x,h=screen.value.y;
    web.update(pose);
    background.update(pose);
    const outer=core.update(pose,state,origin,w,h,dt);
    // Reuse a pair of matrices instead of recording a trail per star.
    // A cut, resize, pause or a first frame always has a closed shutter.
    const shift=lastSpan>0?Math.abs(Math.log(ly/lastSpan)):Infinity;
    const continuous=moving&&dt>0&&dt<.105&&w===lastWidth&&h===lastHeight&&shift<.4;
    exposure.exposureTime.value=continuous&&shift>1e-8&&ly<18000?Math.min(1.35,.013/dt):0;
    exposure.previousClip.value.copy(lastClip);
    group.updateMatrix();
    lastClip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(group.matrix);
    lastSpan=ly;lastWidth=w;lastHeight=h;
    const quality=state.profile.id,low=quality==='low',medium=quality==='medium';
    const density=low?.36:medium?.63:1;
    const coverage=clamp(Math.min(w,h)/860,.4,1.25);
    exposure.inbound.value=pose.proximaProgress??0;
    const arriving=pose.solarArrival!==undefined;
    const local=arriving?smoothstep(pose.solarArrival,.07,.30):1-smoothstep(exposure.inbound.value,.45,.63);
    ice?.update(pose,origin,local*(1-smoothstep(ly,4.5,15)),density);
    const crowd=smoothstep(ly,31,141);
    passage?.(camera,origin,local,density,lastClip,ly);
    // Retain the HYG neighbourhood while the surrounding disc resolves.
    // Let it merge before individual sources stack up on a single pixel.
    near?.(ly,local*smoothstep(ly,.28,3)*(1-smoothstep(ly,425,1670))*(1-crowd*(1-.48*Math.sqrt(coverage))));
    // Fade the locator's glow with its label before the neighbouring galaxies.
    const strength=state.names?1:1-smoothstep(ly,2,60);
    const visible=state.uniformTrip?smoothstep(span,.2,.9):smoothstep(pose.level,.48,.72);
    const fromProxima=arriving?1-smoothstep(pose.solarArrival,.66,.95):smoothstep(exposure.inbound.value,.05,.42);
    marker(visible*(1-smoothstep(sunSize,1.45,5.8))*pose.sunMarkerWeight*Math.max(strength,fromProxima),
      T.MathUtils.lerp(64-41*smoothstep(Math.log10(span),1,10),46,fromProxima));
    galaxies?.(ly,.77*(1-pose.skyWeight)*smoothstep(pose.coreRadii,540,2300)*(1-smoothstep(pose.mapLevel,6.9,8.35))*
      (1-smoothstep(pose.fieldMpc,5,34)),density);
    if(!ready)return;
    if(!iceWarmed&&ly<15){
      // Only near the solar system. Avoid uploading ice-rock textures on
      // the first two frames of a direct start in the Orion arm.
      iceWarmed=true;
      const previews=[textures.mercury,textures.lunar_slope,textures.granules];
      Promise.all(previews.map(map=>upload(map,()=>true)))
        .catch(()=>console.warn('冰岩纹理将在靠近时上传'));
    }
    outerField?.update(pose);
    // Resolve the overexposed centre into individual stars before it
    // fills the field. Environment span here remains heliocentric.
    const resolve=1-smoothstep(pose.coreDistance,5000,33000);
    const survey=1-smoothstep(pose.fieldMpc,5,36);
    const home=local*(1-pose.skyWeight)*
      (.016+.984*outer*(1-.63*resolve))*smoothstep(pose.coreDistance,.16,1.);
    const fade=neighbours.update(camera,origin,f,lastClip,pose.neighbourWeight*survey,home*survey);
    // The projected area of the disc shrinks rapidly towards an edge-on
    // view. Keep bright individual tracers from washing out the dust lane.
    const angle=Math.abs(Math.sin(pose.pitch)),wide=smoothstep(ly,960,17000);
    const glow=(.035+.44*angle)*Math.pow(coverage,1.9);
    // Reduce the projected pile-up of remote tracers when looking along
    // the disc. Foreground stars remain distinct against the stellar lane.
    const ridge=1-.36*smoothstep(ly,500,2400)*(1-smoothstep(angle,.06,.29));
    // The heliocentric tracers are deliberately oversampled near the Sun.
    // Resolve the disc with its own distribution as that region contracts.
    const opening=smoothstep(ly,9500,20600);
    field(ly,outer*local*smoothstep(ly,45,155)*T.MathUtils.lerp(.68*coverage*ridge,glow,wide)
      *(1-smoothstep(ly,10500,18100)),density);
    const pixelLy=ly/Math.min(w,h,1080);
    const resolved=opening*(1-smoothstep(pixelLy,90,157))*smoothstep(angle,.025,.38);
    const passes=low?1:medium?2:3;
    arms(ly,outer*local*resolved*Math.sqrt(3*coverage/passes),passes/3);
    disc.visible=fade>.001;
    if(!disc.visible)return;
    u.opacity.value=fade;
    u.samples.value=globalThis.__RECORD_FULL_RES__?17:low?9:medium?11:moving||w*dpr.value>2500?13:17;
    u.extentLy.value=ly/1000;
    u.extent.value.set(w/(2*f),h/(2*f));
    u.shift.value.set((.5-pose.x)*w/f,(pose.y-.5)*h/f);
    u.footprint.value=1/(f*dpr.value);
    u.origin.value.copy(camera.position).sub(origin).applyQuaternion(galacticInverse).divideScalar(milkyUnit*1000);
    u.origin.value.z+=R0/1000;
    // Above the plane the thin disc accounts for the high-frequency
    // detail. Spend the full integration budget on grazing rays instead.
    if(!globalThis.__RECORD_FULL_RES__&&moving&&Math.abs(u.origin.value.y)>9&&angle>.48)u.samples.value=7;
    orientation.copy(galacticInverse).multiply(camera.quaternion);
    u.galacticView.value.setFromMatrix4(matrix.makeRotationFromQuaternion(orientation));
  }
  const point=new T.Vector3();
  function project(x,y,z,camera){
    point.set(x,y,z).applyMatrix4(group.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    if(point.z>=0)return null;
    const depth=-point.z/milkyUnit;
    point.applyMatrix4(camera.projectionMatrix);
    return [(1+point.x)*.5*screen.value.x,(1-point.y)*.5*screen.value.y,depth];
  }
  const sight=new T.Vector3(),from=new T.Vector3(),towards=new T.Vector3();
  const centre=new T.Vector3(0,0,-R0);
  function pick(x,y,pose,tag,touch){
    const {camera,f}=pose,{x:w,y:h}=screen.value;
    const range=pose.environmentSpan/LY;
    // Cast in the same heliocentric Galactic frame used by the volume.
    from.copy(camera.position).sub(group.position).applyQuaternion(galacticInverse).divideScalar(milkyUnit);
    const rayAt=(x,y)=>sight.set((x-w*pose.x)/f,(h*pose.y-y)/f,-1)
      .applyQuaternion(camera.quaternion).applyQuaternion(galacticInverse);
    function hit(p,centre=false,galaxy){
      return {point:p.clone().multiplyScalar(milkyUnit).applyQuaternion(galacticFrame),centre,galaxy};
    }
    if(tag)return hit(towards.copy(from).addScaledVector(rayAt(tag.x,tag.y),tag.depth),true,tag.galaxy);
    if(pose.fieldMpc>9&&pose.fieldMpc<850){
      for(const item of web.markers){
        const {x:sx,y:sy,z:sz}=item.pos;
        const pt=project(sx,sy,sz,camera);
        if(pt&&Math.hypot(pt[0]-x,pt[1]-y)<(touch?17:9))return hit(item.pos,true);
      }
    }
    const rock=ice?.pick(x,y,pose,touch);
    if(rock)return rock;
    rayAt(x,y);
    if(range<.25)return null;
    const tolerance=touch?12:5;
    let best=null,score=Infinity;
    function test(p,px){
      const t=towards.subVectors(p,from).dot(sight)/sight.lengthSq();
      if(t<=0)return;
      const miss=towards.addScaledVector(sight,-t).length()*f/t;
      if(miss<px&&miss<score){best=p;score=miss}
    }
    if(pose.sunMarkerWeight>0)test(zero,tolerance+2);
    if(range<480)for(const item of names.values())test(item.pos,tolerance);
    if(range>5000){
      if(pose.fieldMpc<36&&50000*f/pose.coreDistance>.75)test(centre,tolerance+3);
      if(neighbours)for(const item of neighbours.members)if(item.alpha>.03)
        test(item.pos,Math.max(tolerance,item.radius*f/from.distanceTo(item.pos)));
    }
    if(best)return hit(best,score<=tolerance,neighbours?.members.find(m=>m.pos===best)?.id);
    const remote=outerField?.pick(x,y,camera,f,touch);
    if(remote)return hit(remote.pos,true,remote.id);
    // A tight picking cone around the light ray. Faint blended star fields
    // on the distant disk use the plane intersection below instead.
    if(range<1800||passage?.particles.layer.visible||passage?.close.particles.layer.visible){
      const rr=sight.lengthSq(),tol2=((touch?5:2.7)/f)**2;
      let miss2=tol2,found=false;
      for(const draw of [passage?.close,passage,near,field]){
        if((draw===near||draw===field)&&range>=1800)continue;
        const p=draw?.particles;
        if(!p?.layer.visible)continue;
        const {pos,light,geo}=p;
        const close=draw===passage?.close,opacity=p.layer.material.uniforms.opacity.value;
        for(let i=0;i<geo.instanceCount;i++){
          if(light[i*4+3]<.35||close&&light[i*4+1]*opacity<.15)continue;
          const j=i*3,dx=pos[j]-from.x,dy=pos[j+1]-from.y,dz=pos[j+2]-from.z;
          const t=(dx*sight.x+dy*sight.y+dz*sight.z)/rr;
          if(t<.035*range||t>4.8*range)continue;
          const r=(dx*dx+dy*dy+dz*dz)/(t*t)-rr;
          if(r>=miss2)continue;
          const radial=Math.hypot(pos[j],pos[j+1],pos[j+2]);
          if(draw===passage){
            if(t*Math.sqrt(rr)>.43*from.length())continue;
          }else if(draw===near?(radial>235||range>25*radial):(radial<.08*range||radial>4.5*range))continue;
          miss2=r;found=true;
          towards.fromArray(pos,j);
        }
      }
      if(found)return hit(towards,true);
    }
    if(range>700&&Math.abs(sight.y)>.0001){
      const t=-from.y/sight.y;
      towards.copy(from).addScaledVector(sight,t);
      if(t>range*.015&&t<range*6&&towards.distanceTo(centre)<63000)return hit(towards);
    }
    return null;
  }
  const zero=new T.Vector3();
  return {prepare,update,renderArms,horizon:background,names,project,pick,iceSample:()=>ice?.sample(),get companions(){return neighbours.members},
    get webReady(){return web.ready},get webMissing(){return web.failed},get regions(){return web.markers},
    get landmarks(){return outerField?.mesh.visible?outerField.names:[]},
    get fieldReady(){return surveyLoaded&&(!!outerField||fieldMissing)},get fieldMissing(){return fieldMissing},
    get ready(){return ready},get unavailable(){return unavailable}};
}
