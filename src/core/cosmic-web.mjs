import * as T from 'three';
import {attractor,clusterNames,mpcLy} from '../astronomy/cosmic-web.mjs';
import {virgoCentre} from '../astronomy/galaxy-field.mjs';
import {webVS,webFS,combineVS,combineFS} from '../shaders/cosmic-web.mjs';

const {smoothstep}=T.MathUtils;
async function loadSurvey(){
  const response=await fetch(new URL('../../assets/data/cosmic-web.bin',import.meta.url));
  if(!response.ok)throw Error('Cosmic survey unavailable');
  const bytes=await response.arrayBuffer();
  if(typeof Worker==='function'){
    let worker;
    try{
      worker=new Worker(new URL('./cosmic-web.worker.mjs',import.meta.url),{type:'module'});
      return await new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
        worker.onerror=e=>{e.preventDefault();reject(e)};
        worker.postMessage(bytes);
      });
    }catch{ /* Worker unavailable: decode the same asset once on this thread. */ }
    finally{worker?.terminate()}
  }
  return (await import('./cosmic-web-data.mjs')).expandSurvey(bytes);
}

function reference(id,name,pos){
  return {id,name,pos,distance:pos.length()};
}
export function cosmicWeb(group,unitLy,screen,redraw,compile){
  const layers=[],markers=[];
  // The footprints already have an analytic falloff. A single-sample
  // accumulation pass avoids MSAA on hundreds of thousands of overlaps.
  const survey=new T.Scene(),size=new T.Vector2(),light={value:null};
  survey.matrixAutoUpdate=false;
  const composite=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{light,texel:{value:new T.Vector2()}},vertexShader:combineVS,fragmentShader:combineFS,
    transparent:true,depthTest:false,depthWrite:false,blending:T.AdditiveBlending
  }));
  composite.frustumCulled=composite.visible=false;
  composite.renderOrder=-16.83;
  group.add(composite);
  let target=null;
  function render(renderer,camera){
    if(!composite.visible)return;
    renderer.getDrawingBufferSize(size);
    if(!target)target=new T.WebGLRenderTarget(size.x,size.y,{depthBuffer:false,samples:0});
    else target.setSize(size.x,size.y);
    survey.matrix.copy(group.matrix);
    survey.matrixWorldNeedsUpdate=true;
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    try{renderer.render(survey,camera)}
    finally{renderer.setRenderTarget(previous)}
    for(const l of layers)if(l.mesh.visible)l.primed=true;
    light.value=target.texture;
    composite.material.uniforms.texel.value.set(1/size.x,1/size.y);
  }
  function release(){
    target?.dispose();target=null;light.value=null;
  }
  const unit=unitLy*mpcLy;
  const common={unit:{value:unit},focal:{value:1},span:{value:1},depth:{value:1},
    screen,basin:{value:attractor.clone().divideScalar(mpcLy)}};
  let started=false,ready=false,failed=false;
  function layer(data,kind,order){
    const geometry=new T.InstancedBufferGeometry();
    geometry.setIndex([0,1,2,0,2,3]);
    geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
    geometry.setAttribute('centre',new T.InstancedBufferAttribute(data.xyz,3));
    geometry.setAttribute('light',new T.InstancedBufferAttribute(data.light,4,true));
    if(data.axes)geometry.setAttribute('axis',new T.InstancedBufferAttribute(data.axes,3));
    const opacity={value:0};
    const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
      uniforms:{...common,opacity,radiusMpc:{value:data.radius||0}},defines:{[kind]:1},transparent:true,depthTest:false,depthWrite:false,
      blending:T.AdditiveBlending,vertexShader:webVS,fragmentShader:webFS
    }));
    mesh.scale.setScalar(mpcLy);
    mesh.visible=mesh.frustumCulled=false;
    mesh.renderOrder=order;
    survey.add(mesh);
    layers.push({mesh,opacity,count:data.count,kind,radius:data.radius,primed:false});
    return compile(mesh);
  }
  async function prepare(){
    started=true;
    try{
      const {centres,stars,hubs,fog,specks,volumes}=await loadSurvey();
      if(centres.length!==clusterNames.length*3)throw Error('Unexpected survey landmarks');
      markers.push(reference('laniakea','拉尼亚凯亚',attractor),
        reference('greatAttractor','巨引源区域',attractor),reference('virgoCluster','室女座星系团',virgoCentre),
        reference('localGroup','本星系群',new T.Vector3()));
      for(const [i,[id,name]] of clusterNames.entries()){
        const pos=new T.Vector3().fromArray(centres,3*i).multiplyScalar(mpcLy);
        markers.push(reference('cluster'+id,name,pos));
      }
      for(const [data,kind,order] of [[stars,'SURVEY',-16.83],[hubs,'HUB',-16.86],[fog,'FILAMENT',-16.87],[specks,'SPECK',-16.84]]){
        await layer(data,kind,order);
        redraw();
      }
      for(const volume of volumes)await layer(volume,'DEEP',-16.88);
      ready=true;redraw();
    }catch(e){
      failed=true;redraw();
      console.warn('宇宙网数据加载失败',e);
    }
  }
  function update(pose){
    if(!started&&pose.mapLevel>7.48)prepare();
    if(!layers.length)return;
    const span=pose.fieldMpc;
    common.span.value=span;
    common.depth.value=pose.dist/unit;
    common.focal.value=pose.f;
    // One invisible instance registers the static attributes and primes
    // each pipeline on the earlier approach, before the next scale begins.
    const signal=ready?Math.max(pose.surveyWeight,smoothstep(span,4.68,15)):0;
    const diffuse=ready?smoothstep(span,6,52):0;
    composite.visible=false;
    for(const l of layers){
      const r=l.radius;
      const alpha=r?diffuse*smoothstep(span/r,.255,.59)*(1-smoothstep(span/r,1.08,2.24)):
        (l.kind==='SURVEY'?signal:diffuse)*(1-smoothstep(span,560,1550))*Math.min(1,(545/span)**1.64);
      l.mesh.visible=(!l.primed||alpha>.001)&&!failed;
      if(l.mesh.visible)composite.visible=true;
      l.mesh.geometry.instanceCount=alpha>.001?l.count:1;
      l.opacity.value=alpha;
    }
    if((span<1||span>26000)&&target&&!composite.visible)release();
  }
  return {update,render,release,markers,get ready(){return ready||failed},get failed(){return failed}};
}
