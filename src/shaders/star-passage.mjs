// Real 3D positions in light years. Each quad bounds the optical footprint,
// not a physical stellar disc. A wide halo can cross the frame edge before
// the centre of the source comes into view.
export const stellarVS=`
attribute vec3 stellarPosition;
attribute vec4 glow;
uniform float span,unitLy,dpr,opacity,exposureTime,inbound;
uniform vec2 screen;
uniform mat4 previousClip;
varying vec2 pixel,trail;
varying vec3 tint;
varying float sigma,diameter,glare;

void main(){
  vec4 world=vec4(stellarPosition,1.);
  vec4 eye=modelViewMatrix*world;
  vec4 clip=projectionMatrix*eye;
  float depth=-eye.z/unitLy;
  float z=depth/span;
  #ifdef CATALOG
    // When locked onto Proxima the star stays resolved by the optical
    // halo until the three simulated stellar sources can take its place.
    if(gl_InstanceID==0&&inbound>0.&&depth>0.)z=max(z,.032*smoothstep(0.,.22,inbound));
  #endif
  // Only taper right at the eye plane. The old cutoff lost most of
  // the flux precisely when the projected speed was greatest.
  if(z<.001||z>6.||any(greaterThan(abs(clip.xy),vec2(clip.w*1.42)))){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  float range=length(eye.xyz/unitLy);
  float relative=range/span;
  float r=length(stellarPosition);
  float power=glow.a;
  float flux=opacity*smoothstep(.001,.032,z)*(1.-smoothstep(1.75,6.,z));
  float width;
  #ifdef CATALOG
    float sparse=1.-smoothstep(18.,69.,span);
    // Feather the edge of the 85 pc sample in heliocentric distance.
    flux*=1.-smoothstep(76.,277.,r);
    flux*=1.-smoothstep(4.,34.,span/max(1.,r));
    width=2.7+power*6.2+sparse*power*15.;
    flux*=.34+.94*power+.54*sparse;
    // Compress the inverse-square response for a screen. The exposure
    // adapts to the field, but the near-star core uses actual eye distance.
    float reference=min(42.,span*.84);
    float response=pow((reference+1.)/(range+1.),.47);
    flux*=clamp(response,.53,2.15);
    float passing=(1.-smoothstep(.09,.54,relative))*smoothstep(12.,58.,span);
    glare=(1.-smoothstep(.045,.75,relative))*(.39+.61*power)/(1.+range*.105);
    glare+=passing*(.24+.47*power*power);
    flux*=1.+passing*(1.31+1.55*power);
    // Adapt the exposure to the target as it starts resolving.
    if(gl_InstanceID!=0&&inbound>0.){
      float focus=smoothstep(.055,.33,inbound);
      glare*=1.-.93*focus;
      flux*=1.-.73*focus;
    }
  #elif defined(FLYBY)
    // Mostly fine glints, with an occasional bright and wider halo.
    float closeLight=1.-smoothstep(.025,.18,relative);
    flux*=(.45+1.16*power)*(.88+.56*closeLight);
    glare=(.022+.22*power*power)*(.58+.42*closeLight);
    width=5.9+power*6.8;
  #elif defined(PASSAGE)
    // Expose just the moving foreground. The HYG layer and integrated
    // arm light remain responsible for the background in this range.
    float nearby=1.-smoothstep(.065,.52,relative);
    flux*=nearby*(.49+.96*power);
    glare=nearby*nearby*(.19+.78*power);
    flux*=1.+glare*2.25;
    width=3.4+power*7.4;
  #else
    float distant=smoothstep(6500.,80000.,span);
    flux*=smoothstep(.015,.23,r/span)*(1.-smoothstep(2.8,5.,r/span));
    flux*=.46+.52*power;
    width=2.4+power*(7.-3.*distant);
    // Only the near subset of the statistical stellar populations has
    // resolved glare. Preserve the broad, integrated light of the arms.
    float foreground=(1.-smoothstep(.07,.55,relative))*(1.-smoothstep(1150.,6200.,span));
    glare=foreground*(.075+.97*power);
    flux*=1.+foreground*.78+glare*4.7;
  #endif
  if(flux<.003){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  float small=mix(.72,1.,smoothstep(320.,760.,min(screen.x,screen.y)));
  diameter=width+glare*(37.+40.*power)*small;
  sigma=max(max(.45,.445/dpr),width*.069)+glare*(1.08+1.87*power)*small;
  tint=glow.rgb*flux;

  // Reproject the very same star through the previous lens. Expose a
  // fraction of its travel and bound it for fast scrubs and slow frames.
  trail=vec2(0.);
  if(exposureTime>0.&&relative<1.15){
    vec4 old=previousClip*world;
    if(old.w>0.){
      vec2 shift=(old.xy/old.w-clip.xy/clip.w)*.5*screen*exposureTime;
      shift*=1.-smoothstep(.24,1.15,relative);
      float len=length(shift);
      float limit=small*(8.+13.*glare);
      #ifdef FLYBY
        limit=small*(15.+12.*power);
      #endif
      trail=shift*(limit/(limit+len));
    }
  }
  pixel=position.xy*(diameter+abs(trail))+.5*trail;
  clip.xy+=pixel*2./screen*clip.w;
  gl_Position=clip;
}`;

export const stellarFS=`
varying vec2 pixel,trail;
varying vec3 tint;
varying float sigma,diameter,glare;
void main(){
  float d2=dot(pixel,pixel);
  float t2=dot(trail,trail);
  float u=clamp(dot(pixel,trail)/max(.0001,t2),0.,1.);
  vec2 radial=pixel-u*trail;
  float perp2=dot(radial,radial);
  float falloff=.5/(sigma*sigma);
  float source=exp(-d2*falloff);
  float smear=exp(-perp2*falloff)*(1.-.67*u);
  float motion=t2/(t2+sigma*sigma*2.5);
  #ifdef FLYBY
    // Keep a bright head on short, tapered trails. At rest this reduces
    // to the same sharp point source, with no screen-space drift.
    float core=source*(1.-.36*motion)+smear*motion*.48;
  #else
    // Conserve the visual weight of the spot as the short exposure stretches.
    float core=mix(source,smear,.82*motion)/(1.+.16*sqrt(t2)/sigma);
  #endif
  float halo=(.115+glare*.085)*exp(-19.*d2/(diameter*diameter));
  float radius=perp2/(diameter*diameter);
  vec3 light=tint*(core+halo);
  if(glare>.015){
    float pupil=sqrt(d2)/diameter;
    float haze=glare*(.088*exp(-8.*pupil)+.27*exp(-22.*pupil));
    // A hot, nearly white core inside a halo of the source's own colour.
    light+=tint*haze+vec3(1.,.97,.94)*glare*core*.82*min(1.,tint.g*1.7);
  }
  gl_FragColor=vec4(light*(1.-smoothstep(.18,.25,radius)),1.);
}`;
