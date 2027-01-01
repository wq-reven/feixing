import {galaxyLight} from './galaxy-light.mjs';

// Each instance has a fixed position and spin axis. Project its disc into
// the current view, including its thickness when the sightline is edge-on.
// Subpixel sources contribute in proportion to their projected area.
export const fieldVS=`
attribute vec3 centre,axis;
attribute vec4 profile;
attribute float tile;
attribute float accent;
attribute float smallGain;
uniform vec2 smallLight;
uniform vec3 highlights[HIGHLIGHT_COUNT];
uniform float unitLy,focal,level,fieldWeight,homeDepth;
uniform vec4 departurePlane;
uniform int namedStart,needleIndex;
uniform float needleBlend;
uniform vec3 needleAxis,virgo;
uniform vec2 screen;
varying vec2 q;
varying vec4 rotation;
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
    smoothstep(7.04,7.76,level);
  opacity*=fieldWeight;
  vec3 focus=accent>.5?highlights[int(accent)-1]:vec3(1.,0.,0.);
  opacity*=1.-(gl_InstanceID==needleIndex?needleBlend:focus.z);
  if(opacity<.001||depth<1.||any(greaterThan(abs(clip.xy),vec2(clip.w*2.8)))){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  float distanceLy=length(eye.xyz/unitLy);
  float mly=distanceLy*.000001;
  float physical=profile.x*focal/depth;
  float nearEye=1.-smoothstep(2.8,10.,mly);
  // Keep the rear field behind the departure plane subdued until Virgo is
  // reached, while keeping passed foreground galaxies visible as points.
  float station=dot(vec4(centre,1.),departurePlane)*.000001;
  float along=smoothstep(-.54,0.,station/max(1.,length(centre)*.000001));
  bool named=gl_InstanceID>=namedStart;
  float light=1./(1.+pow(mly/60.,1.2));
  float visibility=local?1.:accent>.5?focus.y:light*mix(.055,1.,max(along,nearEye));
  float companion=smallGain>0.?smallLight.x:smallGain<0.?smallLight.y:0.;
  visibility=mix(visibility,max(visibility,.52*light),companion);
  // Match galaxyScale. Keep receding foreground galaxies from collapsing
  // behind the Milky Way depth so passed discs stay present in the scene.
  float lift=1.+smoothstep(.18,4.,mly)*1.3+smoothstep(4.,17.,mly)*.76;
  float layer=named?1.:faint?0.:.42*smoothstep(.48,.97,power);
  float falloff=(1.-.45*smoothstep(8.,26.,mly))*(1.-.55*smoothstep(28.,65.,mly));
  lift+=layer*falloff*2.68*mly/(1.+.23*mly);
  float middle=along*smoothstep(.48,.89,power)*smoothstep(2.,7.,mly);
  if(!faint)lift+=.44*mly*middle/(1.+.043*mly);
  float spacing=faint?1.:.4+.6*smoothstep(5.,12.,length(centre-virgo)*.000001);
  float front=1.-smoothstep(.65,1.,depth/max(1.,homeDepth));
  lift=accent>.5?focus.x:1.+(lift-1.)*spacing*max(front,along);
  float realRadius=physical*(local?1.:lift);
  if(local)realRadius=min(realRadius,18.+max(0.,realRadius-18.)*smoothstep(60.,200.,realRadius));
  float unit=clamp(min(screen.x,screen.y)/860.,.6,1.2);
  float psf=unit*(accent>.5?1.15+.65*power:faint?.75+.35*power:.85+.75*power);
  float area=realRadius*realRadius;
  float radius=sqrt(area+psf*psf);
  // Keep passed foreground galaxies visible as crisp point sources instead
  // of vanishing, while unreached distant background galaxies stay subtle.
  float retained=max(along,accent>.5?1.:0.);
  float subpixel=mix(area/(area+.64),realRadius/sqrt(area+.45*psf*psf),retained);
  float flux=mix(subpixel,1.,smoothstep(1.2,4.5,realRadius));
  flux=max(flux,retained*(.18+.46*power*power)*light*(faint?.45:1.));
  opacity*=flux;
  float fade=local?1.-smoothstep(3.2,8.5,mly):
    1.-smoothstep(mix(65.,150.,power),mix(150.,300.,power),mly);
  opacity*=fade*smoothstep(.45,2.4,distanceLy/profile.x);
  // In a fast flyby the enlarged outskirts enter before the nucleus.
  // Fade at the outer culling boundary to avoid a sudden sheet of light.
  vec2 offscreen=abs(clip.xy/clip.w);
  opacity*=1.-smoothstep(1.38,2.8,max(offscreen.x,offscreen.y));
  opacity*=visibility*(local?.29+.65*power:faint?.18+.50*power:.22+.74*power);
  // Keep dwarf satellites subordinate to the resolved local spirals.
  if(local)opacity*=mix(1.,named?.65:.32,smoothstep(.06,.32,mly));
  if(!local&&!faint)opacity*=mix(named?1.:.94,1.,nearEye);
  if(faint)opacity*=.78;
  if(opacity<.003){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  vec3 discAxis=gl_InstanceID==needleIndex?needleAxis:axis;
  vec3 normal=normalize(mat3(modelViewMatrix)*discAxis);
  vec3 view=normalize(-eye.xyz);
  float facing=dot(normal,view);
  vec3 line=normalize(cross(normal,view)+vec3(1.e-7));
  // Transport the galaxy's own azimuth, so a flyby rotates the apparent
  // major axis without repainting the arms relative to the stars.
  // The optical data is expressed along the observed major axis.
  // Reconstruct it from the original heliocentric sightline, not the
  // instantaneous direction of travel.
  vec3 ref=tile>.5?cross(discAxis,normalize(centre)):vec3(discAxis.z,0.,-discAxis.x);
  vec3 fixedAxis=normalize(mat3(modelViewMatrix)*ref);
  float incline=sqrt(max(0.,1.-facing*facing));
  float perspective=kind>1.5&&kind<3.5?min(.22,radius/focal*incline)*smoothstep(.07,.24,abs(facing)):0.;
  rotation=vec4(dot(line,fixedAxis),dot(line,cross(normal,fixedAxis)),smoothstep(0.,.073,abs(facing)),perspective);
  vec3 right=normalize(vec3(view.z,0.,-view.x));
  vec2 dir=normalize(vec2(dot(line,right),dot(line,cross(view,right)))+vec2(.000001));
  // Crop the quad to the projected disc. Leave room for a round bulge
  // when looking through the dust lane of a nearly edge-on galaxy.
  float shape=fract(31.*profile.w);
  float thickness=kind<.5?.47+.43*shape:kind<1.5?.135+.18*shape:
    kind<3.5?.052+.071*shape:kind<4.5?.13+.27*shape:.27+.39*shape;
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
varying vec4 rotation;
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
  // The source frames end inside the faint outer halo; taper softly into
  // deep space so resolved discs never read as sharp-edged oval cutouts.
  float edge=1.-smoothstep(.68,1.08,r);
  return max(vec3(0.),structure)*edge*(.26+1.35*y)+vec3(.52,.64,.96)*.065*exp(-2.8*r)*(1.-smoothstep(.75,1.25,r));
}
void main(){
  // The near half projects larger than the far half on a close pass.
  // The bulge remains centred, independent of this disc foreshortening.
  vec2 discPoint=q/max(.46,1.-q.y*rotation.w);
  float r=length(discPoint);
  float kind=style.x,power=style.y,seed=style.z,minor=style.w;
  float spheroid=length(q*vec2(1.,minor*1.52));
  if(r>1.52&&(spheroid>.62||kind<1.5||kind>3.5))discard;
  float radius=appearance.x;
  float px=max(1.,radius*dpr);
  float detail=smoothstep(3.,15.,radius);
  float resolved=smoothstep(16.,96.,radius);
  float phase=seed*6.283185;
  vec3 old=mix(vec3(1.04,.90,.74),vec3(1.14,.68,.38),fract(seed*37.));
  vec3 blue=mix(vec3(.42,.66,1.22),vec3(.76,.89,1.08),fract(seed*89.));
  vec2 local=mat2(rotation.x,rotation.y,-rotation.y,rotation.x)*discPoint;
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
    // Vary the central concentration independently of the projected
    // flattening. Boxy inner isophotes round off into the outer envelope.
    float concentration=fract(seed*53.);
    float box=sq(q.x*q.y)/(.001+sq(dot(q,q)));
    float ell=r*(1.+(.51*fract(seed*42.)-.32)*box);
    float cusp=(3.28+1.46*concentration)*exp(-(6.75+2.24*concentration)*sqrt(ell+.0001));
    float haloFade=pow(1.-smoothstep(.28,1.38,r),1.75);
    float envelope=(.33*exp(-(3.38+2.28*concentration)*ell)+.018*exp(-3.4*r))*haloFade;
    vec3 outer=mix(old,vec3(.84,.86,1.),.16+smoothstep(.05,1.,r)*.39);
    flux=outer*(envelope+cusp*haloFade)*(1.+.32*f.g+.83*f.a);
    flux+=vec3(.93,.89,1.)*f.a*exp(-3.2*r)*haloFade*.23;
    flux+=vec3(1.,.87,.63)*core*(.75+.65*power);
    if(kind>.5){
      float disc=exp(-2.32*r)*(1.-smoothstep(.72,1.23,r));
      float ring=exp(-sq((ell-.28-.32*seed+.026*noise.g)*13.));
      float lens=smoothstep(.2,.83,fract(24.1*seed));
      flux+=mix(blue,old,.66)*disc*(.52+.36*lens*detail*ring+.27*f.b);
      flux*=1.-(.23+.45*lens)*appearance.z*detail*exp(-sq(q.y*6.+noise.r));
    }
  }else if(kind>3.5){
    // Blue knots, red compact dwarfs, and more diffuse old populations.
    float dwarf=step(4.5,kind);
    float red=smoothstep(.34,.93,fract(seed*14.33));
    vec3 tint=mix(blue,old,red);
    // Lopsided envelopes with an offset concentration or a chain of
    // separate star-forming knots, not a bright point in every centre.
    float irregularity=(1.-dwarf*.74)*detail;
    float chain=smoothstep(.34,.89,fract(seed*24.7));
    vec2 p=local+(.33-.21*dwarf)*noise.gb;
    p.y+=irregularity*(.68*chain*p.y+(.09+.33*seed)*sq(p.x));
    float body=exp(-(4.44+3.83*dwarf)*dot(p,p));
    float bar=exp(-sq((p.x-.085)*1.95)-sq(p.y*6.7));
    float clump=smoothstep(.04,.29,noise.g+.46*f.g);
    float activity=max(.07,.57+.41*dwarf+1.37*noise.r+f.b+1.68*f.a);
    vec2 head=p-vec2(.19+.16*chain,.067);
    vec2 tail=p+vec2(.46-.14*seed,.12-.22*chain);
    float knots=exp(-dot(head,head)*32.)+.72*exp(-dot(tail,tail)*58.);
    flux=tint*body*(.47*activity+.82*clump)+(.77-.61*irregularity)*tint*core;
    flux+=irregularity*mix(tint,blue,.34)*knots*(.69+.83*clump);
    flux+=(1.-dwarf)*(.39*mix(old,tint,.53)*bar+vec3(1.,.13,.27)*body*clump*.74*detail);
  }else{
    bool late=kind>2.5;
    float disc=exp(-2.45*r)*(1.-smoothstep(.60,1.24,r));
    float edge=appearance.z*detail;
    if(hasOptical>.5){
      float useTile=appearance.w>.5?appearance.w:1.+floor(fract(seed*29.7)*3.);
      float ang=appearance.w>.5?0.:phase;
      float ca=cos(ang),sa=sin(ang);
      vec2 sampleP=appearance.w>.5?local:mat2(ca,sa,-sa,ca)*(vec2(spin*local.x,local.y)*(.92+.18*fract(seed*13.7)))+.03*noise.gb;
      flux=observedDisc(sampleP,useTile,r,footprint,f);
      // Vary stellar colour balance subtly across different survey spirals.
      vec3 shift=appearance.w>.5?vec3(1.):mix(vec3(.88,.94,1.12),vec3(1.12,.96,.82),fract(seed*23.4));
      flux*=shift;
      flux+=old*(late?.28:.42)*exp(-9.5*r);
    }else{
      // Fallback procedural arms when the optical atlas has not yet loaded.
      float family=fract(seed*17.);
      float patchy=smoothstep(.26,.88,family);
      float count=2.+step(.38,family)+step(.73,family);
      float bar=smoothstep(.54,.89,fract(seed*45.6))*(1.-.77*patchy);
      float skew=(late?.29:.17)*smoothstep(.19,.94,fract(seed*9.3));
      vec2 p=local-vec2(skew,-.46*skew)*r*smoothstep(.12,.92,r);
      float rad=length(p);
      float angle=atan(p.y,p.x+.000001);
      float pitch=(late?1.91:2.6)+1.9*fract(seed*56.);
      float start=.087+.19*bar;
      float turn=spin*pitch*log((.14+rad)/(.14+start));
      float bend=(.52+.48*patchy)*sin(angle+phase+2.6*rad)+.22*sin(3.*angle+4.7*rad);
      float wave=count*(angle+turn)+bend+(1.-bar)*phase;
      wave+=noise.g*(1.7+2.*patchy)+1.65*f.r;
      float ridge=.5+.5*cos(wave);
      float fork=.5+.5*cos(wave+angle+.68*turn+4.*noise.b+1.5*f.g);
      float split=smoothstep(.16,.71,rad)*(.18+.53*patchy+.19*cos(3.*angle+phase));
      float arms=mix(ridge,fork,split);
      float lane=.5+.5*cos(wave-spin*1.1+f.b);
      float armStart=smoothstep(.42*start,1.25*start,rad)*smoothstep(2.,16.,footprint);
      float dust=sq(sq(lane))*armStart*clamp(.81+1.45*noise.r+1.45*f.r,0.,1.65);
      float cells=max(.07,.86+1.66*noise.r+2.36*f.g+1.18*f.b);
      float breaks=smoothstep(-.24,.19,noise.b+.48*f.r+.11*cos(angle+phase));
      float strength=mix(.40,1.32,breaks)+patchy*(breaks-.4);
      float spiral=mix(.24,(.095+sq(arms)*strength)*cells,detail*armStart);
      disc*=mix(1.,exp(1.59*(r-rad))*(1.-smoothstep(.78,1.25,rad-.23*noise.b)),detail);
      float knots=smoothstep(.12,.44,noise.b+f.g-.33*f.r);
      vec3 young=blue*(.12+2.23*spiral)+vec3(1.22,.14,.32)*knots*spiral*1.15;
      vec3 tint=mix(blue,old,.24+.52*fract(9.3*seed));
      float bulge=(late?.56:1.06)*exp(-(late?11.:8.7)*r);
      bulge+=bar*.82*exp(-sq(local.y*13.)-sq(sq(local.x*3.71)));
      flux=old*bulge+(tint*.39+young)*disc;
      flux*=max(.31,1.+.74*f.b+.55*f.g);
      flux*=exp(-detail*dust*vec3(.86,1.26,1.72));
      flux+=vec3(.93,.96,1.21)*f.a*disc*(.7+2.3*spiral);
    }
    // Integrate out the arm pattern over the last few degrees of
    // inclination. Otherwise crossing the plane mirrors it in one frame.
    vec3 profileEdge=(.63*blue+.49*old)*disc+old*exp(-8.*r);
    flux=mix(profileEdge,flux,rotation.z);
    flux+=vec3(1.,.86,.64)*(core*(late?.72:1.05)+.48*exp(-22.*r));
    flux*=1.+.42*(1.-minor);
    // Near edge-on, a warm dusty lane crosses the round bulge softly.
    float height=q.y+(.14*noise.b+.08*f.r)*rotation.z;
    float band=exp(-sq(height/(.10+.11*fract(39.*seed))))*exp(-1.15*abs(q.x));
    float lens=exp(-9.2*spheroid)*(1.-smoothstep(.48,.76,spheroid));
    flux=flux*rim+old*edge*lens*1.75;
    rim=1.;
    flux*=exp(-edge*band*(2.1+f.b*rotation.z)*vec3(.68,1.02,1.38));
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
    float peak=kind>3.5?.44+.55*fract(56.*seed):.77+.36*fract(56.*seed);
    compact+=central*(.86*tint+.22)*peak;
    c=mix(c,min(compact,vec3(1.)),small);
  }
  float brightness=appearance.y*(1.+small*.29*(1.-appearance.y));
  // Screen blending remains unchanged for small sources. Only nearby,
  // resolved discs attenuate background light, including in dust lanes.
  float mask=kind>1.5&&kind<3.5?(1.-smoothstep(.38,1.06,r))*resolved:0.;
  vec3 colour=c*brightness;
  float headroom=1.-max(colour.r,max(colour.g,colour.b));
  gl_FragColor=vec4(colour,mask*brightness*headroom*.82);
}`;
