// Each instance has a fixed position and spin axis. Project its disc into
// the current view, including its thickness when the sightline is edge-on.
// Pixel floors are for visibility only and do not move the galaxy centre.
export const fieldVS=`
attribute vec3 centre,axis;
attribute vec4 profile;
uniform float unitLy,focal,level,fieldWeight;
uniform int namedCount;
uniform vec3 virgoCentre;
uniform vec2 screen;
varying vec2 q;
varying vec2 rotation;
varying vec4 style;
varying vec3 appearance;
void main(){
  vec4 eye=modelViewMatrix*vec4(centre,1.);
  vec4 clip=projectionMatrix*eye;
  float depth=-eye.z/unitLy;
  float kind=mod(profile.z,8.);
  bool local=profile.z>=8.&&profile.z<16.;
  bool faint=profile.z>=32.;
  float power=profile.y;
  float opacity=local?smoothstep(6.96,7.42,level)*(1.-smoothstep(8.07,8.48,level)):
    faint?smoothstep(8.16,8.64,level):smoothstep(7.04,7.96,level);
  opacity*=fieldWeight;
  if(opacity<.001||depth<1.||any(greaterThan(abs(clip.xy),vec2(clip.w*2.8)))){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  float distanceLy=length(eye.xyz/unitLy);
  float mly=distanceLy*.000001;
  float physical=profile.x*focal/depth;
  float unit=clamp(min(screen.x,screen.y)/830.,.57,1.22);
  float cluster=1.-smoothstep(5.8,12.,length((centre-virgoCentre)*.000001));
  float nearEye=1.-smoothstep(2.8,10.,mly);
  float emphasis=mix(1.,mix(.21,1.,cluster),smoothstep(8.56,8.9,level));
  float background=mix(.17,emphasis,smoothstep(7.94,8.28,level));
  bool named=gl_InstanceID<namedCount;
  float visibility=local?1.:mix(background,1.,nearEye*smoothstep(7.96,8.16,level));
  // Match galaxyScale. The foreground resolves well before closest
  // approach. Unresolved satellites stay on the faint background layer.
  float lift=1.+smoothstep(.18,4.,mly)*1.3+smoothstep(4.,17.,mly)*.76;
  float layer=named?1.:faint?0.:.42*smoothstep(.48,.97,power);
  float falloff=(1.-.60*smoothstep(5.,19.,mly))*(1.-smoothstep(21.,40.,mly));
  lift+=layer*falloff*2.68*mly/(1.+.23*mly);
  float radius=physical*(local?1.:lift)*mix(.54,1.,visibility);
  if(local)radius=min(radius,18.+max(0.,radius-18.)*smoothstep(60.,200.,radius));
  float minimum=local?3.2+6.1*power:faint?1.7+3.3*power:1.5+5.2*power;
  float floorPx=unit*minimum;
  radius=sqrt(radius*radius+floorPx*floorPx);
  float fade=local?1.-smoothstep(3.2,8.5,mly):
    1.-smoothstep(mix(16.,48.,power),mix(80.,172.,power),mly);
  opacity*=fade*smoothstep(.45,2.4,distanceLy/profile.x);
  // In a fast flyby the enlarged outskirts enter before the nucleus.
  // Fade at the outer culling boundary to avoid a sudden sheet of light.
  vec2 offscreen=abs(clip.xy/clip.w);
  opacity*=1.-smoothstep(1.38,2.8,max(offscreen.x,offscreen.y));
  opacity*=visibility*(local?.29+.65*power:faint?.17+.51*power:.18+.76*power);
  if(!local&&!faint)opacity*=mix(named?.94:.72,1.,nearEye);
  if(faint)opacity*=.68;
  if(opacity<.003){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  vec3 normal=normalize(mat3(modelViewMatrix)*axis);
  vec3 view=normalize(-eye.xyz);
  float facing=dot(normal,view);
  vec3 line=normalize(cross(normal,view)+vec3(1.e-7));
  // Transport the galaxy's own azimuth, so a flyby rotates the apparent
  // major axis without repainting the arms relative to the stars.
  vec3 fixedAxis=normalize(mat3(modelViewMatrix)*vec3(axis.z,0.,-axis.x));
  rotation=vec2(dot(line,fixedAxis),dot(line,cross(normal,fixedAxis)));
  vec3 right=normalize(vec3(view.z,0.,-view.x));
  vec2 dir=normalize(vec2(dot(line,right),dot(line,cross(view,right)))+vec2(.000001));
  // Crop the quad to the projected disc. Leave room for a round bulge
  // when looking through the dust lane of a nearly edge-on galaxy.
  float thickness=kind<.5?.72:kind<1.5?.28:kind<3.5?.092:kind<4.5?.29:.58;
  float minor=sqrt(thickness*thickness+(1.-thickness*thickness)*facing*facing);
  minor=max(minor,min(1.,1.65/radius));
  vec2 coord=position.xy*vec2(1.54,max(1.54*minor,.44));
  vec2 px=radius*mat2(dir,vec2(-dir.y,dir.x))*coord;
  q=coord*vec2(1.,(facing<0.?-1.:1.)/minor);
  style=vec4(kind,power,profile.w,minor);
  appearance=vec3(radius,opacity,1.-smoothstep(.14,.46,minor));
  clip.xy+=px*2./screen*clip.w;
  gl_Position=clip;
}`;

