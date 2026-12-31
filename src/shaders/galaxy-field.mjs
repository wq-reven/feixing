import {galaxyLight} from './galaxy-light.mjs';

// Each instance has a fixed position and spin axis. Project its disc into
// the current view, including its thickness when the sightline is edge-on.
// Pixel floors are for visibility only and do not move the galaxy centre.
export const fieldVS=`
attribute vec3 centre,axis;
attribute vec4 profile;
attribute float tile;
uniform float unitLy,focal,level,fieldWeight;
uniform int namedCount;
uniform vec3 virgoCentre;
uniform vec2 screen;
varying vec2 q;
varying vec3 rotation;
varying vec4 style;
varying vec4 appearance;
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
  // Keep groups outside Virgo visible as its core contracts. Resolve
  // them before the wider redshift survey takes over at 50 Mpc.
  float surroundings=.21+.46*smoothstep(8.83,9.25,level);
  float emphasis=mix(1.,mix(surroundings,1.,cluster),smoothstep(8.56,8.9,level));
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
  float spread=.66+.54*fract(profile.w*97.);
  float minimum=local?3.2+6.1*power:spread*(faint?1.9+4.1*power:2.+7.9*power);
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
  if(!local&&!faint)opacity*=mix(named?1.:.94,1.,nearEye);
  if(faint)opacity*=.82;
  if(opacity<.003){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  vec3 normal=normalize(mat3(modelViewMatrix)*axis);
  vec3 view=normalize(-eye.xyz);
  float facing=dot(normal,view);
  vec3 line=normalize(cross(normal,view)+vec3(1.e-7));
  // Transport the galaxy's own azimuth, so a flyby rotates the apparent
  // major axis without repainting the arms relative to the stars.
  // The optical data is expressed along the observed major axis.
  // Reconstruct it from the original heliocentric sightline, not the
  // instantaneous direction of travel.
  vec3 ref=tile>.5?cross(axis,normalize(centre)):vec3(axis.z,0.,-axis.x);
  vec3 fixedAxis=normalize(mat3(modelViewMatrix)*ref);
  rotation=vec3(dot(line,fixedAxis),dot(line,cross(normal,fixedAxis)),smoothstep(0.,.073,abs(facing)));
  vec3 right=normalize(vec3(view.z,0.,-view.x));
  vec2 dir=normalize(vec2(dot(line,right),dot(line,cross(view,right)))+vec2(.000001));
  // Crop the quad to the projected disc. Leave room for a round bulge
  // when looking through the dust lane of a nearly edge-on galaxy.
  float thickness=kind<.5?.67:kind<1.5?.24:kind<3.5?.085:kind<4.5?.21:.43;
  float minor=sqrt(thickness*thickness+(1.-thickness*thickness)*facing*facing);
  minor=max(minor,min(1.,1.65/radius));
  vec2 coord=position.xy*vec2(1.54,max(1.54*minor,.44));
  vec2 px=radius*mat2(dir,vec2(-dir.y,dir.x))*coord;
  q=coord*vec2(1.,(facing<0.?-1.:1.)/minor);
  style=vec4(kind,power,profile.w,minor);
  appearance=vec4(radius,opacity,1.-smoothstep(.14,.46,minor),tile);
  clip.xy+=px*2./screen*clip.w;
  gl_Position=clip;
}`;

