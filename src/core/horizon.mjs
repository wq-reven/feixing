import * as T from 'three';
import {galacticFrame} from '../astronomy/frames.mjs';
import {horizonLy} from './cosmic-zoom.mjs';
import {horizonVS,horizonFS} from '../shaders/horizon.mjs';

// A common diverging temperature scale for the 3D projection and atlas.
// Each stop is 50 μK apart, from −200 μK to +200 μK.
const ramp=[0x101e6d,0x1849aa,0x268dce,0x79cede,0xf4eacc,0xfabe62,0xe86e39,0xba3023,0x6e091c];
const colors=new Uint8Array(256*4);
for(let i=0;i<256;i++){
  const s=T.MathUtils.clamp((i-128)/25+4,0,8),k=Math.min(7,Math.floor(s));
  for(let j=0;j<3;j++){
    const channel=c=>(c>>(16-8*j))&255;
    colors[4*i+j]=Math.round(T.MathUtils.lerp(channel(ramp[k]),channel(ramp[k+1]),s-k));
  }
  colors[4*i+3]=255;
}

export function horizon(group,unitLy,screen,dpr,redraw,compile,upload){
  const inverse=galacticFrame.clone().invert(),q=new T.Quaternion(),matrix=new T.Matrix4();
  const palette=new T.DataTexture(colors,256,1);
  palette.magFilter=palette.minFilter=T.LinearFilter;
  palette.needsUpdate=true;
  const u={sky:{value:null},palette:{value:palette},hasMap:{value:0},opacity:{value:0},
    eye:{value:new T.Vector3()},viewGal:{value:new T.Matrix3()},footprint:{value:1},
    extent:{value:new T.Vector2()},shift:{value:new T.Vector2()}};
  const shell=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:u,vertexShader:horizonVS,fragmentShader:horizonFS,transparent:true,depthTest:false,depthWrite:false
  }));
  shell.frustumCulled=shell.visible=false;
  shell.renderOrder=-16.91;
  group.add(shell);
  let started=false,ready=false,failed=false;
  async function prepare(){
    started=true;
    try{
      const sky=await new T.TextureLoader().loadAsync(new URL('../../assets/data/wmap-9yr.webp',import.meta.url).href);
      sky.flipY=false;
      sky.wrapS=T.RepeatWrapping;
      sky.needsUpdate=true;
      await upload(sky,()=>true);
      u.sky.value=sky;
      u.hasMap.value=1;
    }catch(e){
      failed=true;
      console.warn('微波背景数据加载失败',e);
    }
    await compile(shell);
    ready=true;redraw();
  }
  function update(pose){
    if(!started&&pose.mapLevel>=9.9)prepare();
    const {camera,fieldMpc:span,f,x,y}=pose;
    const a=T.MathUtils.smoothstep(Math.log(span),Math.log(3500),Math.log(33700));
    shell.visible=ready&&a>0;
    if(!shell.visible)return;
    u.opacity.value=a*(.17+.83*a);
    const {x:w,y:h}=screen.value;
    u.extent.value.set(w/(2*f),h/(2*f));
    u.shift.value.set((.5-x)*w/f,(y-.5)*h/f);
    u.footprint.value=1/(f*dpr.value);
    u.eye.value.copy(camera.position).sub(group.position).applyQuaternion(inverse).divideScalar(unitLy*horizonLy);
    q.copy(inverse).multiply(camera.quaternion);
    u.viewGal.value.setFromMatrix4(matrix.makeRotationFromQuaternion(q));
  }
  return {update,get ready(){return ready},get failed(){return failed},get image(){return u.sky.value?.image},
    colors,gradient:'linear-gradient(90deg,'+ramp.map(c=>'#'+c.toString(16)).join(',')+')'};
}
