import {galaxyLight} from './galaxy-light.mjs';

// Integrate in the inclined local frame of each galaxy. Units are optical
// radii. Survey products weight the populations, never a view-facing plane.
export const groupVS=`
varying vec3 surface;
void main(){
  surface=position;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

const field=`
uniform sampler2D survey;
uniform float observed;
uniform int kind;
vec3 tracer(vec2 p,float lod){
  if(observed<.5)return vec3(.19,.14,.11);
  vec2 quadrant=vec2(float(kind%2),float(kind/2));
  vec2 uv=clamp(.5+p/2.4,vec2(.035),vec2(.965));
  return textureLod(survey,.5*(uv+quadrant),clamp(lod,0.,5.)).rgb;
}
float sq(float a){return a*a;}
float gauss(vec3 a){return exp(-dot(a,a));}
`;

export const groupFS=field+galaxyLight+`
varying vec3 surface;
uniform vec3 viewer;
uniform float weight,pixels;
vec3 structure(vec3 p,float lod){
  vec2 q=p.xy+vec2(.31,.57)*p.z;
  vec3 broad=textureLod(clouds,.81*q+vec2(.35,.81),lod-1.).rgb-.5;
  vec3 fine=textureLod(clouds,3.7*q+.12*broad.gb,lod+1.26).rgb-.5;
  return .61*broad+.53*fine;
}
vec3 spiral(vec3 p,vec3 noise,vec3 gas,out float extinction){
  bool m31=kind==0;
  float r=length(p.xy),a=atan(p.y,p.x);
  float z=p.z+.024*sin(a+.54)*smoothstep(.46,1.,r);
  float curl=2.*a+(m31?10.3:6.6)*log(.10+r)+3.3*noise.g;
  float lane=.5+.5*cos(curl);
  float arm=.12+.27*lane*lane+.72*gas.g+.37*gas.r;
  float height=m31?.051:.069;
  float old=exp(-3.62*r-sq(z/height))*(m31?1.:.43);
  float young=(.19*arm+gas.b*.85+gas.g*.28)*exp(-1.06*r-sq(z/(height*.50)));
  young*=max(.15,.95+1.35*noise.r+1.05*noise.b);
  // Break the loose arms of M33 into associations and taper the dense
  // inner population into a cooler outer disc in Andromeda.
  young*=m31?1.:mix(1.,.68+.93*lane*lane,smoothstep(.07,.27,r));
  float edge=1.-smoothstep(.65,1.12,r);
  float dust=exp(-sq(z/(height*.30)))*(.12+.41*gas.r+.95*gas.g)*max(.1,.88+noise.g*2.8);
  extinction=(m31?26.:12.)*dust*edge;
  vec3 light=old*mix(vec3(1.11,.87,.63),vec3(.68,.78,1.),smoothstep(.37,.90,r))+
    young*(m31?vec3(.44,.67,1.12):vec3(.45,.74,1.25));
  light+=young*vec3(1.,.16,.31)*.86*smoothstep(.59,.98,gas.b+noise.b*1.28);
  return light*edge*(m31?7.8:10.8);
}
vec3 irregular(vec3 p,vec3 noise,vec3 gas,out float extinction){
  // A thicker SMC with a wing and a tilted LMC with an offset stellar bar.
  bool large=kind==1;
  vec3 s=p+vec3(.21*noise.gr,.18*noise.b);
  float halo=gauss(s/(large?vec3(.69,.54,.26):vec3(.68,.39,.55)));
  float bar=gauss((s-vec3(-.055,-.056,0.))/(large?vec3(.48,.123,.13):vec3(.46,.18,.33)));
  float wing=large?0.:gauss((s-vec3(.39,-.47,.04))/vec3(.30,.18,.37));
  float activity=exp(-sq(s.z/(large?.136:.24)))*(gas.g*.58+gas.b*1.36+gas.r*.18);
  activity*=max(.06,.88+1.7*noise.r+1.24*noise.g);
  float pink=activity*smoothstep(.56,.95,gas.b+noise.b*1.38);
  extinction=gas.g*exp(-sq(s.z/.086))*(large?4.5:2.6);
  vec3 light=vec3(.81,.82,1.)*(halo*.27+wing*.19)+vec3(1.1,.91,.73)*bar*.86;
  light+=vec3(.43,.69,1.13)*activity+vec3(1.14,.13,.29)*pink;
  return light*(large?2.05:1.12)*(1.-smoothstep(.64,1.13,length(p.xy)));
}
void main(){
  vec3 ray=normalize(surface-viewer);
  float depth=-dot(viewer,ray);
  vec3 centre=viewer+ray*depth;
  float bound=1.44-dot(centre,centre);
  if(bound<=0.)discard;
  float back=sqrt(bound),front=max(-back,-depth);
  bool disc=kind==0||kind==3;
  if(disc&&abs(ray.z)>.0001){
    float a=(-.19-centre.z)/ray.z,b=(.19-centre.z)/ray.z;
    front=max(front,min(a,b));back=min(back,max(a,b));
  }
  float face=abs(ray.z);
  float px=max(1.,pixels*dpr);
  float lod=log2(298./px)-.37;
  const int steps=21;
  float stride=max(0.,(back-front)/float(steps));
  vec3 light=vec3(0.);
  float transmission=1.,coreTransmission=1.;
  for(int i=0;i<steps;i++){
    float t=front+(float(i)+.5)*stride;
    vec3 p=centre+ray*t;
    vec3 noise=structure(p,lod);
    vec3 gas=tracer(p.xy+noise.bg*.044*abs(p.z),lod+.26);
    float extinction=0.;
    vec3 flux;
    if(disc)flux=spiral(p,noise,gas,extinction);
    else flux=irregular(p,noise,gas,extinction);
    float opacity=exp(-extinction*stride);
    coreTransmission*=exp(-extinction*stride*clamp(.5-t/max(.00001,stride),0.,1.));
    light+=stride*flux*transmission*sqrt(opacity);
    transmission*=opacity;
  }
  if(disc&&depth>0.){
    float offset=length(centre);
    float bulge=kind==0?1.24*exp(-offset*11.)+3.85*exp(-offset*97.)+.104*exp(-offset*3.9):.32*exp(-offset*37.);
    light+=vec3(1.,.755,.49)*bulge*(.18+.82*coreTransmission);
  }
  // The mid-plane has a much smaller scale height than the old stars.
  // Resolve it directly to avoid smearing its dark lanes over the ray step.
  if(face>.045&&-viewer.z/ray.z>0.){
    vec2 xy=centre.xy-ray.xy*centre.z/ray.z;
    float r=length(xy);
    if(r<1.14){
      vec3 narrow=tracer(xy,lod-.37);
      vec3 broad=tracer(xy,lod+2.2);
      vec3 n=structure(vec3(xy,0.),lod);
      float amount=(1.-smoothstep(.78,1.12,r))*smoothstep(.045,.21,face);
      float level=smoothstep(12.,75.,px);
      float footprint=px*sqrt(max(.16,face));
      vec4 f=filaments(xy,disc?1.11:.32,footprint,float(kind)+.75);
      vec3 high=narrow-broad;
      float dust=narrow.g-.50*narrow.b+1.24*high.g+.56*n.g;
      float hot=max(0.,narrow.b-.75*broad.b+.26*n.r+high.b*.53);
      float activity=.38*narrow.g+.68*narrow.b+.15*exp(-2.5*r);
      vec3 relief=vec3(0.);
      if(kind==0){
        // A tightly wound dust front in the infrared ring. Keep the
        // old stars and the central light visible on the near side.
        float a=atan(xy.y,xy.x+.00001);
        float winding=2.*a+17.6*log(.16+r)+1.82*n.r+.68*f.r+1.38*sin(a-.53);
        float lane=.5+.5*cos(winding);
        float arms=smoothstep(.11,.28,r)*(1.-smoothstep(.68,1.,r));
        float ring=arms*(.13+1.12*narrow.g+.39*narrow.r);
        float broken=smoothstep(-.22,.15,n.b+.55*f.g-.26*high.g);
        dust+=level*ring*((.60+.59*broken)*pow(lane,5.)-.22+.48*f.r);
        activity+=ring*(.14+.23*sq(1.-lane));
        float opticalLod=log2(457./max(1.,footprint))-.6;
        if(hasOptical>.5)relief=population(xy,0.,opticalLod)-.502;
        light+=vec3(.43,.55,.86)*activity*(.17+.11*level)*amount;
        light+=vec3(.76,.42,.18)*exp(-5.4*r)*amount*.22;
      }
      float cells=f.g+.42*f.b;
      float haze=level*(.68*f.r+.31*f.g-.42*f.b)*smoothstep(.05,.26,r);
      float attenuation=clamp(dust+haze,-.44,1.62);
      float gain=.44*n.r+.26*n.b+level*(.48*cells+.41*high.b);
      vec3 screenDust=vec3(.76,1.,1.23)*attenuation;
      vec3 contrast=2.12*relief+.37*dot(relief,luma);
      light*=exp(amount*clamp(gain+contrast*level-screenDust,vec3(-2.45),vec3(1.15)));
      float clumps=level*activity*(smoothstep(.11,.53,cells)+1.8*f.a);
      vec3 blue=vec3(.45,.69,1.12);
      vec3 ionised=vec3(1.22,.18,.34)*smoothstep(.19,.56,f.b-.42*f.r);
      light+=amount*(blue*hot*.49+clumps*(.62*blue+ionised))*
        (1.-.66*clamp(attenuation,0.,1.));
    }
  }
  float peak=max(light.r,max(light.g,light.b));
  vec3 c=1.-exp(-1.42*light);
  c=mix(c,vec3(1.,.965,.91),smoothstep(1.22,4.2,peak)*.68);
  gl_FragColor=vec4(c,weight);
}`;

// Resolve individual stellar associations only on close inspection.
// The same fixed 3D positions are projected on every orbit and reversal.
export const knotsVS=field+`
uniform float pixels,weight,dpr;
attribute vec2 power;
varying vec3 tint;
void main(){
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  vec3 gas=tracer(position.xy,0.);
  float r=length(position.xy);
  float scale=(1.-smoothstep(.68,1.04,r))*smoothstep(65.,330.,pixels);
  float blue=clamp(.44+gas.b*.87+power.y-.67,0.,1.);
  float source=(gas.b*.78+gas.g*.36+.17+.12*exp(-3.*r))*(.044+power.x*.71);
  source*=mix(.28,1.,smoothstep(.04,.32,r));
  tint=weight*scale*source*mix(vec3(1.,.74,.54),vec3(.64,.82,1.),blue);
  gl_PointSize=max(1.65,(1.58+power.x*1.64)*dpr);
}`;
export const knotsFS=`
varying vec3 tint;
void main(){
  vec2 q=gl_PointCoord-.5;
  gl_FragColor=vec4(tint*exp(-22.*dot(q,q)),1.);
}`;
