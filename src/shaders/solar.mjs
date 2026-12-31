import * as T from 'three';

import {regions} from '../astronomy/solar-regions.mjs';

// The disk and the corona share the same rotating frame. RGB packs the
// co-registered AIA 171, 304 and 193 Å bands. Colours are illustrative.
export const solarSurface=`
uniform sampler2D granules,convection,umbra;
uniform float photosphere,screenRadius,solarPixels,solarCloseup,flightLight;

// The underlying spot atlas fixes the positions and profiles. Resolve radial
// fibres only in the penumbra, using a smoothed normal to the spot boundary.
float spotDepth(vec2 uv,vec2 cells,float grain,float fine){
  float spot=texture2D(umbra,uv,-.37).r;
  if(fine>0.&&spot>.025&&spot<.94){
    vec2 d=vec2(.0011,.0022);
    vec2 grad=vec2(textureLod(umbra,uv+vec2(d.x,0.),2.).r-textureLod(umbra,uv-vec2(d.x,0.),2.).r,
                   textureLod(umbra,uv+vec2(0.,d.y),2.).r-textureLod(umbra,uv-vec2(0.,d.y),2.).r);
    vec2 along=grad*inversesqrt(dot(grad,grad)+.00002)*.004;
    float striae=0.;
    for(int j=-2;j<=2;j++)
      striae+=textureLod(convection,cells*2.7+along*float(j),.1).r-.495;
    spot+=fine*smoothstep(.03,.19,spot)*(1.-smoothstep(.58,.94,spot))*(.22*striae+.085*grain);
  }
  return clamp(spot,0.,1.);
}
void main(){
  vec3 N=normalize(n),sight=normalize(eye-p);
  float mu=clamp(dot(N,sight),0.,1.);
  float limb=1.-mu;
  vec2 uv=vec2(st.x-spin,st.y);
  vec3 white=mix(vec3(1.,.779,.435),vec3(1.,.989,.915),sqrt(mu));
  // At a few dozen pixels only the low frequency radiance is resolvable.
  float closeup=max(solarCloseup,smoothstep(63.,200.,screenRadius));
  float resolved=smoothstep(38.,106.,solarPixels);
  vec3 farDisk=mix(white,vec3(1.,.997,.972),flightLight);
  if(resolved<1.){
    float network=dot(texture2D(albedo,uv,-.3).rgb,vec3(.57,.25,.18))-.41;
    farDisk+=vec3(.11,.38,.54)*network*(1.-flightLight);
    if(resolved==0.){
      gl_FragColor=vec4(farDisk,1.);
      return;
    }
  }
  float fine=smoothstep(610.,1840.,solarPixels);
  float t=clockSec*.24;
  float pole=smoothstep(.288,.43,abs(uv.y-.5));
  float phase=spin*6.2831853;
  vec2 cap=mat2(cos(phase),sin(phase),-sin(phase),cos(phase))*N.xz;
  // A slowly changing displacement, anchored to the local network. The
  // longitude multipliers are integral so advection is continuous at 0/1.
  vec2 st2=uv*vec2(2.,1.);
  vec2 eddy=textureLod(albedo,uv,3.6).rg;
  vec2 curl=vec2(sin(t+st2.y*34.+eddy.x*12.),cos(t*.71-st2.x*25.13274+eddy.y*11.));
  vec2 drift=.00044*curl*(1.-pole);
  float network=texture2D(granules,vec2(uv.x*3.,uv.y*.80+.10)+drift*3.,-.35).r-.535;
  vec2 cells=st2*7.5+curl*.0035+vec2(network,-network)*.012;
  float cell=texture2D(convection,cells,-.41).r;
  float small=texture2D(convection,st2*16.-curl.yx*.005+cell*.007,-.33).r;
  float polar=texture2D(convection,cap*2.38+.003*vec2(sin(t),cos(t)),-.4).r;
  float grain=mix(.73*cell+.27*small,polar,pole)-.495;
  vec2 P=uv+drift*vec2(.65,1.13);
  vec3 aia=texture2D(albedo,P,-.58).rgb;

  if(photosphere>.5){
    float spot=spotDepth(uv+vec2(.5,1.)*grain*.00053,cells,grain,fine);
    float shade=smoothstep(.02,.88,spot);
    float core=smoothstep(.48,.87,spot);
    float facula=smoothstep(.43,.78,aia.g)*(1.-pole);
    // Limb darkening and bright faculae. Narrow, cool intergranular lanes
    // separate the warm cell interiors, including in spots seen edge-on.
    float lanes=1.-smoothstep(-.22,-.01,grain);
    float rise=.119*(small-.495)*fine;
    float convectionLight=(.54*grain-.122*lanes+.047)*(.64+.36*fine)+rise+.105*network*(1.-pole);
    vec3 rgb=vec3(1.,.876,.617)*(vec3(.36,.236,.115)+vec3(.64,.764,.885)*sqrt(mu));
    rgb+=vec3(.074,.138,.18)*facula*(.47+limb);
    rgb+=vec3(.75,.859,.91)*convectionLight*(.56+.44*mu)*(1.-.94*shade);
    rgb*=1.-vec3(.73,.79,.84)*(.74*spot+.26*shade);
    rgb=mix(rgb,vec3(.096,.046,.031)+grain*.076,core*.94);
    gl_FragColor=vec4(mix(farDisk,rgb,resolved),1.);
    return;
  }

  // Intersect a slightly higher shell along the view ray. This keeps the
  // 304 Å network below loop tops in the 171/193 Å channels at the limb.
  vec3 upper=N+sight*(sqrt(mu*mu+.0404)-mu);
  float dx=atan(N.z*upper.x-N.x*upper.z,dot(N.xz,upper.xz))*.159154943;
  float dy=asin(clamp(upper.y/1.02,-1.,1.))*.318309886+.5-st.y;
  vec2 Q=P+vec2(dx,dy)*(1.-pole);
  vec3 loop=texture2D(albedo,Q,-.72).rgb;
  // Maintain a contrast neighbourhood at least a few native texels wide
  // even when a single detector sample spans several display pixels.
  float bias=max(0.,log2(solarPixels/570.));
  vec3 sm=texture2D(albedo,Q,1.54+bias).rgb;
  vec3 wide=texture2D(albedo,Q,3.86+bias).rgb;
  aia.rb=loop.rb;
  vec3 bands=aia+(aia-sm)*vec3(1.12,.245,1.04)+(sm-wide)*.31;
  float hot=smoothstep(.52,.91,aia.r*.56+aia.b*.44)*(1.-pole);
  float heat=dot(bands,vec3(.59,.235,.175));
  float filaments=1.-smoothstep(.105,.35,bands.g);
  // A second, stretched cell field traces the local bends. Subpixel
  // strands are filtered out before they can shimmer during a drag.
  float fibres=0.;
  if(fine>0.){
    vec2 bend=st2+vec2(eddy.y,-eddy.x)*.025+drift+network*.00093;
    bend+=.0032*vec2(sin(119.38052*st2.x+st2.y*146.+eddy.y*6.),cos(st2.y*78.+eddy.x*5.));
    float threads=texture2D(convection,bend*vec2(3.,21.)+curl*.003,-.32).r;
    float crossField=texture2D(convection,bend.yx*vec2(4.,17.)-curl*.004,-.27).r;
    fibres=mix(threads,crossField,smoothstep(.23,.55,eddy.x))-.495;
  }
  heat+=(.13*network+.074*grain+.245*fine*fibres)-.086*filaments;
  heat+=.026*hot*sin(4.*t+wide.r*39.+aia.g*.9);
  heat-=.129*max(0.,wide.r-.5);
  float polarNet=texture2D(granules,cap*.45+.5+.001*vec2(cos(t),sin(t)),-.36).r;
  heat=mix(heat,.127+polarNet*.435+grain*.144,pole);
  heat+=.01-.055*limb+.117*limb*limb*limb+.085*hot*limb;
  // Roll off intense white knots at high magnification. A saturated
  // region can otherwise cover hundreds of pixels in a single colour.
  float excess=max(0.,heat-.61);
  heat-=fine*excess*excess/(.65+excess);
  // Keep shadowed channels red, reserving white for compact hot cores.
  vec3 rgb=mix(vec3(.094,.011,.019),vec3(.79,.227,.036),smoothstep(-.028,.425,heat));
  rgb=mix(rgb,vec3(1.,.677,.162),smoothstep(.234,.687,heat));
  rgb=mix(rgb,vec3(1.,.989,.878),smoothstep(.584,1.012,heat));
  rgb+=vec3(.05,.046,.016)*hot+vec3(.318,.165,.042)*pow(limb,10.);
  rgb*=1.+.145*grain+.078*network*(1.-pole);
  vec3 distant=vec3(1.,.892,.669)+vec3(.258,.575,.809)*(heat-.424);
  rgb=mix(rgb,distant,.91*(1.-closeup));
  gl_FragColor=vec4(mix(farDisk,rgb,resolved),1.);
}`;

