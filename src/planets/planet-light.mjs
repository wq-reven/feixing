import * as T from 'three';
import {AU} from '../astronomy/orbits.mjs';

// Unresolved bodies retain a point-spread function, like the bright
// sources in the star field. Their positions, radii and picking geometry
// stay in km/AU. Relative flux follows projected area, phase and sunlight.
export function planetLight(group,planets,moon,dpr){
  const sources=[...planets.slice(1),moon];
  const xyz=new T.BufferAttribute(new Float32Array(3*sources.length),3);
  const power=new T.BufferAttribute(new Float32Array(sources.length),1);
  const tint=new T.BufferAttribute(new Float32Array(3*sources.length),3);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',xyz);
  geometry.setAttribute('energy',power);
  geometry.setAttribute('tint',tint);
  sources.forEach((body,i)=>{
    const colour=new T.Color(body.tint||0xfff0dd).convertLinearToSRGB();
    tint.setXYZ(i,colour.r,colour.g,colour.b);
  });
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{dpr},
    vertexShader:`
      uniform float dpr;
      attribute float energy;
      attribute vec3 tint;
      varying vec3 colour;
      varying float strength;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=(12.+16.*energy)*dpr;
        colour=tint;strength=energy;
      }`,
    fragmentShader:`
      varying vec3 colour;
      varying float strength;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float r=length(p);
        float peak=1.72*exp(-169.*r*r);
        float halo=.47*exp(-7.6*r)*(1.-smoothstep(.30,.50,r));
        float glare=.19*exp(-18.*abs(p.x)-93.*abs(p.y))*smoothstep(.75,1.65,strength);
        vec3 light=mix(colour,vec3(1.),.42)*peak+colour*(halo+glare);
        gl_FragColor=vec4(light,strength);
      }`
  });
  const points=new T.Points(geometry,material);
  points.frustumCulled=points.visible=false;
  points.renderOrder=5;
  group.add(points);
  const eye=new T.Vector3(),toEye=new T.Vector3();
  return function update(pose,camera){
    points.visible=!!pose.departure&&pose.span<150;
    if(!points.visible)return;
    eye.subVectors(camera.position,group.position);
    for(let i=0;i<sources.length;i++){
      const b=sources[i];
      xyz.setXYZ(i,b.pos.x,b.pos.y,b.pos.z);
      power.setX(i,0);
      if(!b.onScreen||b.depth<=0||b.px>3.5)continue;
      if(planets.some(p=>p!==b&&p.depth>0&&p.depth<b.depth&&
        Math.hypot(p.screen.x-b.screen.x,p.screen.y-b.screen.y)<p.px+1))continue;
      toEye.subVectors(eye,b.pos);
      const range=toEye.length(),sunDistance=b.pos.length();
      const cosine=T.MathUtils.clamp(-toEye.dot(b.pos)/(range*sunDistance),-1,1);
      const angle=Math.acos(cosine);
      const phase=(Math.sin(angle)+(Math.PI-angle)*cosine)/Math.PI;
      const signal=b.rad/range*AU/sunDistance*Math.sqrt(Math.max(.002,phase));
      // Compress the wide brightness range without replacing a resolved limb.
      const energy=T.MathUtils.clamp(.42+.16*Math.log(Math.max(1e-6,signal/4e-7)),.09,1);
      const fade=(1-T.MathUtils.smoothstep(b.px,.32,3.5))*(1-T.MathUtils.smoothstep(pose.span,70,150));
      const emphasis=pose.landmark===b?pose.landmarkLight:0;
      power.setX(i,(energy+.78*emphasis)*fade);
    }
    xyz.needsUpdate=power.needsUpdate=true;
  };
}
