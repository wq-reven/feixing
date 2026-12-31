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
const vec3 old=vec3(1.01,.84,.65);
const vec3 young=vec3(.61,.82,1.07);
#endif

void main(){
  vec3 ray=normalize(surface-viewer);
  float depth=-dot(viewer,ray);
  vec3 closest=viewer+ray*depth;
  float chord=1.44-dot(closest,closest);
  if(chord<=0.)discard;
  float farT=sqrt(chord),nearT=max(-farT,-depth);
  // Restrict the integration to the emitting layer. The boxy central
  // component extends well above and below this slab and is added below.
  if(abs(ray.z)>.00001){
    vec2 slab=(vec2(-.175,.175)-closest.z)/ray.z;
    nearT=max(nearT,min(slab.x,slab.y));
    farT=min(farT,max(slab.x,slab.y));
  }
  float px=max(1.,pixels*dpr);
  float lod=log2(256./px);
  float face=abs(ray.z);
  float detail=smoothstep(36.,175.,px);
#ifdef SPIRAL
  float late=step(2.5,kind);
  float phase=6.283185*seed;
  float spin=seed<.5?-1.:1.;
  float family=fract(seed*17.);
  float armCount=2.+step(.38,family)+step(.73,family);
  float pitch=(2.6-.69*late)+1.9*fract(seed*56.);
  float bar=smoothstep(.54,.89,fract(seed*45.6))*(1.-.77*smoothstep(.26,.88,family));
  float coreSize=.92+.48*late+.20*family;
  vec2 origin=vec2(seed*3.51,seed*5.77);
  vec3 old=mix(vec3(1.04,.91,.79),vec3(1.2,.69,.39),fract(seed*37.));
  vec3 young=mix(vec3(.29,.53,1.24),vec3(.78,.91,1.12),fract(seed*89.));
#endif
  vec3 light=vec3(0.);
  vec3 transmission=vec3(1.),toCore=vec3(1.);
  if(farT>nearT){
#ifdef SPIRAL
    const int count=12;
#else
    const int count=20;
#endif
    float dt=(farT-nearT)/float(count);
    // Average the narrow dust profile over a sample and a pixel. Preserve
    // its integrated optical depth even when it is less than a pixel wide.
    float variance=(sq(ray.z*dt)+sq(1./px))*.16667;
    float gasH=sqrt(.000055+variance);
    float starH=sqrt(.00046+variance);
    for(int i=0;i<count;i++){
      float t=nearT+(float(i)+.5)*dt;
      vec3 p=closest+t*ray;
      float r=length(p.xy);
      float edge=1.-smoothstep(.74,1.13,r);
      vec2 uv=p.xy+p.z*vec2(.63,-.95);
#ifdef SPIRAL
      uv+=origin;
#endif
      vec3 cloud=textureLod(clouds,uv*.84+.28,lod-.45).rgb-.5;
      vec2 offset=uv+.033*cloud.gb;
      vec4 fine=textureLod(clouds,offset*3.6+p.z*vec2(-4.,6.),lod+1.53);
      vec2 threads=vec2(p.x-.63*p.y,.52*p.y+3.4*p.z);
      vec4 grain=textureLod(clouds,threads*10.7+.28*fine.gb,lod+3.27);
      vec3 gas=.75*cloud+.77*(fine.rgb-.5)+.62*(grain.rgb-.5);
      float flare=smoothstep(.49,1.,r);
      float z=p.z-.029*flare*(p.x-.32*p.y);
      // A broad, broken star-forming annulus around the inner bar.
      // The old disc continues through the gaps between associations.
      float a=atan(p.y,p.x+.00001);
#ifdef SPIRAL
      float wind=armCount*(a+spin*pitch*log((.14+r)/(.227+.19*bar)))+phase;
      wind+=.74*sin(a+phase+2.6*r)+.22*sin(3.*a+4.7*r)+2.34*gas.g;
      float ridge=.5+.5*cos(wind);
      float branches=.5+.5*cos(wind+a+.68*spin*pitch*log(.14+r)+4.*gas.b);
      ridge=mix(ridge,branches,smoothstep(.18,.8,r)*family*.68);
      float ring=exp(-sq((r-.39-.15*family+.067*cloud.r)/.29));
      float arms=(.12+.20*ring+2.19*ridge*ridge)*smoothstep(.08,.16+.16*bar,r);
#else
      float wind=2.*a+10.6*log(.24+r)+.88*sin(a-.31)+1.44*gas.g;
      float ridge=.5+.5*cos(wind);
      float ring=exp(-sq((r-.47+.064*cloud.r)/.26));
      float arms=(.12+.44*ring+1.21*ridge*ridge)*smoothstep(.10,.32,r);
#endif
      float clump=max(.04,.78+1.34*gas.g+.94*gas.b);
      float mid=z-.012*gas.r-.008*cloud.g;
      float dust=.00742/gasH*exp(-sq(mid/gasH));
      dust+=.073*exp(-sq((mid+.017*gas.b)/.023));
      float lane=.5+.5*cos(wind-1.28);
#ifdef SPIRAL
      lane=.5+.5*cos(wind-spin*1.18);
#endif
      float column=dust*edge*(.21+.58*ring+.92*lane*lane)*max(.04,.95+2.45*gas.r-.68*gas.g);
      vec3 tau=column*dt*vec3(15.,20.,24.);
      vec3 stepLight=exp(-tau*.5);
      float thick=exp(-3.15*r-sq(z/(.074+.026*flare)));
      float thin=exp(-2.54*r-sq(z/(.033+.012*flare)));
      float associations=arms*clump*exp(-1.57*r-sq((z-.009*gas.b)/starH))*.019/starH;
      float knots=detail*(max(0.,fine.a-.15)+max(0.,grain.a-.18));
      vec3 stars=mix(old,young,smoothstep(.19,.86,r))*(1.23*thick+3.05*thin)+young*2.52*thin;
      vec3 pink=vec3(1.,.15,.28)*smoothstep(.23,.56,gas.b-.54*gas.r);
#ifdef SPIRAL
      stars*=.74+.15*(1.-late);
      stars+=old*bar*9.5*exp(-sq(p.x*4.)-sq(p.y*15.)-sq(p.z*22.));
      stars+=associations*(young*(12.5+34.*knots)+pink*11.);
#else
      stars+=associations*(young*(8.8+24.*knots)+pink*6.);
#endif
      light+=stars*edge*dt*transmission*stepLight;
      transmission*=stepLight*stepLight;
      toCore*=exp(-tau*clamp(.5-t/dt,0.,1.));
    }
  }

  // Project the thick inner bar into the sightline. The shorter vertical
  // axis makes a boxy bulge in profile, rounder in a view from above.
  vec3 shape=vec3(.93,1.21,1.49);
  vec3 u=ray*shape,v=closest*shape;
  vec3 b=v-u*(dot(u,v)/dot(u,u));
  float box=sqrt(max(0.,dot(b,b)-.91*b.z*b.z*dot(b.xy,b.xy)/max(.00001,dot(b,b))));
  float rr=length(closest);
  float bulge=2.29*exp(-11.3*box)+.18*exp(-5.7*rr)+3.5*exp(-88.*rr);
#ifdef SPIRAL
  bulge=(2.27-.98*late)*exp(-11.3*coreSize*box)+.11*exp(-5.7*rr)+3.8*exp(-96.*rr);
#endif
  bulge*=1.-smoothstep(.26,.45,rr);
  light+=old*bulge*(.085+.915*toCore);
  // Near-side filaments on the curved, flaring skin of the disc remain
  // visible along the plane, where a mid-plane lookup would collapse.
  if(face<.38&&detail>0.&&farT>nearT){
    vec3 front=closest+ray*nearT*.84;
    vec2 skin=vec2(front.x-.71*front.y,front.z+.14*front.y);
    vec4 fine=textureLod(clouds,skin*3.6,lod+1.40);
    vec4 grain=textureLod(clouds,skin*11.4+.14*fine.gb,lod+2.8);
    float fade=detail*(1.-smoothstep(.08,.38,face))*exp(-sq(closest.z/.113))*(1.-smoothstep(.74,1.07,rr));
    float dust=clamp(1.-transmission.g,0.,1.);
    float knots=max(0.,grain.a-.17)+max(0.,fine.a-.21);
    light*=max(.25,1.+fade*((fine.g+grain.b-1.)*(.54+1.14*dust)+.77*knots));
    light+=young*fade*exp(-2.4*rr)*(.11+.25*dust)*knots;
  }
  // A thin population of individually resolved star-forming knots. Their
  // locations live on the disc and are filtered away towards grazing views.
  if(face>.045){
    vec2 plane=closest.xy-ray.xy*closest.z/ray.z;
    float r=length(plane);
    if(r<1.07){
      float level=lod-.75-.5*log2(face);
      vec4 knots=textureLod(clouds,plane*.67+.13,level);
      vec4 fine=textureLod(clouds,plane*2.9,level+1.95);
      float textureWeight=detail*smoothstep(.045,.24,face)*(1.-smoothstep(.79,1.07,r));
      float speck=max(0.,knots.a-.17)+max(0.,fine.a-.22);
      float patches=(knots.g-.5)*.65+(fine.b-.5)*.52;
#ifdef SPIRAL
      vec4 f=filaments(plane,spin*1.49,px*sqrt(max(.17,face)),seed);
      float arm=armCount*(atan(plane.y,plane.x+.00001)+spin*pitch*log((.14+r)/(.227+.19*bar)))+phase;
      arm+=.74*sin(atan(plane.y,plane.x+.00001)+phase+2.6*r)+2.3*f.g;
      float hot=pow(.5+.5*cos(arm),2.)*smoothstep(.06,.22,r)*exp(-1.63*r);
      float dark=pow(.5+.5*cos(arm-spin*1.18),3.)*max(.0,.52+2.4*f.r-.58*f.g);
      vec3 clusters=young*(.21+1.7*f.a)+vec3(1.18,.14,.27)*smoothstep(.14,.46,f.b-.45*f.r);
      light*=exp(textureWeight*clamp(1.13*f.g+.63*f.b-.89*f.r-vec3(.5,.83,1.02)*dark,vec3(-1.6),vec3(.95)));
      light+=clusters*hot*textureWeight*(.54+3.8*speck)*sqrt(transmission);
      if(tile>.5&&hasOptical>.5){
        vec3 detailMap=population(plane,tile,level+.4)-population(plane,tile,level+2.6);
        light*=exp(clamp(detailMap*2.6,vec3(-1.4),vec3(1.1))*textureWeight);
      }
#endif
      light*=max(.52,1.+textureWeight*(patches+.73*speck));
      light+=young*(.22+knots.g)*textureWeight*speck*exp(-2.*r)*sqrt(transmission);
    }
  }
  vec3 c=1.-exp(-1.27*light);
#ifdef SPIRAL
  c=1.-exp(-1.69*light);
#endif
  float alpha=max(max(c.r,c.g),max(c.b,1.-transmission.g));
  gl_FragColor=weight*vec4(c,alpha);
}
`;
