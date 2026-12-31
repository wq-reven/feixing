import {earthLight} from './earth.mjs';
import {satelliteShadows} from './eclipse.mjs';
import {ringProfile} from './ring-density.mjs';

// The same GPU texture array supplies Earth, Mars and lunar close-ups.
export const surfaceImagery=`
uniform bool surfaceEnabled;
uniform highp sampler2DArray surfaceLayers;
uniform sampler2D surfaceTable;
#if defined(EARTH) || defined(LUNAR_GLOBE)
uniform bool onlineEnabled;
uniform highp sampler2D onlineTable;
#ifdef LUNAR_GLOBE
const float polar=1.;
float lunarPhoto=0.;
#else
uniform float polar;
#endif
// Intersect the actual viewing ray with the ellipsoid at high zoom so
// geographic features stay attached to picked coordinates across triangles.
vec2 groundUV(vec2 approx){
  vec3 invAxes=vec3(1.,1./polar,1.);
  vec3 q=p*invAxes,dir=normalize((eye-p)*invAxes);
  float t=dot(q,dir),gap=1.-dot(q,q);
  q+=dir*(gap/max(.0001,t+sqrt(max(0.,t*t+gap))));
  vec2 uv=vec2(atan(q.z,-q.x)*.159154943091895,atan(q.y,length(q.xz))*.318309886183791+.5);
  uv.x+=round(approx.x-uv.x);
  return uv;
}
void onlineLevel(inout vec4 result,vec2 merc,float density,float cols,int row){
  if(result.a>=.9999||density<=cols*160.)return;
  #ifdef LUNAR_GLOBE
    const float side=256.;
    vec2 grid=merc*vec2(2.*cols,cols);
  #else
    const float side=512.;
    vec2 grid=merc*cols;
  #endif
  vec2 cell=floor(grid);
  ivec2 address=ivec2(mod(cell,16.))+ivec2(0,row);
  vec4 page=texelFetch(onlineTable,address,0);
  if(page.x<1.||page.z!=cell.y*4096.+cell.x)return;
  vec2 xy=fract(grid);
  float opacity=page.y;
  // Feather into the fallback only at a missing or still loading edge.
  if(page.w<65535.){
    vec2 edges=vec2(floor(page.w/256.),mod(page.w,256.));
    vec2 fade=mix(floor(edges/16.),mod(edges,16.),step(.5,xy))/15.;
    vec2 weight=mix(fade,vec2(1.),smoothstep(vec2(0.),vec2(.044),min(xy,1.-xy)));
    opacity=min(opacity,min(weight.x,weight.y));
  }
  vec2 coord=clamp(xy*side,vec2(.5),vec2(side-.5))/516.;
  vec4 c=textureLod(surfaceLayers,vec3(coord,page.x-1.),0.);
  result+=vec4(c.rgb,1.)*((1.-result.a)*opacity*c.a*smoothstep(cols*160.,cols*325.,density));
}
#endif

#ifdef EARTH
vec2 nightDetail=vec2(0.);
bool needLights=false;
#endif
// Composite from the finest available layer down. In a fully resolved
// region a fragment only reads one page and one image.
void terrainLevel(inout vec4 result,vec2 uv,vec2 grid,int row,float density) {
  float blend=smoothstep(grid.x*150.,grid.x*310.,density);
  bool ready=result.a>=.9999;
  #ifdef EARTH
    ready=ready&&(!needLights||nightDetail.y>=.9999||grid.x<16.);
  #endif
  if(blend<=0.||ready)return;
  vec2 p=vec2(fract(uv.x),clamp(uv.y,0.,.9999999))*grid;
  vec4 page=texelFetch(surfaceTable,ivec2(floor(p))+ivec2(0,row),0);
  if(page.r==0.)return;
  vec2 local=fract(p);
  if(min(page.b,page.a)<1.){
    vec2 edges=round(page.ba*255.);
    vec2 fade=mix(floor(edges/16.),mod(edges,16.),step(.5,local))/15.;
    vec2 nearEdge=min(local,1.-local);
    vec2 weight=mix(fade,vec2(1.),smoothstep(vec2(0.),vec2(.075),nearEdge));
    page.g=min(page.g,min(weight.x,weight.y));
  }
  vec2 coord=(2.+local*512.)/516.;
  float slot=round(page.r*255.);
  #ifdef EARTH
    float lightStage=floor(slot/64.);
    slot-=64.*lightStage;
  #endif
  vec4 tile=textureLod(surfaceLayers,vec3(coord,slot-1.),0.);
  result+=vec4(tile.rgb,1.)*((1.-result.a)*blend*page.g);
  #ifdef EARTH
    nightDetail+=vec2(tile.a,1.)*((1.-nightDetail.y)*blend*page.g*lightStage/3.);
  #endif
}
vec3 terrain(vec3 base,vec2 uv) {
  // Measure the pixel footprint before wrapping the longitude. Use lower
  // resolution on the limb and near poles where many texels share a pixel.
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  vec2 span=vec2(length(vec2(dx.x,dy.x)),.5*length(vec2(dx.y,dy.y)));
  float footprint=max(span.x,span.y);
  float density=1./max(footprint,.00001);
  vec4 result=vec4(0.);
  #ifdef LUNAR_GLOBE
    if(onlineEnabled){
      vec2 geo=vec2(fract(uv.x),clamp(uv.y,0.,.9999999));
      onlineLevel(result,geo,density,256.,32);
      onlineLevel(result,geo,density,128.,16);
      onlineLevel(result,geo,density,64.,0);
      lunarPhoto=result.a;
    }
  #endif
  #ifdef EARTH
    needLights=dot(n,sunward)<.01;
    float latitude=(uv.y-.5)*3.14159265359;
    if(onlineEnabled&&abs(latitude)<1.48442){
      vec2 merc=vec2(fract(uv.x),.5+asinh(tan(latitude))*.159154943091895);
      float d=1./max(.0000001,max(span.x,span.y/cos(latitude)));
      onlineLevel(result,merc,d,4096.,48);
      onlineLevel(result,merc,d,2048.,32);
      onlineLevel(result,merc,d,1024.,16);
      onlineLevel(result,merc,d,512.,0);
    }
    terrainLevel(result,uv,vec2(160.,80.),68,density);
    terrainLevel(result,uv,vec2(80.,40.),28,density);
  #endif
  terrainLevel(result,uv,vec2(32.,16.),12,density);
  terrainLevel(result,uv,vec2(16.,8.),4,density);
  terrainLevel(result,uv,vec2(8.,4.),0,density);
  return result.rgb+base*(1.-result.a);
}
`;

