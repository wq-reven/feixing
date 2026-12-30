// Rays in a galactocentric frame measured in thousands of light years.
// The reconstructed face-on light distribution supplies *density* to a
// finite, absorbing volume. Only the old nearby sky is at infinity.
export const discVS=`
uniform mat3 galacticView;
uniform vec2 extent,shift;
varying vec3 ray;
varying vec2 starUV;
void main(){
  ray=galacticView*vec3(position.xy*extent+shift,-1.);
  starUV=.5+.5*position.xy;
  gl_Position=vec4(position.xy,.999,1.);
}`;

export const discFS=`
uniform sampler2D atlas,clouds,armLight;
uniform float opacity,footprint,extentLy,dpr;
uniform vec3 origin;
uniform int samples;
varying vec3 ray;
varying vec2 starUV;
const vec3 weights=vec3(.26,.6,.14);

vec3 barFrame(vec3 p){
  return vec3(.94*p.x+.342*p.z,p.y,.94*p.z-.342*p.x);
}
// Analytic line integral through a triaxial core. Keep the depth of the
// closest approach for extinction by foreground material.
float column(vec3 p,vec3 d,vec3 scale,out float depth){
  vec3 v=d/scale;
  vec3 a=p/scale;
  float inv=inversesqrt(dot(v,v));
  depth=max(0.,-dot(a,v)*inv*inv);
  vec3 b=a+depth*v;
  return exp(-dot(b,b))*inv/scale.y*smoothstep(0.,1.,depth);
}
vec3 dust(vec3 p){
  vec2 uv=p.xz+vec2(.33,.55)*p.y;
  vec3 w=textureLod(clouds,uv*.032,0.).rgb;
  vec2 warp=(w.bg-.5)*.85;
  vec3 detail=textureLod(clouds,(uv+warp)*.157,0.).rgb;
  return w*.68+detail*.32;
}
// Substructure winds in the same direction as the large-scale arms.
// Shear in Cartesian coordinates keeps both the centre and the 0/2pi
// meridian continuous. All wavelengths here are fixed in galactic space.
vec3 filaments(vec2 q,float pixel){
  float level=log2(max(.0001,pixel*17.));
  vec3 drift=textureLod(clouds,q*.087,level+.32).rgb-.5;
  q+=drift.gb*mix(.33,1.85,smoothstep(1.,14.,length(q)));
  float turn=1.08*log(1.+dot(q,q)*.039);
  float c=cos(turn),s=sin(turn);
  vec2 w=mat2(c,s,-s,c)*q;
  vec3 wide=textureLod(clouds,.039*w,level).rgb-.5;
  vec2 flow=w+.88*wide.gb;
  vec3 fine=textureLod(clouds,.18*flow,level+1.76).rgb-.5;
  vec3 grains=textureLod(clouds,.78*(q+.19*fine.rb),level+3.57).rgb-.5;
  vec3 knots=textureLod(clouds,2.84*q+.44*grains.rb,level+5.39).rgb-.5;
  return wide*.44+fine*.51+grains*.53+knots*.48+drift*.32;
}
// A thin layer of star-forming associations and foreground dust. Give
// it its own footprint instead of stretching detail along a coarse ray
// step. Its contrast stays the same when the volume sample budget changes.
vec3 thinDisc(vec3 light,vec2 point,float width,float amount){
  vec2 uv=.5+point/130.4624;
  float opening=smoothstep(9.5,20.6,extentLy);
  float distant=opening*smoothstep(.048,.29,width*dpr);
  float level=max(0.,log2(max(.001,width*15.70))-.63+.84*distant);
  vec3 fine=textureLod(atlas,uv,level).rgb;
  vec3 mid=textureLod(atlas,uv,level+1.88).rgb;
  vec3 wide=textureLod(atlas,uv,max(5.2,level+3.15)).rgb;
  float l=dot(mid,weights);
  float ridge=dot(mid-wide,weights);
  float high=dot(fine-mid,weights);
  float young=smoothstep(-.088,.074,mid.b-mid.r+ridge*.64);
  float arm=smoothstep(.008,.185,l)*(.48+.52*young);
  float gain=clamp((ridge*1.16+high*.75)/(.14+l),-.52,.52);
  vec3 f=filaments(point,width);
  float dust=smoothstep(.047,.39,f.r+.26*f.b-ridge*1.42);
  float lightGas=f.g+.54*f.b+ridge*1.7;
  float knots=smoothstep(.085,.37,lightGas);
  float hot=smoothstep(.17,.38,f.b-.32*f.r)*knots;
  vec3 extinction=vec3(.46,.61,.71)*(.55*arm+.37);
  vec3 result=light*max(.24,1.+(gain+arm*(.91*f.g+.42*f.b))*(1.-.47*distant));
  result*=1.-extinction*dust*(1.-.35*distant);
  vec3 youngTint=mix(vec3(1.,.82,.57),vec3(.50,.78,1.32),young);
  float bright=arm*min(.44,l)*(.48*knots+max(.0,high*3.));
  result+=bright*(youngTint+young*hot*vec3(1.56,.13,.33)*(1.-.87*opening));
  // Exchange resolved starlight for the local colour of the arm. Filter
  // in texture pixels, but tie the exposure to the angular size on screen
  // so dynamic resolution cannot make the whole disc pulse.
  float merge=smoothstep(.020,.115,width*dpr);
  float spiral=smoothstep(-.065,.074,mid.b-mid.r+.84*ridge);
  float band=max(0.,mix(mid.b,wide.b,.26)-.021)*(.26+.74*spiral);
  result*=1.-opening*(1.-merge)*(.40+.13*young);
  result+=vec3(.56,.74,1.)*band*opening*merge*(.21+.65*spiral)*(1.-.46*dust);
  return mix(light,result,amount);
}
void main(){
  vec3 v=normalize(ray);
  vec3 p=origin;
  // Bound the ray by the stellar disc and its diffuse high-altitude tail.
  vec3 inv=1./(v+vec3(1.e-7));
  vec3 a=(-vec3(65.,3.6,65.)-p)*inv;
  vec3 b=( vec3(65.,3.6,65.)-p)*inv;
  vec3 lo=min(a,b),hi=max(a,b);
  float nearT=max(0.,max(lo.x,max(lo.y,lo.z)));
  float farT=min(hi.x,min(hi.y,hi.z));
  vec3 m=barFrame(p),n=barFrame(v);
  float t0,t1,t2;
  float central=column(m,n,vec3(3.8,2.2,5.9),t0);
  float bar=column(m,n,vec3(5.,1.48,13.8),t1);
  float halo=column(m,n,vec3(13.,5.6,15.5),t2);
  vec3 light=vec3(0.);
  float trans=1.,coreLight=1.;
  float face=abs(v.y);
  float distanceToPlane=max(0.,-p.y/(v.y+1.e-7));
  float viewFade=smoothstep(.22,3.8,extentLy);
  if(farT>nearT){
    // Importance sampling around the thin disc, with a separate broad
    // distribution for the older stars. At grazing incidence intersect
    // the full horizontal path, including rays starting *inside* the disc.
    float centre=clamp(distanceToPlane,nearT,farT);
    float dt=(farT-nearT)/float(samples);
    float stepT=dt;
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
    float path=farT-nearT;
    float narrow=smoothstep(.025,.20,face);
    vec3 sum=vec3(0.);
    float integral=0.;
    for(int i=0;i<25;i++){
      if(i>=samples)break;
      float s=(float(i)+.5+jitter*mix(.87,.055,narrow))/float(samples);
      float raw=nearT+s*path;
      float offset=raw-centre;
      float u=offset/max(.00001,offset<0.?centre-nearT:farT-centre);
      float t=centre+offset*mix(1.,.255+.745*abs(u),narrow);
      stepT=dt*mix(1.,.255+1.49*abs(u),narrow);
      vec3 r=p+v*t;
      float rad=length(r.xz);
      if(rad>64.)continue;
      float edge=1.-smoothstep(49.,64.,rad);
      float z=r.y-.67*smoothstep(34.,61.,rad)*(r.x-.5*r.z)/max(1.,rad);
      float flare=1.+smoothstep(27.,64.,rad)*.68;
      float h=abs(z)/flare;
      if(h>3.2)continue;
      float level=max(0.,log2(max(.01,t*footprint*15.70))-.45);
      vec2 uv=vec2(.5)+r.xz/130.4624;
      vec3 cl=dust(r);
      // The local high-frequency texture must resolve into stars rather
      // than large texels when seen from a few hundred light years away.
      level+=.52*(1.-smoothstep(1.,8.,extentLy));
      vec3 rawMap=textureLod(atlas,uv,level).rgb;
      vec3 rgb=max(vec3(0.),rawMap-.012);
      float l=dot(rgb,weights);
      float gas=clamp(.44+6.3*(rgb.b-rgb.r)+.58*(cl.g-.5),0.,1.);
      float ridge=1.+(cl.r-.5)*1.44+(cl.g-.5)*.72;
      float young=exp(-h*5.65)*2.825;
      float old=exp(-h*1.36)*.68;
      float density=mix(old,young,.38+gas*.36)*edge/flare;
      vec3 tint=mix(vec3(1.06,.895,.75),vec3(.52,.80,1.51),gas);
      vec3 cold=mix(rgb,l*tint,.69);
      cold*=mix(.46,1.,viewFade)*max(.16,ridge)*mix(.72,1.35,gas);
      // Ionised knots, blue associations and absorbing molecular clouds
      // are correlated with the ridges but have different scale heights.
      float emission=max(0.,cl.b+.43*cl.r-.86);
      cold+=vec3(1.,.13,.29)*emission*emission*gas*3.8*l;
      float depth=exp(-h*5.)*edge;
      float dustLane=.18+1.5*smoothstep(.31,.72,cl.r+.25*(cl.b-.5));
      float absorb=depth*dustLane*stepT*(.32+min(l,.38)*1.66);
      float attenuation=exp(-absorb);
      // If the sample straddles the bulge, integrate only its front
      // fraction. A binary depth test drew bands through the bright core.
      coreLight*=exp(-absorb*clamp(.5+(t0-t)/stepT,0.,1.));
      float weight=stepT*density*trans*sqrt(attenuation);
      // Inside a spiral arm there is no bright sheet behind the observer.
      float localFade=smoothstep(.04,1.7,t);
      weight*=mix(.105,1.,localFade);
      sum+=cold*weight;
      integral+=weight;
      trans*=attenuation;
      if(trans<.009)break;
    }
    light=sum*1.10/(1.+.56*max(0.,integral-1.));
    light*=mix(vec3(.61,.38,.28),vec3(1.),pow(trans,.29));
  }
  // Bulge and bar stand above the dark lane in a side view.
  vec3 bulge=vec3(1.,.72,.45)*(.28*central+.13*bar)+vec3(1.,.785,.63)*halo*.044;
  light*=1.-.47*smoothstep(.22,1.15,central);
  light+=bulge*mix(.024,1.,coreLight);
  if(distanceToPlane>0.&&distanceToPlane<farT&&face>.04){
    vec2 point=p.xz+distanceToPlane*v.xz;
    float rad=length(point);
    float warp=.67*smoothstep(34.,61.,rad)*(point.x-.5*point.y)/max(1.,rad);
    point+=v.xz*(warp/v.y);
    float edge=(1.-smoothstep(49.,64.,rad))*smoothstep(.04,.32,face);
    float mask=edge*viewFade*smoothstep(.24,1.9,distanceToPlane);
    if(mask>.001)light=thinDisc(light,point,distanceToPlane*footprint/sqrt(face),mask);
  }
  // The much more compact cusp is spatially distinct from the bar.
  float centreDist=length(p+v*max(0.,-dot(p,v)));
  float cusp=1.92*exp(-centreDist*.70)+3.2*exp(-centreDist*5.);
  light+=vec3(1.,.79,.58)*cusp*mix(.32,1.,coreLight);
  float peak=max(light.r,max(light.g,light.b));
  float excess=max(0.,peak-.39);
  light*=1.-excess*excess/((.55+excess)*max(.39,peak));
  light=mix(light,vec3(.99,.94,.87),smoothstep(1.3,3.4,peak)*.82);
  // Unresolved stellar light in the central parsecs. Contract the glow
  // as individual members become visible, leaving the inner cavity dark.
  float radius=length(p);
  float weight=smoothstep(.001,.014,radius)*(1.-smoothstep(1.8,12.,radius));
  float discGlow=.126*exp(-centreDist/.080)*smoothstep(.018,.28,radius);
  vec3 glow=vec3(1.,.68,.44)*(discGlow+.115*exp(-centreDist/.005));
  // Stellar profiles already include the pixel footprint. Add them after
  // tone mapping, at the same stage as the original additive point draw.
  gl_FragColor=vec4(light*opacity+glow*weight+texture2D(armLight,starUV).rgb,1.);
}`;

