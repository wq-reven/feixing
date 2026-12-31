// All Earth lighting lives in the unspun equatorial frame. Both shaders
// use the same eye, Sun, spin phase and simulation clock.
const aurora=`
// Evaluate a folded auroral oval on thin, elevated shells. The tilted
// magnetic axis is illustrative. There is no live space-weather feed.
vec3 curtain(vec3 point,vec3 axis,float az,float height,float t,float aa){
  float hemisphere=sign(point.y);
  vec3 radial=point-axis*dot(point,axis);
  float radius=length(radial);
  float phi=atan(radial.z,radial.x)+hemisphere*.83-az;
  float a=phi*3.+.38*t;
  float wave=.034*sin(a)+.021*sin(7.*phi-.51*t+1.5*sin(a));
  float fold=sin(16.*phi+.41*t+2.1*sin(6.*phi-.4*t));
  float offset=radius-.345-wave-.010*fold;
  float drift=phi+.022*fold-.013*t;
  float arc=smoothstep(-.45,.83,.66*sin(2.*phi-.31*t)+.53*sin(5.*phi+.17*t)+.16*sin(13.*phi-.3*t));
  float strands=.5*sin(drift*137.+2.7*sin(drift*13.+.6*t))+.5*cos(87.*drift+.88*t);
  float rays=.86+.24*strands*(1.-smoothstep(.003,.014,aa));
  float width=.0055+height*.010+aa*.43;
  float ribbon=exp(-abs(offset)/width)+.36*exp(-abs(offset-.031-.012*sin(a))/width);
  float veil=exp(-abs(offset)/.035);
  vec3 tint=mix(vec3(.069,.93,.54),vec3(.54,.18,.68),height);
  return tint*(ribbon*rays+.15*veil)*(.125+.875*arc);
}
vec3 polarLight(vec3 origin,vec3 sight,float mu,float above){
  if(screenRadius<55.||screenRadius>8000.||abs(origin.y)<.54||above>.05||
     dot(origin,sunward)>.27||spinStep>.085)return vec3(0.);
  float t=clockSec*.78;
  float az=spin*6.2831853-1.26;
  vec3 axis=vec3(.17*cos(az),.98544,-.17*sin(az));
  float aa=1./screenRadius;
  vec3 emission=vec3(0.);
  for(int j=0;j<3;j++){
    float k=float(j)*.5;
    float dh=.017+.022*k-above;
    if(dh<-.005)continue;
    float s=sqrt(max(0.,mu*mu+2.*max(dh,0.)))-mu;
    vec3 point=normalize(origin+s*sight);
    float field=abs(dot(point,axis));
    float nightSide=1.-smoothstep(-.32,-.027,dot(point,sunward));
    if(field<.84||field>.992||nightSide<=0.)continue;
    float weight=(1.-.64*k)*smoothstep(-.005,.003,dh);
    emission+=curtain(point,axis,az,k,t,aa)*nightSide*weight;
  }
  return emission*(.35+.29*(1.-mu))*smoothstep(55.,165.,screenRadius)*(1.-smoothstep(2300.,8000.,screenRadius))
    *(1.-smoothstep(.012,.085,spinStep));
}
`;

// The billboard carries a point on the viewing ray in body radii. Its
// closest approach to the oblate Earth sets the optical height, including
// at high magnification and when the camera is not aimed at the centre.
export const earthAtmosphere=`
uniform vec3 eye,sunward;
uniform float screenRadius,backscatter,polar,spin,clockSec,spinStep;
varying vec3 limbBasis;
${aurora}
void main(){
  vec3 invAxes=vec3(1.,1./polar,1.);
  vec3 plane=limbBasis*invAxes;
  vec3 V=normalize(eye*invAxes-plane);
  vec3 tangent=plane-V*dot(plane,V);
  float r=length(tangent),h=max(0.,r-1.);
  if(r<.994||h>.145)discard;
  vec3 N=tangent/r;
  float sun=dot(N,sunward);
  float forward=max(0.,-dot(V,sunward));
  float light=smoothstep(-.18,.24,sun+sqrt(1.65*h)*.64);
  float dusk=exp(-abs(sun+.012)*10.);
  float nearLayer=exp(-h*168.);
  float highLayer=exp(-h*54.);
  float outer=exp(-h*24.);
  vec3 air=vec3(.009,.039,.102)*(.55*nearLayer+.3*highLayer);
  air+=vec3(.47,.76,.98)*nearLayer*light;
  air+=vec3(.065,.30,.74)*(.45*highLayer+.053*outer)*light;
  air+=vec3(.95,.275,.069)*nearLayer*dusk*(.33+.44*forward);
  vec3 toward=sunward-V*dot(sunward,V);
  float arc=clamp(dot(toward,N)/max(.0001,length(toward)),0.,1.);
  float forwardGlow=backscatter*pow(arc,16.);
  air+=forwardGlow*(vec3(1.,.67,.31)*nearLayer*2.2+vec3(.26,.48,1.)*highLayer*.65);
  air+=vec3(1.,.55,.20)*backscatter*pow(arc,72.)*.88*exp(-h*34.);
  air*=1.-smoothstep(.085,.145,h);
  air+=polarLight(tangent,V,0.,h);
  gl_FragColor=vec4(air,1.);
}
`;