// Lighting is evaluated in the body's unspun equatorial frame. UVs move
// with the surface, so the night texture and daylight coastline stay locked.
export const planetSurface=`
uniform float screenRadius,spinStep,passLight;
uniform vec3 moonLight;
#ifndef EARTH
uniform float backscatter;
#endif
${satelliteShadows}
#if defined(EARTH) || defined(MARS)
${surfaceImagery}
#endif
// When one display frame spans a substantial fraction of a rotation,
// integrate the moving texture, without changing its underlying phase.
vec3 rotatingSample(sampler2D source,vec2 coords,float bias) {
  vec3 detail=texture2D(source,coords,bias).rgb;
  if(spinStep<.075)return detail;
  vec3 sum=vec3(0.);
  float arc=min(spinStep,1.);
  vec2 center=vec2(mix(coords.x,0.,smoothstep(.5,1.,arc)),coords.y);
  for(int i=0;i<12;i++){
    float off=(float(i)+.5)/12.-.5;
    sum+=textureLod(source,center+vec2(arc*off,0.),3.+2.*arc).rgb;
  }
  return mix(detail,sum/12.,smoothstep(.075,.45,spinStep));
}
#ifdef EARTH
${earthLight}
#endif
#ifdef SATURN
uniform sampler2D ringmap;
${ringProfile}
#endif
#ifdef JUPITER
uniform float stormPhase;
uniform bool stormStudy;
uniform vec2 stormCentre;
// Differential zonal winds wrap continuously at the map seam. Advect the
// photographed oval in its own frame, independently of the adjacent jets.
vec2 jupiterFlow(vec2 uv,float lat,out vec3 storm){
  vec2 size=vec2(.034,.039);
  vec2 local=vec2(fract(uv.x-stormCentre.x+.5)-.5,uv.y-stormCentre.y)/size;
  float r=length(local);
  float mask=1.-smoothstep(.55,1.45,r);
  float jet=sin(75.*lat+1.2*sin(lat*24.))+.39*sin(218.*lat);
  float time=stormPhase;
  float eddy=sin(uv.x*43.9823+lat*94.+time*3.)*sin(lat*230.-time*2.);
  vec2 shift=vec2(.011*jet*sin(time*2.+lat*22.)+.003*eddy,.0016*eddy);
  float a=-time+.29*sin(time*2.-r*6.);
  vec2 v=mat2(cos(a),sin(a),-sin(a),cos(a))*local;
  float swirl=sin(atan(v.y,v.x)*3.+r*15.+.52*sin(r*31.-time*2.));
  vec2 turn=v*(1.+.055*swirl);
  storm=vec3(1.-smoothstep(.48,.83,r),swirl,exp(-15.*abs(r-.79)));
  // Rotate only the storm core. The boundary stretches tangentially.
  vec2 core=turn-local;
  vec2 shear=vec2(-local.y,local.x)*(.34*sin(a+r*3.)+.08*swirl);
  return uv+shift*(1.-mask)+size*mask*mix(core,shear,smoothstep(.26,.65,r));
}
#endif
#ifdef MOON
uniform sampler2D lunarSlope;
#endif
#if defined(VENUS) || defined(JUPITER) || defined(SATURN) || defined(URANUS) || defined(NEPTUNE)
uniform sampler2D granules;
// Shear a shared greyscale field along latitude. Integer longitude
// frequencies join at the map seam. Soft, large clouds bend the much
// thinner filaments and leave breaks in the high cloud deck.
vec3 cloudBands(vec3 base,vec2 uv,float strength){
  if(strength<=0.)return base;
  float a=uv.x*6.2831853,y=uv.y-.5;
  float t=.044*clockSec;
  float wave=sin(a*3.+y*36.+t)+.45*sin(a*9.-y*74.-t);
  float field=textureLod(granules,vec2(uv.x+.004*sin(t),.5+y*.85),2.4).r-.535;
  float k=y+.0019*wave+.013*field;
  float jet=sin(97.*k+.91*sin(29.*k))+.33*sin(212.*k);
  float crosswind=.53+.127*sin(a+t*.27)+.062*cos(a*3.-21.*k)+.046*jet;
  float roll=texture2D(granules,vec2(4.1*k+.018*jet,crosswind),-.3).r-.53;
  float wind=texture2D(granules,vec2(11.*k+.023*roll,crosswind+.026*field+.004*wave),-.25).r-.53;
  float crest=texture2D(granules,vec2(uv.x*2.+.044*jet+.006*sin(t*1.7),.5+k*.87),-.35).r;
  float stream=.60*roll+.40*wind;
  float white=smoothstep(.59,.83,crest+.23*roll);
  float envelope=strength*(1.-smoothstep(.31,.48,abs(y)));
  #ifdef VENUS
    float layer=texture2D(granules,vec2(uv.x+.12*k+.014*wave,.5+y*.85+.041*field)).r-.53;
    base+=envelope*vec3(.62,.83,1.)*(.258*layer+.158*stream+.108*field+.047*white);
  #elif defined(JUPITER)
    float trail=smoothstep(.045,.26,base.r-base.b);
    base*=1.+envelope*(.17*stream+.062*(crest-.53)+.059*field);
    base+=envelope*vec3(.83,.895,1.)*(.033+.042*trail)*white;
    if(passLight>0.){
      // Short wisps follow local shear, avoiding uniform stripes over
      // the photographed belts. Let the mip chain filter them on exit.
      float fold=.022*stream+.004*wave+.008*jet;
      vec2 filament=vec2(uv.x*3.+.047*jet, .48+2.6*k+fold);
      filament.y=.5+.42*sin((filament.y-.48)*3.8);
      float curl=texture2D(granules,filament,-.14).r-.535;
      float wisps=texture2D(granules,vec2(uv.x*6.+.18*curl+.21*jet,
        .5+.4*sin(32.*k+fold*4.+.18*curl)),.12).g-.535;
      base+=envelope*(.55+.45*trail)*vec3(.83,.90,1.)*(.115*curl+.073*wisps+.081*stream);
    }
  #elif defined(SATURN)
    float stripe=sin(k*246.+.72*jet+.45*field);
    base+=envelope*vec3(.79,.85,.99)*(.121*stream+.024*jet+.009*stripe+.042*white);
  #else
    float streak=smoothstep(.065,.27,roll+.23*wind)*smoothstep(.38,.68,crest+.45*field);
    #ifdef NEPTUNE
      float activeBelt=smoothstep(.23,.91,sin(55.*k+1.3*sin(y*21.)));
      base+=envelope*(vec3(.57,.78,.93)*(.164*stream+.029*jet)+
            vec3(.71,.74,.69)*(.048*white+streak*(.086+.32*activeBelt)));
    #else
      base+=envelope*vec3(.88,.94,1.)*(.072*stream+.014*jet+.08*streak+.022*white);
    #endif
  #endif
  return base;
}
#endif
vec3 softPeak(vec3 rgb) {
  rgb=max(vec3(0.),rgb);
  return min(rgb,vec3(.795))+.205*(1.-exp(-max(vec3(0.),rgb-.795)*4.878));
}
void main(){
  vec3 N=normalize(n), V=normalize(eye-p), L=sunward;
  vec3 T=normalize(vec3(N.z,0.,-N.x)+vec3(1e-7,0.,0.));
  vec3 B=cross(N,T);
  float mu=clamp(dot(N,V),0.,1.),sun=dot(N,L);
  float rim=1.-mu,phase=dot(V,L);
  float overview=1.-smoothstep(25.,140.,screenRadius);
  float passing=passLight*(1.-overview)*(1.-smoothstep(.015,.078,abs(spinStep)));
  vec2 uv=vec2(st.x-spin, st.y);
  #ifdef EARTH
    if(screenRadius>4000.)uv=groundUV(st)-vec2(spin,0.);
  #endif
  float latitude=uv.y-.5;
  float time=clockSec;
  #ifdef JUPITER
    vec3 storm;
    uv=jupiterFlow(uv,latitude,storm);
  #elif defined(SATURN)
    // Adjacent atmospheric jets have slightly different longitudinal drift.
    float jet=sin(latitude*86.+sin(latitude*29.)*.64);
    float bands=sin(latitude*217.)*.19+jet;
    uv.x+=.0029*bands*sin(time*.061)+.0018*sin(latitude*153.+.075*time);
  #elif defined(VENUS)
    uv.x-=time*.0019;
  #endif
  vec3 tex=rotatingSample(albedo,uv,-.46);
  #if defined(EARTH) || defined(MARS)
    if(surfaceEnabled)tex=terrain(tex,uv);
  #endif
  #ifdef EARTH
    gl_FragColor=vec4(softPeak(earthShade(uv,tex,N,V,T,B)),1.);
    return;
  #endif
  vec3 base=max(vec3(.006),(tex-.45)*contrast+.45)*tone;
  float terminator=smoothstep(-.069,.094,sun);
  float light=pow(max(0.,(sun+.052)/1.052),.56)*terminator;
  float ambient=.037+.044*mu+overview*(.066+.152*mu);
  float discardHaze=0.;
  #if defined(MERCURY) || defined(MARS) || defined(MOON)
    vec2 size=1./vec2(textureSize(albedo,0));
    vec2 slope;
    #ifdef MOON
      slope=(texture2D(lunarSlope,uv,-.22).rg-.5)*1.97;
      base=max(vec3(.06),tex*vec3(1.13,1.15,1.17)-.105);
    #else
      float east=texture2D(albedo,uv+vec2(size.x,0.),-.45).g;
      float west=texture2D(albedo,uv-vec2(size.x,0.),-.45).g;
      float north=texture2D(albedo,uv+vec2(0.,size.y),-.45).g;
      float south=texture2D(albedo,uv-vec2(0.,size.y),-.45).g;
      slope=vec2(west-east,south-north)*.97;
      float detail=tex.g-texture2D(albedo,uv,1.58+max(0.,log2(screenRadius/436.))).g;
      #ifdef MARS
        if(surfaceEnabled){
          slope*=.24;
          detail=clamp(detail,-.12,.12);
          // Sample the resolved mosaic for local relief instead of
          // magnifying the base map's gradient across a tile boundary.
          vec2 relief=vec2(dFdx(tex.g),dFdy(tex.g));
          vec2 eastDir=vec2(dFdx(uv.x),dFdy(uv.x));
          vec2 northDir=vec2(dFdx(uv.y),dFdy(uv.y));
          slope-=clamp(vec2(dot(relief,normalize(eastDir+1e-10)),dot(relief,normalize(northDir+1e-10))),-.085,.085)*.82;
        }
      #endif
      base*=1.+.66*detail;
    #endif
    vec3 localN=normalize(N+(T*slope.x+B*slope.y)*(1.-overview*.88));
    float cosi=max(0.,dot(localN,L));
    float ls=cosi/max(.06,cosi+mu);
    light=sqrt(max(0.,.63*cosi+.66*ls))*smoothstep(-.037,.072,sun);
    #ifdef MARS
      base=mix(base,vec3(.83,.54,.37),.13);
      base=mix(base,vec3(.94,.86,.77),smoothstep(.55,.88,tex.g)*.77);
      light+=.055*smoothstep(-.13,.07,sun);
      if(passing>0.){
        // The colour mosaic already has relief. Keep regional contrast,
        // but don't turn every dark material boundary into a cast shadow.
        vec3 regional=texture2D(albedo,uv,2.86).rgb;
        vec3 textureBand=clamp(tex-regional,vec3(-.104),vec3(.10));
        base+=passing*textureBand*vec3(.51,.40,.32);
        float raked=max(0.,sun+.43*(dot(localN,L)-sun));
        float dust=smoothstep(-.135,.20,sun);
        float direct=sqrt(raked*(.69+.49/max(.28,raked+mu)));
        float lit=direct*smoothstep(-.062,.098,sun)+.093*dust;
        light=mix(light,lit,passing*.85);
        float veil=dust*(.025+.12*rim*rim);
        base=mix(base,vec3(.94,.59,.41),passing*veil);
      }
    #else
      ambient*=.72;
      discardHaze=1.;
    #endif
  #endif
  #ifdef VENUS
    float upper=texture2D(albedo,vec2(uv.x-.0015*time+.055,st.y+.003*sin(st.x*31.4159+time*.12)),-.43).g;
    base=mix(base,vec3(1.08,1.02,.88)*upper,.37);
    base*=.88+.15*upper;
    light=.88*pow(max(0.,(sun+.138)/1.138),.45)*smoothstep(-.14,.11,sun);
    light+=.12*smoothstep(-.18,.19,sun);
  #endif
  #if defined(JUPITER) || defined(SATURN)
    float detail=tex.g-texture2D(albedo,uv,1.87+max(0.,log2(screenRadius/425.))).g;
    base*=1.+.78*clamp(detail,-.126,.126)*(1.-smoothstep(.05,.22,spinStep));
    light*=.985-.19*rim*rim;
    if(passing>0.){
      // Luminance contrast in separate width bands reveals the white
      // plumes without boosting colour noise or clipping the light zones.
      float belts=texture2D(albedo,uv,3.15).g;
      float lanes=texture2D(albedo,uv,1.16).g;
      float fine=clamp(tex.g-lanes,-.08,.08);
      float middle=clamp(lanes-belts,-.096,.096);
      float resolved=passing*smoothstep(.015,.45,mu);
      base+=resolved*(.93*fine+.57*middle)*vec3(1.,.977,.946);
    }
  #endif
  #ifdef JUPITER
    base=mix(base,base*vec3(1.1,.90,.84),smoothstep(.045,.26,tex.r-tex.b));
    vec3 vortex=vec3(1.03,.445,.216)*(.7+tex.g*.42+.078*storm.y);
    base=mix(base,vortex,(.68-.21*passing)*storm.x*(1.-overview));
    base+=vec3(.116,.095,.074)*storm.z*(1.-overview);
    if(stormStudy)light=max(light,.66*pow(mu,.67));
  #endif
  #ifdef PLUTO
    // Work on the seamless mip chain. Phase averaging also fades relief
    // when a fast simulated spin spans several longitudes per frame.
    float structure=tex.g-texture2D(albedo,uv,2.35).g;
    float relief=(1.-overview)*(1.-smoothstep(.055,.24,spinStep));
    base*=1.+.76*clamp(structure,-.15,.15)*relief;
    light=pow(max(0.,sun+.034),.61)*terminator;
  #endif
  #ifdef SATURN
    float reach=-p.y/(L.y+(L.y>=0.?.0001:-.0001));
    float ringR=length(p.xz+reach*L.xz);
    float u=(ringR-1.12)/1.22;
    float blur=max(fwidth(ringR),sunSize*abs(reach)/max(.08,abs(L.y)));
    float strip=textureLod(ringmap,vec2(clamp(u,0.,1.),.5),log2(max(1.,blur*1638.))).a;
    if(reach>0. && u>0. && u<1.){
      float optical=ringDensity(ringR,strip,blur);
      light*=.078+.922*exp(-optical*1.06/max(.18,abs(L.y)));
    }
    ambient+=.048*(1.-abs(N.y));
  #endif
  #if defined(URANUS) || defined(NEPTUNE)
    float jet=sin(st.y*127.+sin(63.*st.y)*.6)*.006+sin(st.y*66.+1.)*.011;
    float mist=texture2D(albedo,uv+vec2(.1+.004*sin(time*.02),jet)).g;
    base*=1.+jet+.085*(mist-.51);
    #ifdef NEPTUNE
      base=mix(base,vec3(.285,.675,.856)*(.72+.68*tex.g),.32);
    #else
      float cap=smoothstep(.47,.91,abs(N.y));
      float bands=.025*cos(latitude*51.)+.014*sin(latitude*86.+.42);
      float cloudFilament=.032*pow(max(0.,cos(latitude*177.)),5.);
      base=mix(base*vec3(.87,.954,.984),vec3(.91,.96,.93),cap*.33);
      base+=vec3(.84,.81,.75)*(bands+cloudFilament)*(1.-cap);
    #endif
    light*=1.-.27*rim*rim;
  #endif
  #if defined(VENUS) || defined(JUPITER) || defined(SATURN) || defined(URANUS) || defined(NEPTUNE)
    base=cloudBands(base,uv,smoothstep(70.,265.,screenRadius)*(1.-smoothstep(.02,.12,abs(spinStep))));
    // Diffuse skylight reaches the high cloud deck just past dusk.
    // Keep the night side dark and fade this out with distance.
    float twilight=smoothstep(-.165,.015,sun)*(1.-smoothstep(.0,.64,sun));
    ambient+=passing*(.019+.12*twilight)*(.53+.47*mu);
    light*=1.+passing*.092*(1.-rim*rim);
  #endif
  light*=directSun(p);
  vec3 rgb=base*(vec3(.72,.83,1.)*ambient+vec3(1.036,1.005,.985)*light);
  rgb+=base*vec3(.77,.88,1.)*max(0.,dot(N,moonLight))*(1.-terminator);
  float scatter=pow(rim,3.75)*smoothstep(-.21,.73,sun);
  rgb+=air*haze*(.056*pow(rim,4.)+.77*scatter);
  rgb+=passing*haze*mix(air,vec3(1.,.87,.72),.41)*pow(rim,9.)*smoothstep(-.18,.28,sun)*.88;
  if(haze>0.&&backscatter>.001){
    vec3 toward=L-V*phase;
    float arc=clamp(dot(toward,N)/max(.0001,length(toward)),0.,1.);
    rgb+=mix(air,vec3(1.,.84,.617),.39)*sqrt(haze)*backscatter*
      pow(rim,5.)*(.13+1.22*pow(arc,9.));
  }
  rgb+=air*(1.-discardHaze)*(.014+.11*smoothstep(-.16,.25,sun))*pow(rim,7.5);
  gl_FragColor=vec4(softPeak(rgb),1.);
}`;
