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
  const survey=new T.Scene(),size=new T.Vector2(),light={value:null},haze={value:0};
  survey.matrixAutoUpdate=false;
  const composite=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{light,haze,texel:{value:new T.Vector2()}},vertexShader:combineVS,fragmentShader:combineFS,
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
    reach:{value:0},discs:{value:0},members:{value:0},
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
      uniforms:{...common,opacity},defines:{[kind]:1},transparent:true,depthTest:false,depthWrite:false,
      blending:T.AdditiveBlending,vertexShader:webVS,fragmentShader:webFS
    }));
    mesh.scale.setScalar(mpcLy);
    mesh.visible=mesh.frustumCulled=false;
    mesh.renderOrder=order;
    survey.add(mesh);
    layers.push({mesh,opacity,count:data.count,kind,ranges:data.ranges,primed:false});
    return compile(mesh);
  }
  async function prepare(){
    started=true;
    try{
      const {centres,stars,hubs,fog,specks,outer}=await loadSurvey();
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
      await layer(outer,'DEEP',-16.88);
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
    // Start the distant part of the survey once the far plane includes
    // it. The local catalogue still owns Virgo and its foreground.
    const opening=smoothstep(pose.mapLevel,8.90,9.055)*smoothstep(span,3.58,5.45);
    const signal=ready?Math.max(pose.surveyWeight,opening,smoothstep(span,4.68,15)):0;
    // Seeing far behind Virgo and resolving individual cluster galaxies
    // are independent. A narrow depth slice can still show small discs.
    common.reach.value=1-smoothstep(span,13,93);
    common.discs.value=1-smoothstep(span,134,495);
    common.members.value=Math.max(pose.surveyWeight,smoothstep(span,20,96));
    // Until the filaments resolve, retain sharp cores with a single
    // sample per screen pixel. Introduce the soft footprint gradually.
    haze.value=smoothstep(span,20,57);
    const diffuse=ready?smoothstep(span,6,52):0;
    // The outer network is one continuous extension of the survey.
    // Its inner ends are attached to the outermost reconstructed peaks.
    // Dim the structure only once as the microwave sky fills the frame.
    const web=1-smoothstep(Math.log(span),Math.log(6400),Math.log(23300));
    const surveyDetail=1-smoothstep(span,580,2540);
    // Retire subpixel samples of the nearby reconstruction before
    // drawing the microwave sky over the full viewport.
    const localDetail=(1-smoothstep(span,1650,4600))*Math.min(1,(530/span)**1.12);
    // Bound the same frustum and depth interval as webVS. The camera
    // target can be off-centre when orbiting or zooming on a marker.
    const {x:w,y:h}=screen.value;
    const ray=Math.hypot(w*(.66+Math.abs(pose.x-.5)),h*(.66+Math.abs(pose.y-.5)))/pose.f;
    const slab=.68*span;
    const distance=pose.target.length()/unit;
    const limit=distance+Math.hypot(slab,ray*(common.depth.value+slab));
    const extension=ready?Math.max(smoothstep(span,115,200),smoothstep(distance,140,230))*web:0;
    composite.visible=false;
    for(const l of layers){
      const alpha=l.kind==='DEEP'?extension:
        l.kind==='SURVEY'?signal*surveyDetail*Math.min(1,545/span):
        (ready&&l.kind==='SPECK'?Math.max(pose.surveyWeight,diffuse):diffuse)*localDetail;
      let count=l.count;
      if(l.ranges){
        count=0;
        for(const block of l.ranges){
          if(block.min>limit)break;
          count=block.end;
        }
      }
      // Prime each pipeline with one invisible instance before use.
      const visible=count>0&&alpha>.001;
      l.mesh.visible=(!l.primed||visible)&&!failed;
      if(l.mesh.visible)composite.visible=true;
      l.mesh.geometry.instanceCount=visible?count:1;
      l.opacity.value=visible?alpha:0;
    }
    if((span<1||span>26000)&&target&&!composite.visible)release();
  }
  return {update,render,release,markers,get ready(){return ready||failed},get failed(){return failed}};
}