export const earthLight=`
uniform sampler2D clouds,night,earthRelief,earthGrain,polarIce;
uniform bool showClouds;
uniform float cloudOpacity,backscatter,iceWeight;
${aurora}
// IR brightness is neither opacity nor measured cloud height. Suppress
// the cold polar ground and unobserved margins of the EUMETSAT composite.
float cloudAmount(vec2 uv,float raw,float baseline){
  float lat=abs(uv.y-.5)*2.;
  float valid=(1.-smoothstep(.684,.827,lat))*(1.-smoothstep(.925,.99,raw)*smoothstep(.52,.68,lat));
  float signal=raw-baseline;
  return (.69*smoothstep(-.019,.318,signal)+.31*smoothstep(-.01,.151,signal))*valid;
}
float settlement(vec3 c){
  return clamp((c.r-.52*c.b-.046)*2.09,0.,1.);
}
// Thin-layer ray intersection. The short path is stable even at the limb.
float path(float cosine,float altitude){
  return 2.*altitude/(sqrt(cosine*cosine+2.*altitude)+cosine);
}
vec3 earthShade(vec2 uv,vec3 day,vec3 N,vec3 V,vec3 T,vec3 B){
  float mu=clamp(dot(N,V),0.,1.),sun=dot(N,sunward);
  float grazing=1.-mu;
  float dayMix=smoothstep(-.124,.11,sun);
  float nightMix=1.-smoothstep(-.18,-.008,sun);
  float light=sqrt(max(0.,(sun+.046)/1.046))*dayMix;
  float cloud=0.,shadow=0.,relief=0.,height=0.;
  float viewDetail=smoothstep(42.,210.,screenRadius);
  // In a very tight crop let the native 80K or satellite image supply
  // its own local contrast. At high rotation rates avoid crawling detail.
  float material=viewDetail*(1.-smoothstep(1950.,6200.,screenRadius))*(1.-smoothstep(.008,.065,spinStep));
  // A longitude texel collapses to zero width at the pole. Reconstruct
  // Cartesian coordinates in the rotating Earth frame, so snow and
  // mountain detail have the same footprint along both ground axes.
  float cap=0.,ice=0.;
  if(iceWeight>0.&&N.y<-.87){
    vec2 equator=vec2(-p.x,p.z)/length(vec3(p.x,p.y/polar,p.z));
    float s=sin(spin*6.2831853),c=cos(spin*6.2831853);
    vec2 xy=mat2(c,-s,s,c)*equator;
    vec2 stIce=.5+xy/.92;
    cap=iceWeight*(1.-smoothstep(.387,.454,length(xy)))*smoothstep(145.,410.,screenRadius);
    float raw=texture2D(polarIce,stIce,-.20).r;
    float broad=texture2D(polarIce,stIce,2.15).r;
    float contrast=clamp(raw-broad,-.093,.084);
    ice=smoothstep(.042,.20,raw);
    float snow=clamp(.915+1.31*(raw-.94)+contrast*.72,.15,1.04);
    vec3 iceColor=mix(vec3(.72,.78,.87),vec3(.98,1.,1.03),smoothstep(.38,1.,snow))*snow;
    day=mix(day,mix(vec3(.099,.204,.383),iceColor,ice),cap);
  }
  vec3 geography=vec3(128./255.,128./255.,0.);
  vec2 grain=vec2(0.),fine=vec2(0.);
  if(material>0.){
    geography=texture2D(earthRelief,uv,-.32).rgb;
    vec2 cells=vec2(uv.x*2.,uv.y);
    grain=texture2D(earthGrain,cells+vec2(uv.y*.33,0.)).rg-.5;
    fine=texture2D(earthGrain,vec2(cells.x*4.+uv.y,cells.y*5.),-.35).rg-.5;
  }
  if(showClouds&&cloudOpacity>0.){
    vec2 metric=vec2(.159155/max(.14,length(N.xz)),.31831);
    vec2 viewDir=metric*vec2(dot(V,T),dot(V,B));
    vec2 lightDir=metric*vec2(dot(sunward,T),dot(sunward,B));
    float scale=log2(float(textureSize(clouds,0).x)/2048.);
    float mean=textureLod(clouds,uv,5.6+scale).r;
    float ref=.256+.263*smoothstep(.208,.837,abs(uv.y-.5)*2.);
    float baseline=mix(ref,clamp(mean-.068,ref-.044,ref+.121),.67);
    float low=rotatingSample(clouds,uv+viewDir*path(mu,.00065),-.30).r;
    height=smoothstep(.04,.34,low-baseline);
    float altitude=mix(.00064,.0022,height);
    vec2 layer=uv+viewDir*path(mu,altitude);
    float raw=rotatingSample(clouds,layer,-.37).r;
    float cover=cloudAmount(layer,mix(low,raw,.83),baseline);
    // Modulate only the structure within the observed coverage. The
    // intensity field and timestamp still come from the satellite.
    float billow=material*(.32*grain.y+.55*fine.y);
    cloud=cloudOpacity*clamp(cover+cover*(1.-cover)*billow,0.,1.);
    // Project the sunlight separately. At a low Sun the cast shadow
    // stretches and softens while the cloud top is still illuminated.
    vec2 shadowUV=uv+lightDir*path(max(.048,sun),altitude);
    float occluder=rotatingSample(clouds,shadowUV,.44+.82*(1.-max(sun,0.))).r;
    shadow=cloudOpacity*cloudAmount(shadowUV,occluder,baseline)*smoothstep(.004,.16,sun);
    float highPass=raw-texture2D(clouds,layer,1.55).r;
    float gradient=raw-texture2D(clouds,layer+lightDir*.004,.32).r;
    relief=viewDetail*clamp(.62*highPass+1.46*gradient+.17*billow,-.225,.17);
  }

  float water=smoothstep(.043,.156,day.b-day.r)*(1.-smoothstep(.38,.68,day.g));
  water=mix(water,1.-ice,cap);
  // Blue Marble supplies the coastline. GEBCO only controls the colour
  // of water, so offshore relief never rises out of the ocean.
  float tropics=1.-smoothstep(.30,.84,abs(N.y));
  float shoal=geography.b;
  vec3 ocean=day*vec3(.255,.61,.88)+vec3(.003,.021,.037);
  vec3 deep=day*vec3(.145,.405,.61)+mix(vec3(.008,.049,.012),vec3(.001,.022,.05),tropics);
  vec3 coast=mix(vec3(.073,.228,.304),vec3(.039,.375,.453),tropics);
  ocean=mix(ocean,mix(deep,coast,shoal*.84),material);
  // The two signed gradients follow longitude and latitude, including
  // Earth rotation. Keep the ellipsoid normal for eclipses and the horizon.
  vec2 slopeEN=(geography.rg-128./255.)*1.62;
  vec3 slopeNormal=normalize(N+T*slopeEN.x+B*slopeEN.y);
  float sunDelta=dot(slopeNormal,sunward)-sun;
  float hillLight=1.+material*clamp(sunDelta*.84/(.32+max(0.,sun)),-.44,.34);
  hillLight=mix(hillLight,1.+.22*clamp(sunDelta,-.25,.25),cap);
  vec3 land=day*vec3(1.055,1.096,1.014)*hillLight;
  land*=mix(vec3(1.),vec3(.965,.973,1.072),cap*ice);
  vec3 ground=mix(land,ocean,water);
  float sunHigh=smoothstep(-.03,.23,sun);
  vec3 sunset=mix(vec3(1.35,.72,.433),vec3(1.),sunHigh);
  vec3 surface=ground*(.066*dayMix+light*1.075)*sunset;
  // A rough water surface reflects a range of sun directions. Its lobe
  // lengthens at grazing angles and is occluded by cloud shadows.
  if(water>.005&&sun>0.){
    vec3 h=V+sunward;
    vec3 H=h*inversesqrt(max(.000001,dot(h,h)));
    float spec=clamp(dot(N,H),0.,1.);
    float crossSlope=dot(H,T);
    float slope=max(0.,1.-spec*spec)+crossSlope*crossSlope*(.38+.57*grazing);
    float fresnel=pow(1.-clamp(dot(V,H),0.,1.),5.);
    float wind=material*(.49*grain.x+.57*fine.x);
    float rough=(.0058+.012*grazing)*(1.+wind);
    float core=exp(-slope/rough)/(1.+wind);
    float sheen=exp(-slope/(.053+.045*grazing));
    float glint=(.66*core+.144*sheen)*(.91+1.15*fresnel+.27*grazing);
    surface+=vec3(1.,.926,.763)*sunset*glint*water*smoothstep(0.,.155,sun);
  }
  surface*=1.-.59*shadow;
  float cloudLight=sqrt(max(0.,(sun+.102)/1.102))*smoothstep(-.125,.095,sun);
  vec3 puffs=mix(vec3(.65,.736,.842),vec3(1.04,1.06,1.09),.29+.71*height);
  puffs*=cloudLight*(.93+relief+.22*(cloud-shadow)+passLight*(.38*relief+.06*height));
  puffs*=mix(vec3(1.53,.73,.39),vec3(1.),smoothstep(-.049,.16,sun));
  float eclipse=.105+.895*directSun(p);
  vec3 rgb=mix(surface,puffs,cloud)*eclipse;

  // Land remains legible on the night side without imposing a daylight
  // tint. The intensity pages contain measured light, not synthetic dots.
  vec3 dark=mix(vec3(.015,.025,.044),vec3(.003,.010,.023),water);
  dark+=day*vec3(.042,.062,.093)*(1.-.76*water);
  dark+=day*vec3(.042,.062,.088)*ice*cap;
  dark+=vec3(.061,.087,.126)*cloud*(.72+.36*height+relief);
  dark+=passLight*vec3(.012,.020,.031)*cloud*height;
  rgb+=dark*(1.-dayMix);
  rgb+=day*vec3(.67,.84,1.)*max(0.,dot(N,moonLight))*(1.-dayMix);
  if(sun<0.){
    float hot=settlement(rotatingSample(night,uv,-.54));
    float glow=settlement(rotatingSample(night,uv,1.32));
    float broad=settlement(rotatingSample(night,uv,2.91));
    float detail=nightDetail.y;
    float radiance=hot*(1.-detail)+max(0.,nightDetail.x-.012*detail)*.97;
    float halo=(glow*.69+broad*.42)*(1.-.98*detail);
    // Reduce exposure as individual light sources resolve. Preserve the
    // water boundaries of the registered surface even in saturated cities.
    float closeup=detail*smoothstep(820.,4200.,screenRadius);
    float reflectance=clamp(dot(day,vec3(.22,.66,.12)),0.,1.);
    float exposure=mix(1.,(.54+.67*reflectance)*(1.-.75*water),closeup);
    vec3 lamps=mix(vec3(1.35,.635,.175),vec3(1.29,1.025,.69),radiance)
      *pow(radiance,.8+.47*closeup)*exposure;
    lamps+=vec3(1.,.429,.107)*halo;
    lamps*=nightMix*(1.-.69*cloud)*smoothstep(.025,.27,mu);
    rgb+=lamps;
  }

  // The atmospheric path grows towards the apparent horizon. Keep the
  // central terrain clear and separate blue twilight from sunlit cloud tops.
  float column=clamp((inversesqrt(mu*mu+.013)-.994)*.13,0.,1.);
  float limb=column*column;
  float skyLight=smoothstep(-.19,.39,sun);
  float sunsetBand=exp(-abs(sun+.009)*23.);
  float blueHour=exp(-abs(sun+.087)*14.);
  rgb*=1.-.38*column*skyLight;
  rgb+=vec3(.115,.331,.639)*column*(.12+1.08*skyLight);
  rgb+=vec3(.415,.614,.78)*limb*(.04+.91*skyLight);
  rgb+=vec3(.091,.171,.272)*grazing*max(0.,sun);
  rgb+=vec3(.021,.064,.142)*blueHour;
  rgb+=vec3(1.,.396,.117)*sunsetBand*(.067+.394*column+.065*cloud);
  vec3 forwardSun=sunward-V*dot(sunward,V);
  float arc=clamp(dot(forwardSun,N)/max(.001,length(forwardSun)),0.,1.);
  rgb+=vec3(1.,.61,.22)*backscatter*limb*.93*pow(arc,14.);
  rgb+=polarLight(N,V,mu,0.)*viewDetail;
  return rgb;
}
`;