export const corona=`
varying vec2 xy;
varying vec3 limbBasis;
uniform vec3 eye;
uniform float clockSec,spin,solarPixels;
uniform sampler2D albedo,flames,granules;
void main(){
  float r=length(xy);
  if(r<.996||r>1.60)discard;
  // Tangent to the physical sphere even with the Sun off-centre. The
  // plumes are carried by solar rotation, independent of camera roll.
  float invD=min(1.,1./length(eye));
  vec3 N=normalize(limbBasis)*sqrt(1.-invD*invD)+eye*invD*invD;
  float d=max(0.,r-1.);
  float lat=asin(clamp(N.y,-1.,1.));
  float lon=atan(N.z,-N.x)-spin*6.2831853;
  float t=clockSec*.157;
  float equator=1.-smoothstep(.88,1.39,abs(lat));
  float lean=.026*sin(lon*6.+lat*13.+.38*t)+.011*sin(lon*15.-lat*9.);
  vec2 P=vec2(lon*.159154943,lat*.318309886+.5)+vec2(lean,-.064*N.y)*d;
  vec3 base=textureLod(albedo,P,3.4+d*3.2).rgb;
  vec3 local=textureLod(albedo,P,1.15+d*4.).rgb;
  float b=dot(base,vec3(.48,.19,.33));
  float high=smoothstep(.39,.76,b)*equator;
  float strand=dot(local,vec3(.35,.52,.13));
  float strength=mix(.21,.08+1.28*smoothstep(.22,.74,strand),equator);
  // Short chromospheric spicules and longer filaments expand at different
  // rates. Polar rays use a projection of the rotating tangent point.
  float a=lon*.159154943+.376*N.y+.043*sin(lon*2.-lat*5.);
  float bend=d*(lean*1.87+.014*sin(lon*4.+t-d*7.));
  float stretch=d/(.23+.16*strength+.18*high);
  float mip=max(.0,log2(382./max(solarPixels,1.)));
  float tufts=textureLod(flames,vec2(a+bend*.45+.0005*sin(t+lat*9.+lon*8.),.988-stretch),mip).r;
  float threads=textureLod(flames,vec2(2.*a-bend+.17,.959-d*.77),mip+.42).r;
  float ray=textureLod(granules,vec2(a+bend*.59,.63-d*.25+.011*sin(t+lat*4.)),mip+.82).r;
  float cap=textureLod(granules,vec2(cos(lon)*cos(lat)*.52,.53-.45*d),mip+.32).r;
  ray=mix(cap,ray,equator);
  float spikes=(tufts*.67+threads*.38)*equator+(.12+cap)*exp(-46.*d)*(1.-equator);
  float core=(.35+.37*strength)*exp(-d*134.);
  float lower=(.29+.69*strength)*spikes;
  float haze=(.071+.156*strength+.23*high)*exp(-d*(22.-10.*high));
  float wind=(.092+.46*high)*(.24+threads)*exp(-d*4.6);
  float fan=(.059+.21*high+.14*strength)*exp(-d*5.6);
  float stream=smoothstep(.135,.89,ray)*(.58+.87*ray+1.27*threads);
  vec3 emission=vec3(1.,.399,.079)*(lower+core)+vec3(1.,.29,.062)*haze;
  emission+=vec3(1.,.65,.204)*(wind+lower*lower*.27);
  emission+=mix(vec3(1.,.284,.05),vec3(1.,.67,.341),high)*fan*stream;
  emission*=(1.-smoothstep(.34,.60,d))*smoothstep(12.,42.,solarPixels);
  gl_FragColor=vec4(emission,1.);
}`;