// One vertex per star. As several stars project onto one pixel, the
// reconstructed arm takes over their flux. A star on the far side of the
// disc therefore blends in earlier than a near one in the same frame.
export const armVS=`
uniform float dpr,opacity,unitLy;
uniform vec2 screen;
attribute vec4 glow;
varying vec3 tint;
varying float sharpness;
void main(){
  vec4 eye=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*eye;
  float focal=.5*screen.y*projectionMatrix[1][1];
  float width=-eye.z/(unitLy*focal);
  float scale=width/36.;
  float resolved=1./(1.+scale*scale*scale);
  float flux=opacity*resolved*(.19+1.17*glow.a);
  if(width<0.||flux<.005){
    gl_Position=vec4(2.,2.,2.,1.);
    gl_PointSize=1.;
    return;
  }
  float power=glow.a*resolved;
  float radius=.44+.34*power;
  float sigma=max(.46/dpr,radius);
  float size=max(2.6/dpr,2.8+5.7*power);
  gl_PointSize=size*dpr;
  sharpness=.5*size*size/(sigma*sigma);
  tint=glow.rgb*(flux*radius/sigma);
}`;
export const armFS=`
varying vec3 tint;
varying float sharpness;
void main(){
  vec2 q=gl_PointCoord-.5;
  float r=dot(q,q);
  float flux=exp(-r*sharpness)+.105*exp(-r*21.);
  gl_FragColor=vec4(tint*flux*(1.-smoothstep(.16,.25,r)),1.);
}`;

export const speckVS=`
uniform float dpr,opacity;
attribute vec4 glow;
varying vec3 tint;
varying float width;
void main(){
  gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position*1000000000.,1.);
  gl_Position.z=.999*gl_Position.w;
  width=max(2.4+glow.a*6.,1.25/dpr);
  float alpha=opacity*(.27+.56*glow.a);
  gl_PointSize=width*dpr;
  tint=glow.rgb*alpha;
}`;
export const speckFS=`
varying vec3 tint;
varying float width;
void main(){
  vec2 q=gl_PointCoord-.5;
  float r=dot(q,q);
  float size=max(.45,width*.069);
  float flux=exp(-r*.5*width*width/(size*size))+.115*exp(-r*19.);
  gl_FragColor=vec4(tint*flux*(1.-smoothstep(.18,.25,r)),1.);
}`;
