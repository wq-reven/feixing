import {galaxyLight} from './galaxy-light.mjs';

// NGC 4565 and the foreground spirals use the same radiative transfer
// through thick stars, a thin disc and a still thinner dusty midplane.
// All knots live in disc coordinates, in units of the displayed radius.
export const needleFS=`
#ifdef SPIRAL
${galaxyLight}
uniform float seed,kind,tile;
uniform float pixels,weight;
#else
uniform sampler2D clouds;
uniform float pixels,dpr,weight;
#endif
uniform vec3 viewer;
varying vec3 surface;
float sq(float x){return x*x;}
#ifndef SPIRAL
// Photographic Hubble palette for NGC 4565: warm ivory-gold boxy bulge
// and soft blue-white outer starlight filtered through warm umber dust.
const vec3 old=vec3(1.06,.89,.68);
const vec3 young=vec3(.74,.86,1.06);
#endif

void main(){
  vec3 ray=normalize(surface-viewer);
  float depth=-dot(viewer,ray);
  vec3 closest=viewer+ray*depth;
  float chord=1.44-dot(closest,closest);
  if(chord<=0.)discard;
  float farT=sqrt(chord),nearT=max(-farT,-depth);
  // Wide vertical slab for edge-on NGC 4565 so faint halo light decays
  // naturally; tighter slab for inclined spirals concentrates samples in disc.
  if(abs(ray.z)>.00001){
#ifdef SPIRAL
    vec2 slab=(vec2(-.17,.17)-closest.z)/ray.z;
#else
    vec2 slab=(vec2(-.28,.28)-closest.z)/ray.z;
#endif
    nearT=max(nearT,min(slab.x,slab.y));
    farT=min(farT,max(slab.x,slab.y));
  }
  float px=max(1.,pixels*dpr);
  float lod=log2(256./px);
  float face=abs(ray.z);
  float detail=smoothstep(32.,175.,px);
#ifdef SPIRAL
  float late=step(2.5,kind);
  float phase=6.283185*seed;
  float spin=seed<.5?-1.:1.;
  float family=fract(seed*17.);
  float optTile=tile>.5?tile:1.+floor(fract(seed*29.7)*3.);
  float rotA=tile>.5?0.:phase;
  float rc=cos(rotA),rs=sin(rotA);
  mat2 optRot=mat2(rc,rs,-rs,rc);
  float optScale=tile>.5?1.:.92+.18*fract(seed*13.7);
  float optFlip=tile>.5?1.:spin;
  float armCount=2.+step(.38,family)+step(.73,family);
  float pitch=(2.5-.65*late)+1.8*fract(seed*56.);
  float bar=smoothstep(.54,.89,fract(seed*45.6))*(1.-.77*smoothstep(.26,.88,family));
  float coreSize=.92+.46*late+.18*family;
  vec2 origin=vec2(seed*3.51,seed*5.77);
  // Harmonious photographic stellar colours (no muddy red vs cold grey split).
  vec3 old=mix(vec3(1.06,.92,.77),vec3(1.12,.81,.56),fract(seed*37.));
  vec3 young=mix(vec3(.56,.76,1.16),vec3(.84,.93,1.08),fract(seed*89.));
#endif
  vec3 light=vec3(0.);
  vec3 transmission=vec3(1.),toCore=vec3(1.);
  if(farT>nearT){
#ifdef SPIRAL
    const int count=16;
    float edgeDust=1.-smoothstep(.16,.52,face);
    float faceGain=mix(.38,.94,smoothstep(.08,.55,face));
    vec3 discShift=tile>.5?vec3(1.):mix(vec3(.90,.96,1.12),vec3(1.12,.96,.84),fract(seed*23.4));
#else
    const int count=20;
#endif
    float dt=(farT-nearT)/float(count);
    // Average the narrow dust profile over a sample and a pixel. Preserve
    // its integrated optical depth even when it is less than a pixel wide.
    float variance=(sq(ray.z*dt)+sq(1./px))*.16667;
    float gasH=sqrt(.00009+variance);
    float starH=sqrt(.00062+variance);
    for(int i=0;i<count;i++){
      float t=nearT+(float(i)+.5)*dt;
      vec3 p=closest+t*ray;
      float r=length(p.xy);
      vec2 uv=p.xy+p.z*vec2(.63,-.95);
#ifdef SPIRAL
      uv+=origin;
#endif
      vec3 cloud=textureLod(clouds,uv*.84+.28,lod-.45).rgb-.5;
#ifdef SPIRAL
      float edge=pow(1.-smoothstep(.34,1.02,r+.055*cloud.g),1.65);
#else
      float edge=pow(1.-smoothstep(.32,1.05,r),1.45);
#endif
      vec2 offset=uv+.030*cloud.gb;
      vec4 fine=textureLod(clouds,offset*3.4+p.z*vec2(-3.5,5.5),lod+1.55);
      vec2 threads=vec2(p.x-.63*p.y,.52*p.y+3.2*p.z);
      vec4 grain=textureLod(clouds,threads*9.5+.24*fine.gb,lod+3.35);
      vec3 gas=.68*cloud+.54*(fine.rgb-.5)+.34*(grain.rgb-.5);
      float flare=smoothstep(.45,1.,r);
      float z=p.z-.026*flare*(p.x-.32*p.y);
      float a=atan(p.y,p.x+.00001);
#ifdef SPIRAL
      float mid=z-.010*gas.r-.007*cloud.g;
      float dust=.0052/gasH*exp(-sq(mid/gasH));
      dust+=.048*exp(-sq((mid+.014*gas.b)/.024));
      float knots=detail*(max(0.,fine.a-.18)+max(0.,grain.a-.22));
      vec3 stars,tau;
      if(hasOptical>.5){
        vec2 op=optRot*(vec2(optFlip*p.x,p.y)*optScale)+(tile>.5?vec2(0.):.022*cloud.gb);
        float olod=log2(450./max(1.,px))-.45;
        vec3 obs=population(op,optTile,olod);
        vec3 obsSmooth=population(op,optTile,olod+2.2);
        float obsLuma=dot(obs,luma);
        float obsSmoothLuma=dot(obsSmooth,luma);
        float obsHot=max(0.,obs.b-obs.r+.045);
        float obsDust=clamp((obsSmoothLuma-obsLuma)*3.2,0.,1.);
        // Let the real Hubble optical brightness drive the 3D stellar disc
        // directly so inter-arm voids stay dark and arms pop with clarity.
        vec3 obsRich=max(vec3(0.),obs+.80*(obs-obsSmooth)*detail+.46*(obs-obsLuma))*discShift;
        float thinH=sqrt(.0009+variance);
        float thickH=sqrt(.0042+.0018*flare+variance);
        float thinProf=exp(-sq(z/thinH))/thinH;
        float thickProf=exp(-sq(z/thickH))/thickH;
        vec3 pink=vec3(1.,.24,.38)*smoothstep(.24,.58,gas.b-.45*gas.r+obsHot*.65);
        stars=(obsRich*(.82*thinProf+.26*thickProf)+old*(.14*obsSmoothLuma*thickProf))*faceGain;
        stars+=(young*(.95*obsHot+.65*knots*obsLuma)+pink*(.42*obsLuma))*thinProf*faceGain;
        stars+=old*bar*3.6*exp(-sq(p.x*4.4)-sq(p.y*13.5)-sq(p.z*22.));
        // Volumetric midplane dust dominates edge-on; face-on views preserve
        // the real photographed dust lanes already baked into obs.
        float lane=mix(.14+.55*obsDust,.28+1.05*obsDust,edgeDust);
        float column=dust*edge*lane*max(.14,.92+1.45*gas.r-.45*gas.g);
        tau=column*dt*vec3(7.2,11.4,16.2)*mix(.18,1.,edgeDust);
      }else{
        float wind=armCount*(a+spin*pitch*log((.14+r)/(.227+.19*bar)))+phase;
        wind+=.78*sin(a+phase+2.6*r)+.25*sin(3.*a+4.7*r)+2.6*gas.g;
        float ridge=.5+.5*cos(wind);
        float arms=(.16+1.55*ridge*ridge)*smoothstep(.08,.22,r);
        float clump=max(.15,.85+.95*gas.g+.65*gas.b);
        float lane=.22+.78*sq(.5+.5*cos(wind-spin*1.18));
        float column=dust*edge*lane*max(.12,.90+1.55*gas.r-.45*gas.g);
        tau=column*dt*vec3(6.8,10.5,14.8);
        float thick=exp(-3.15*r-sq(z/(.068+.020*flare)));
        float thin=exp(-2.65*r-sq(z/(.028+.010*flare)));
        float associations=arms*clump*exp(-1.45*r-sq((z-.008*gas.b)/starH))*.016/starH;
        vec3 baseTint=mix(old,young,smoothstep(.16,.84,r));
        stars=baseTint*(.95*thick+2.25*thin)+young*.85*thin;
        vec3 pink=vec3(1.,.24,.38)*smoothstep(.26,.62,gas.b-.46*gas.r);
        stars*=.78+.14*(1.-late);
        stars+=old*bar*5.2*exp(-sq(p.x*4.2)-sq(p.y*13.)-sq(p.z*20.));
        stars+=associations*(mix(baseTint,young,.55)*(7.2+16.*knots)+pink*6.5);
      }
      vec3 stepLight=exp(-tau*.5);
#else
      float wind=2.*a+10.2*log(.24+r)+.88*sin(a-.31)+1.35*gas.g;
      float ridge=.5+.5*cos(wind);
      float ring=exp(-sq((r-.47+.064*cloud.r)/.28));
      float arms=(.16+.42*ring+.95*ridge*ridge)*smoothstep(.10,.32,r);
      float clump=max(.15,.84+.95*gas.g+.68*gas.b);
      float mid=z-.010*gas.r-.007*cloud.g;
      // Silky translucent umber dust lane: higher blue/green optical depth
      // reddens transmitted bulge light into rich golden-amber brown.
      float dust=.0064/gasH*exp(-sq(mid/gasH));
      dust+=.062*exp(-sq((mid+.016*gas.b)/.026));
      float lane=.5+.5*cos(wind-1.28);
      float column=dust*edge*(.26+.54*ring+.76*lane*lane)*max(.14,.92+1.65*gas.r-.48*gas.g);
      vec3 tau=column*dt*vec3(8.2,13.2,18.6);
      vec3 stepLight=exp(-tau*.5);
      float thick=exp(-3.45*r-sq(z/(.064+.018*flare)));
      float thin=exp(-2.95*r-sq(z/(.026+.009*flare)));
      float associations=arms*clump*exp(-1.75*r-sq((z-.008*gas.b)/starH))*.015/starH;
      float knots=detail*(max(0.,fine.a-.18)+max(0.,grain.a-.22));
      vec3 stars=mix(old,young,smoothstep(.18,.88,r))*(1.35*thick+3.05*thin)+young*1.75*thin;
      vec3 pink=vec3(1.,.24,.36)*smoothstep(.26,.60,gas.b-.50*gas.r);
      stars+=associations*(young*(5.8+13.*knots)+pink*4.2);
#endif
      light+=stars*edge*dt*transmission*stepLight;
      transmission*=stepLight*stepLight;
      toCore*=exp(-tau*clamp(.5-t/dt,0.,1.));
    }
  }

  // Project the thick inner bar into the sightline. Compact exponential
  // decay reaches zero well inside the bounding box so no edge ever shows.
  vec3 shape=vec3(.92,1.22,1.52);
  vec3 u=ray*shape,v=closest*shape;
  vec3 b=v-u*(dot(u,v)/dot(u,u));
  float box=sqrt(max(0.,dot(b,b)-.88*b.z*b.z*dot(b.xy,b.xy)/max(.00001,dot(b,b))));
  float rr=length(closest);
  float bulge=2.25*exp(-10.8*box)+.08*exp(-11.8*rr)+3.2*exp(-84.*rr);
#ifdef SPIRAL
  bulge=(1.45-.68*late)*exp(-11.6*coreSize*box)+.03*exp(-13.5*rr)+2.4*exp(-96.*rr);
#endif
  bulge*=1.-smoothstep(.68,1.06,rr);
  // Warm transmitted bulge light through the dusty foreground midplane.
  light+=old*bulge*(.055+.945*toCore);
  // Subtle near-side filaments along the edge-on skin without harsh noise.
  if(face<.38&&detail>0.&&farT>nearT){
    vec3 front=closest+ray*nearT*.84;
    vec2 skin=vec2(front.x-.71*front.y,front.z+.14*front.y);
    vec4 fine=textureLod(clouds,skin*3.4,lod+1.45);
    vec4 grain=textureLod(clouds,skin*10.2+.14*fine.gb,lod+2.95);
    float fade=detail*(1.-smoothstep(.08,.38,face))*exp(-sq(closest.z/.095))*(1.-smoothstep(.64,1.04,rr));
    float dust=clamp(1.-transmission.g,0.,1.);
    float knots=max(0.,grain.a-.20)+max(0.,fine.a-.23);
    light*=max(.42,1.+fade*((fine.g+grain.b-1.)*(.34+.62*dust)+.42*knots));
    light+=young*fade*exp(-2.6*rr)*(.07+.15*dust)*knots;
  }
  // Resolved mid-plane optical structure and delicate star-forming clumps.
  if(face>.045){
    vec2 plane=closest.xy-ray.xy*closest.z/ray.z;
    float r=length(plane);
    if(r<1.08){
      float level=lod-.65-.5*log2(face);
      vec4 knots=textureLod(clouds,plane*.67+.13,level);
      vec4 fine=textureLod(clouds,plane*2.9,level+1.95);
      float textureWeight=detail*smoothstep(.045,.24,face)*(1.-smoothstep(.66,1.06,r));
      float speck=max(0.,knots.a-.20)+max(0.,fine.a-.24);
      float patches=(knots.g-.5)*.48+(fine.b-.5)*.38;
#ifdef SPIRAL
      if(hasOptical>.5){
        vec2 op=optRot*(vec2(optFlip*plane.x,plane.y)*optScale);
        float olod=log2(450./max(1.,px*sqrt(max(.18,face))))-.52;
        vec3 hi=population(op,optTile,olod);
        vec3 lo=population(op,optTile,olod+2.2);
        vec3 detailMap=hi-lo;
        vec4 f=filaments(plane,spin*1.25,px*sqrt(max(.17,face)),seed);
        float hiLuma=dot(hi,luma);
        light*=exp(clamp(detailMap*2.6+vec3(.24,.20,.16)*f.g-vec3(.12,.18,.24)*max(0.,f.r),vec3(-1.1),vec3(1.05))*textureWeight);
        light+=mix(young,hi*1.55+.15,.65)*textureWeight*(.32*f.a+1.65*speck)*hiLuma*sqrt(transmission);
      }else{
        vec4 f=filaments(plane,spin*1.35,px*sqrt(max(.17,face)),seed);
        float arm=armCount*(atan(plane.y,plane.x+.00001)+spin*pitch*log((.14+r)/(.227+.19*bar)))+phase;
        arm+=.74*sin(atan(plane.y,plane.x+.00001)+phase+2.6*r)+2.3*f.g;
        float hot=pow(.5+.5*cos(arm),2.)*smoothstep(.06,.22,r)*exp(-1.63*r);
        vec3 clusters=young*(.21+1.3*f.a)+vec3(1.12,.22,.34)*smoothstep(.18,.50,f.b-.45*f.r);
        light*=exp(textureWeight*clamp(.85*f.g+.48*f.b-.65*f.r,-1.2,.85));
        light+=clusters*hot*textureWeight*(.45+2.6*speck)*sqrt(transmission);
      }
      light*=max(.62,1.+textureWeight*(patches+.45*speck));
#else
      light*=max(.58,1.+textureWeight*(patches+.52*speck));
      light+=young*(.16+knots.g*.7)*textureWeight*speck*exp(-2.2*r)*sqrt(transmission);
#endif
    }
  }
  vec3 c=1.-exp(-1.22*light);
#ifdef SPIRAL
  c=1.-exp(-1.42*light);
#endif
  // Keep outer opacity smooth and zero-clipped inside the bounding sphere
  // without slicing inclined discs along closest.z.
  float outerFade=1.-smoothstep(.76,1.12,rr);
  c*=outerFade;
  float lumaOut=max(c.r,max(c.g,c.b));
#ifdef SPIRAL
  float dustMask=1.-smoothstep(.16,.46,face);
  float dustAlpha=smoothstep(.04,.45,1.-transmission.g)*outerFade*dustMask*smoothstep(.015,.14,lumaOut+.08*(1.-smoothstep(.42,.92,rr)));
#else
  float dustAlpha=smoothstep(.03,.42,1.-transmission.g)*outerFade*smoothstep(.015,.12,lumaOut+.08*(1.-smoothstep(.45,.95,rr)));
#endif
  float alpha=max(lumaOut,dustAlpha*.85);
  gl_FragColor=weight*vec4(c,alpha);
}
`;