export const glare=`
varying vec2 xy;
uniform float extent,photosphere,screenRadius,solarCloseup;
uniform sampler2D glint;
void main(){
  float r=length(xy);
  if(r<.996||r>extent)discard;
  float d=r-1.;
  vec3 g=texture2D(glint,vec2(.5)+.5*xy/extent).rgb;
  g*=g;
  float farView=1.-max(solarCloseup,smoothstep(60.,205.,screenRadius));
  float exposure=(.158+.56*farView)*(1.-photosphere*.71);
  vec3 glow=vec3(1.,.564,.203)*(g.r+.5*g.b)+vec3(1.,.81,.5)*g.g;
  glow*=exposure*(.42+.38*smoothstep(1.,1.8,r));
  glow+=vec3(1.,.471,.145)*(.067+.213*farView)*exp(-2.66*d)*(1.-.66*photosphere);
  glow+=vec3(1.,.77,.38)*(.044+.21*farView)*exp(-14.*d)*(1.-.75*photosphere);
  gl_FragColor=vec4(glow*(1.-smoothstep(4.7,extent,r)),1.);
}`;

// Coronal loops rooted in the rotating AIA active regions. Build the
// centre lines once. A single draw animates both the diffuse plasma and
// the brighter threads inside it, with the sphere occluding the far side.
export function prominences(uniforms) {
  let seed=822143;
  const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const base=[],lift=[],tangent=[],props=[],indices=[];
  for(const [u,v,H,axis] of regions){
    const lon=u*Math.PI*2,colat=(1-v)*Math.PI;
    const normal=new T.Vector3(-Math.cos(lon)*Math.sin(colat),Math.cos(colat),Math.sin(lon)*Math.sin(colat));
    const east=new T.Vector3(Math.sin(lon),0,Math.cos(lon)).applyAxisAngle(normal,axis);
    const north=new T.Vector3().crossVectors(normal,east);
    const phase=rand()*Math.PI*2,span=.62+.33*rand(),lean=(rand()-.5)*.81;
    const number=H>.158?20:H>.1?12:7;
    const burst=rand();
    for(let strand=0;strand<number;strand++){
      const k=strand<3?[1.,.69,.46][strand]+.08*(rand()-.5):.29+.76*rand();
      const shift=rand()*Math.PI*2,twist=.19+.48*rand(),pitch=rand()*.57-.285;
      const veil=strand<3,wide=strand<6;
      const steps=veil?36:H>.15?104:H>.1?64:40;
      const width=H*(veil?.32:wide?.064:.010+.021*rand());
      const flux=veil?-.134:wide?.232:.276+.24*rand();
      const start=base.length/3,arc=[];
      for(let j=0;j<=steps;j++){
        const t=j/steps,a=t*Math.PI,x=Math.cos(a),y=Math.sin(a);
        const braid=Math.sin(a*3.4+shift)*.059+Math.cos(a*8.+shift)*.016;
        const dx=H*(x*span*(.45+.54*k+.14*Math.cos(shift))+y*y*(.81*lean+pitch*.73+.08*Math.sin(4.*a+phase))+y*braid);
        const dz=H*(pitch*(.65+.35*x)+y*(twist*Math.sin(1.8*a+phase)*.55+braid));
        const z=H*k*y*(.97+.193*x+.048*Math.sin(a*2.5+phase)+.72*braid);
        const foot=normal.clone().addScaledVector(east,dx).addScaledVector(north,dz).normalize();
        const along=foot.clone().multiplyScalar(z);
        const P=foot.multiplyScalar(.996).add(along);
        arc.push({P,along,t});
      }
      for(let j=0;j<=steps;j++){
        const {P,along,t}=arc[j];
        if(veil){
          // Soft optically thin emission around the core. Wide ribbons can
          // overlap at a tight projected bend and produce triangular spikes.
          // Splat this component instead, within the same draw call.
          if(j%2||j===0||j===steps)continue;
          const a=base.length/3;
          for(const y of [-1,1])for(const x of [-1,1]){
            base.push(P.x,P.y,P.z);lift.push(along.x,along.y,along.z);
            tangent.push(0,y,0);
            props.push(burst,t,x*width,flux*28/steps);
          }
          indices.push(a,a+1,a+2,a+2,a+1,a+3);
          continue;
        }
        const direction=arc[Math.min(j+1,steps)].P.clone().sub(arc[Math.max(j-1,0)].P).normalize();
        for(const side of [-1,1]){
          base.push(P.x,P.y,P.z);lift.push(along.x,along.y,along.z);
          tangent.push(direction.x,direction.y,direction.z);
          props.push(burst,t,side*width,flux);
        }
        if(j<steps){
          const a=start+j*2;indices.push(a,a+2,a+1,a+1,a+2,a+3);
        }
      }
    }
  }
  const geo=new T.BufferGeometry();
  for(const [name,arr,n] of [['position',base,3],['lift',lift,3],['axis',tangent,3],['props',props,4]])
    geo.setAttribute(name,new T.Float32BufferAttribute(arr,n));
  geo.setIndex(indices);
  const mat=new T.ShaderMaterial({uniforms,transparent:true,side:T.DoubleSide,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      attribute vec3 lift,axis;
      attribute vec4 props;
      uniform float spin,clockSec,solarPixels;
      varying vec4 strand;
      varying vec2 light;
      void main(){
        float a=spin*6.2831853;
        mat3 turn=mat3(cos(a),0.,-sin(a),0.,1.,0.,sin(a),0.,cos(a));
        float k=props.y,w=abs(props.z);
        // A short rise and slower decay, staggered across active regions.
        // Brightening starts at the footpoints and travels up the field.
        float height=sin(k*3.141593);
        float age=fract(clockSec*(.021+.009*props.x)+props.x-.026*height);
        float flare=smoothstep(.0,.016,age)*(1.-smoothstep(.016,.112,age));
        float t=clockSec*.31+props.x*21.+w*65.;
        float drift=.11*sin(t)+.19*flare+.028*sin(14.*k-t*1.7)+.012*cos(33.*k+t);
        vec3 P=turn*(position+lift*drift);
        vec4 V=modelViewMatrix*vec4(P,1.);
        float width=max(w,1.16/max(1.,solarPixels))*(1.01+.15*sin(13.*k+t)+.11*cos(29.*k-t));
        float side=sign(props.z);
        vec2 offset=vec2(side,axis.y);
        if(props.w>0.){
          vec3 dir=normalize(normalMatrix*(turn*axis));
          // Foreshorten smoothly if a thread runs along the viewing ray.
          if(projectionMatrix[3][3]<.5)dir.xy-=V.xy*dir.z/min(-.001,V.z);
          offset=vec2(dir.y,-dir.x)*side*inversesqrt(max(1.,dot(dir.xy,dir.xy)));
        }
        V.xy+=offset*width*length(modelMatrix[0].xyz);
        gl_Position=projectionMatrix*V;
        float facing=abs(dot(normalize(-V.xyz),normalize(normalMatrix*P)));
        float limb=1.-smoothstep(.08,.69,facing);
        float knot=(.84+.33*sin(22.*k-3.*t+sin(t)))*smoothstep(.0,.22,height);
        float pulse=.64+.36*smoothstep(-.8,.87,sin(1.33*t+.7));
        float brightness=abs(props.w)*sqrt(w/width)*pulse*knot*(.18+.93*limb);
        float burst=flare*(.35+.99*(1.-height));
        light=vec2(brightness*smoothstep(44.,112.,solarPixels),burst);
        strand=props.w<0.?vec4(k,side,axis.y,-w):vec4(k,side,t,w);
      }`,
    fragmentShader:`
      varying vec4 strand;
      varying vec2 light;
      uniform sampler2D granules,flames;
      void main(){
        float k=strand.x,x=strand.y,t=strand.z,w=strand.w;
        if(w<0.){
          float q=max(0.,1.-dot(strand.yz,strand.yz));
          gl_FragColor=vec4(vec3(1.,.271,.042)*light.x*(1.+light.y)*q*q*q,1.);
          return;
        }
        // Sheared, moving knots break up the broad sheets. Fine strands
        // share the same UVs without any per-frame geometry or uploads.
        float cloud=texture2D(granules,vec2(.176*k-.017*t,.48+x*.27)).r;
        float haze=texture2D(granules,vec2(k*.042+t*.003,.28+x*.085)).r;
        float warp=.12*sin(k*26.-t*1.6)+.68*(cloud-.53)+.47*(haze-.51);
        float fibre=texture2D(flames,vec2(3.37*w+.002*t+.51*w*(x+.35*warp)+.002*k,.977-.044*abs(x)+.048*(haze-.5))).r;
        float taper=exp(-3.8*(x+warp)*(x+warp))*(1.-smoothstep(.73,1.,abs(x)));
        float flux=light.x*taper*(.17+1.27*fibre+.83*cloud*cloud)*(.20+1.42*smoothstep(.26,.81,haze));
        vec3 colour=mix(vec3(1.,.144,.021),vec3(1.,.614,.154),fibre*.76+cloud*.22);
        gl_FragColor=vec4(flux*(colour+vec3(1.1,.91,.64)*light.y),1.);
      }`});
  mat.forceSinglePass=true;
  const mesh=new T.Mesh(geo,mat);mesh.frustumCulled=false;mesh.renderOrder=4;
  return mesh;
}