export const fieldFS=`
uniform sampler2D clouds;
varying vec2 q;
varying vec2 rotation;
varying vec4 style;
varying vec3 appearance;
float sq(float x){return x*x;}
void main(){
  float r=length(q);
  float kind=style.x,power=style.y,seed=style.z,minor=style.w;
  float spheroid=length(q*vec2(1.,minor*1.52));
  if(r>1.52&&(spheroid>.62||kind<1.5||kind>3.5))discard;
  float radius=appearance.x;
  float detail=smoothstep(4.,20.,radius);
  float phase=seed*6.283185;
  vec3 old=mix(vec3(.98,.85,.75),vec3(1.,.65,.39),fract(seed*37.));
  vec3 blue=mix(vec3(.39,.62,1.),vec3(.66,.79,1.),fract(seed*89.));
  vec2 local=mat2(rotation.x,rotation.y,-rotation.y,rotation.x)*q;
  vec3 noise=texture2D(clouds,local*.65+vec2(seed,seed*4.13)).rgb-.5;
  float core=exp(-r*r/(.006+2.2/(radius*radius)));
  float resolved=smoothstep(28.,120.,radius);
  float rim=1.-smoothstep(.98,1.52,r);
  vec3 flux;
  if(kind<1.5||kind>4.5){
    // Warm spheroids have a concentrated cusp and extended faint light.
    float glow=exp(-5.6*r)+.20*exp(-2.8*r);
    if(kind>4.5){
      vec3 tint=mix(old,vec3(.69,.76,.93),.18+seed*.67);
      flux=tint*exp(-3.8*r*r)*(1.+noise.g*.82+noise.r*.39)*.85;
      flux+=tint*(.18*core+.18*glow);
    }else{
      // Narrow central cusp and a much less luminous, extended envelope.
      // A shallow colour gradient distinguishes the envelope from a flare.
      float envelope=exp(-6.9*sqrt(r+.001))*5.4+.047*exp(-2.6*r);
      vec3 outer=mix(old,vec3(.69,.76,.92),smoothstep(.12,1.,r)*.45);
      flux=outer*mix(1.84*glow,envelope,resolved)*(1.+noise.g*.16*resolved);
      flux+=vec3(1.,.94,.8)*core*(.3+power)*(1.-.7*resolved);
      flux+=old*exp(-r*32.)*1.8;
      if(kind>.5)flux+=mix(blue,old,.6)*.41*exp(-3.*r);
    }
  }else if(kind>3.5){
    vec2 p=q+noise.gb*.48;
    float body=exp(-3.6*dot(p,p));
    float strip=exp(-sq(p.x*1.75)-sq(p.y*4.3));
    flux=mix(blue,old,.21)*body*(1.+1.6*noise.r+.62*noise.b)+old*.48*strip;
    flux+=vec3(1.,.21,.38)*body*smoothstep(.07,.28,noise.g)*detail;
  }else{
    // The ridges and dust share the same logarithmic spiral. Suppress
    // unresolved knots before they can turn into bright, flickering dots.
    bool late=kind>2.5;
    float grand=late?smoothstep(.19,.60,seed):.42;
    float winding=(late?6.3:9.2)+2.8*fract(seed*56.);
    float spin=seed<.5?-1.:1.;
    float a=atan(local.y,local.x+.000001);
    float pitch=spin*winding*log(.15+r)+phase;
    // Allow the outer arms of flocculent discs to shear and branch
    // independently of the two main ridges in a grand-design spiral.
    float branch=(1.-grand)*smoothstep(.12,.77,r);
    pitch+=branch*(1.33*sin(a+phase)+noise.r*2.);
    float wave=a*2.+pitch+noise.g*mix(2.75,1.04,grand);
    float ridge=.5+.5*cos(wave);
    float fork=.5+.5*cos(a*3.+pitch*1.37+4.*noise.b);
    float arms=mix(ridge,fork,mix(.39,.075,grand)+.26*branch);
    float knot=0.;
    float dust=0.;
    vec3 gas=vec3(.5);
    if(detail>.01){
      gas=texture2D(clouds,local*3.5+noise.gb*.13+seed).rgb;
      arms*=.61+.84*gas.r;
      knot=smoothstep(.57,.85,gas.g)*arms;
      // A clumpy dust front on the inner edge of the same spiral ridge.
      float lane=.5+.5*cos(wave-spin*.94+gas.b-.5);
      dust=lane*lane*lane*(.28+gas.g)*smoothstep(.06,.27,r);
    }
    float spiral=mix(.3,arms*arms*(.45+.55*arms),detail);
    float bulge=exp(-(late?9.5:6.3)*r);
    float disc=exp(-2.65*r)*(1.-smoothstep(.75,1.27,r));
    vec3 young=blue*(.19+2.58*spiral)+vec3(1.,.26,.48)*knot*.63;
    flux=old*(bulge*(late?.55:1.32)+disc*.37)+young*disc*(.91+noise.r);
    flux*=exp(-detail*dust*vec3(.84,1.16,1.51));
    flux+=vec3(1.,.81,.58)*core*(late?.49:.9);
    flux*=1.+.56*(1.-minor);
    if(resolved>.001){
      vec3 grain=textureLod(clouds,local*5.7+seed,max(0.,log2(770./radius))).rgb;
      float complexes=smoothstep(.59,.90,grain.b)*(.17+1.75*knot);
      flux*=1.+resolved*(grain.g-.5)*.61;
      flux+=vec3(1.,.35,.42)*disc*complexes*resolved;
      flux+=vec3(.82,.93,1.)*disc*spiral*smoothstep(.55,.8,grain.r)*resolved*.98;
    }
    // Near edge-on the disc becomes a narrow, absorbing lane in front
    // of the rounder spheroid, rather than a uniformly squashed spiral.
    float edge=appearance.z*detail;
    float height=q.y+noise.b*.13+gas.g*.055;
    float band=exp(-sq(height/.14))*exp(-1.24*abs(q.x));
    float lens=exp(-9.8*spheroid)*(1.-smoothstep(.45,.62,spheroid));
    flux=flux*rim+old*edge*lens*1.95;
    rim=1.;
    flux*=exp(-edge*band*(2.7+gas.b)*vec3(.82,1.05,1.26));
  }
  flux*=rim;
  vec3 c=1.-exp(-max(vec3(0.),flux)*(.99+.72*power));
  gl_FragColor=vec4(c*appearance.y,1.);
}`;