export const fieldFS=galaxyLight+`
varying vec2 q;
varying vec3 rotation;
varying vec4 style;
varying vec4 appearance;
float sq(float x){return x*x;}

// Three observed spirals share one texture with Andromeda. Keep the
// compact nucleus and the round stellar halo independent of the disc.
vec3 observedDisc(vec2 p,float tile,float r,float px,vec4 f){
  float level=log2(457./max(1.,px))-.52;
  vec3 light=population(p,tile,level);
  vec3 low=population(p,tile,level+2.25);
  float y=dot(light,luma);
  float hot=max(0.,light.b-light.r+.055);
  vec3 young=vec3(.36,.64,1.)*hot;
  float detail=smoothstep(20.,96.,px);
  float dust=smoothstep(.08,.6,f.r-.46*f.g);
  vec3 structure=light+.84*(light-low)*detail;
  structure+=.54*(light-y)+young*.28;
  structure*=max(.36,1.+detail*(f.g*.31-f.r*.14-dust*.26));
  structure+=vec3(.7,.9,1.25)*detail*(hot+y)*(.75*f.a+.23*smoothstep(.14,.46,f.g));
  // The source frames end inside the faint outer halo.
  float edge=1.-smoothstep(.91,1.08,r);
  return max(vec3(0.),structure)*edge*(.29+1.38*y)+vec3(.46,.6,.96)*.085*exp(-2.4*r);
}
void main(){
  float r=length(q);
  float kind=style.x,power=style.y,seed=style.z,minor=style.w;
  float spheroid=length(q*vec2(1.,minor*1.52));
  if(r>1.52&&(spheroid>.62||kind<1.5||kind>3.5))discard;
  float radius=appearance.x;
  float px=max(1.,radius*dpr);
  float detail=smoothstep(3.,15.,radius);
  float resolved=smoothstep(16.,96.,radius);
  float phase=seed*6.283185;
  vec3 old=mix(vec3(1.,.86,.68),vec3(1.2,.42,.135),fract(seed*37.));
  vec3 blue=mix(vec3(.23,.54,1.28),vec3(.68,.87,1.08),fract(seed*89.));
  vec2 local=mat2(rotation.x,rotation.y,-rotation.y,rotation.x)*q;
  vec3 noise=textureLod(clouds,local*.65+vec2(seed,seed*4.13),log2(132./px)).rgb-.5;
  // Match the unresolved core to one display pixel. It narrows first,
  // then transfers its light to the extended stellar population.
  float core=exp(-r*r/(.00044+1.06/sq(radius)));
  float rim=1.-smoothstep(.98,1.52,r);
  float footprint=px*sqrt(max(.18,minor));
  float spin=seed<.5?-1.:1.;
  vec4 f=vec4(0.);
  if(resolved>.001)f=filaments(local,spin*(kind<1.5?.35:1.49),footprint,seed)*resolved;
  vec3 flux;
  if(kind<1.5){
    // Warm elliptical envelopes are smooth, but their cusps are compact.
    float cusp=4.1*exp(-7.8*sqrt(r+.0001));
    float envelope=.34*exp(-4.38*r)+.025*exp(-2.54*r);
    vec3 outer=mix(old,vec3(.84,.86,1.),.16+smoothstep(.05,1.,r)*.39);
    flux=outer*(envelope+cusp)*(1.+.32*f.g+.83*f.a);
    flux+=vec3(.93,.89,1.)*f.a*exp(-2.93*r)*.23;
    flux+=vec3(1.,.87,.63)*core*(.75+.65*power);
    if(kind>.5){
      float disc=exp(-2.32*r)*(1.-smoothstep(.72,1.23,r));
      float ring=exp(-sq((r-.28-.22*seed)*12.));
      flux+=mix(blue,old,.66)*disc*(.51+.43*detail*ring+.27*f.b);
      flux*=1.-.45*appearance.z*detail*exp(-sq(q.y*6.));
    }
  }else if(kind>3.5){
    // Blue knots, red compact dwarfs, and more diffuse old populations.
    float dwarf=step(4.5,kind);
    float red=smoothstep(.34,.93,fract(seed*14.33));
    vec3 tint=mix(blue,old,red);
    vec2 p=local+(.34-.21*dwarf)*noise.gb;
    float body=exp(-(4.44+3.83*dwarf)*dot(p,p));
    float bar=exp(-sq(p.x*2.1)-sq(p.y*6.7));
    float clump=smoothstep(.04,.29,noise.g+.46*f.g);
    float activity=max(.07,.57+.41*dwarf+1.37*noise.r+f.b+1.68*f.a);
    flux=tint*body*(.47*activity+.82*clump)+.77*tint*core;
    flux+=(1.-dwarf)*(.44*mix(old,tint,.53)*bar+vec3(1.,.13,.27)*body*clump*.74*detail);
  }else{
    bool late=kind>2.5;
    float disc=exp(-2.34*r)*(1.-smoothstep(.69,1.27,r));
    float edge=appearance.z*detail;
    if(appearance.w>.5&&hasOptical>.5){
      flux=observedDisc(local,appearance.w,r,footprint,f);
      flux+=old*.37*exp(-11.*r);
    }else{
      float grand=smoothstep(.1,.91,fract(seed*8.7));
      float bar=smoothstep(.55,.92,fract(seed*45.6));
      float angle=atan(local.y,local.x+.000001);
      float pitch=(late?5.4:7.4)+3.4*fract(seed*56.);
      float start=.11+.18*bar;
      float winding=spin*pitch*log(start+max(0.,r-.6*start))+phase;
      float branch=(1.-grand)*smoothstep(.09,.77,r);
      winding+=branch*(1.68*sin(angle+phase)+noise.r*2.7);
      float wave=angle*2.+winding+noise.g*mix(3.12,.94,grand)+.92*f.r;
      float ridge=.5+.5*cos(wave);
      float fork=.5+.5*cos(angle*3.+winding*1.28+5.*noise.b+1.3*f.g);
      float arms=mix(ridge,fork,.11+.24*(1.-grand)+.33*branch);
      float lane=.5+.5*cos(wave-spin*.84+f.b);
      float armStart=smoothstep(.035,.16+.1*bar,r);
      float dust=lane*lane*lane*armStart*clamp(.64+noise.r+1.3*f.r,0.,1.6);
      float cells=max(.14,.97+1.34*noise.r+1.94*f.g+.91*f.b);
      float spiral=mix(.24,arms*arms*cells,detail*armStart);
      float knots=smoothstep(.12,.44,noise.b+f.g-.33*f.r);
      vec3 young=blue*(.12+2.23*spiral)+vec3(1.22,.14,.32)*knots*spiral*1.15;
      vec3 tint=mix(blue,old,.24+.52*fract(9.3*seed));
      float bulge=(late?.56:1.06)*exp(-(late?11.:8.7)*r);
      bulge+=bar*.67*exp(-sq(local.y*14.)-sq(local.x*4.4));
      flux=old*bulge+(tint*.39+young)*disc;
      flux*=max(.31,1.+.74*f.b+.55*f.g);
      flux*=exp(-detail*dust*vec3(.86,1.26,1.72));
      flux+=vec3(.93,.96,1.21)*f.a*disc*(.7+2.3*spiral);
    }
    // Integrate out the arm pattern over the last few degrees of
    // inclination. Otherwise crossing the plane mirrors it in one frame.
    vec3 profileEdge=(.63*blue+.49*old)*disc+old*exp(-8.*r);
    flux=mix(profileEdge,flux,rotation.z);
    flux+=vec3(1.,.82,.53)*(core*(late?.83:1.21)+.62*exp(-26.*r));
    flux*=1.+.52*(1.-minor);
    // Near edge-on, a narrow absorbing lane crosses the round bulge.
    float height=q.y+(.12*noise.b+.066*f.r)*rotation.z;
    float band=exp(-sq(height/.16))*exp(-1.05*abs(q.x));
    float lens=exp(-9.8*spheroid)*(1.-smoothstep(.45,.62,spheroid));
    flux=flux*rim+old*edge*lens*2.28;
    rim=1.;
    flux*=exp(-edge*band*(2.8+f.b*rotation.z)*vec3(.82,1.05,1.26));
  }
  vec3 c=1.-exp(-max(vec3(0.),flux)*rim*(1.12+.81*power));
  // At deep-field scale keep a hard light peak, a short, elliptical
  // shoulder and a low halo. Tint is fixed per source, not per pixel.
  float small=1.-smoothstep(7.,33.,radius);
  if(small>0.){
    float hue=fract(57.84*seed);
    vec3 cold=mix(vec3(.27,.61,1.38),vec3(.87,.96,1.03),hue*1.9);
    vec3 warm=mix(vec3(1.16,.78,.36),vec3(1.45,.24,.13),smoothstep(.65,1.,hue));
    vec3 tint=mix(cold,warm,smoothstep(.39,.62,hue));
    float central=exp(-dot(q,q*vec2(1.,minor))*sq(radius)*1.28);
    vec3 compact=mix(c,1.18*dot(c,luma)*tint,.74);
    compact*=.49+1.05*smoothstep(.06,.56,dot(c,luma));
    compact+=central*(.86*tint+.22);
    c=mix(c,min(compact,vec3(1.)),small);
  }
  float brightness=appearance.y*(1.+small*.29*(1.-appearance.y));
  gl_FragColor=vec4(c*brightness,1.);
}`;
