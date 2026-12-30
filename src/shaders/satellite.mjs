// Fine relief is inferred from the existing mosaics. Low-frequency
// coverage measures keep hard photo boundaries out of the lighting.
export const satelliteSurface=`
uniform bool inspect,titanSurface;
uniform float clockSec;
uniform vec3 planetLight;
uniform int geology;
uniform sampler2D cells,craters;
vec3 emission=vec3(0.);

vec3 iceAndRock(vec3 P,vec3 V,vec3 T,vec3 B,inout vec3 normal,vec3 map,float g,float bump){
  float detail=smoothstep(20.,145.,pixels);
  vec3 low=textureLod(surfaceMap,st,4.15).rgb;
  float a=dot(map,vec3(.26,.59,.15)),b=dot(low,vec3(.26,.59,.15));
  // Deliberately dark terrain on Iapetus is part of the source map.
  float valid=kind==5?1.:smoothstep(.12,.38,b)*smoothstep(.036,.18,a);
  if(kind==4)valid=0.;
  if(geology==1||geology==3)valid*=1.-smoothstep(.765,.924,b);
  if(kind==6)valid*=smoothstep(.32,.51,b);
  float cap=smoothstep(.86,.975,abs(P.y));
  vec2 uv=vec2(3.*st.x,.16+.68*st.y);
  float field=texture2D(grain,uv,-.25).r;
  float polar=texture2D(grain,P.xz*.36+.5).r;
  field=mix(field,polar,cap);
  float fine=texture2D(cells,st*vec2(5.,2.5)+.013*field,-.42).r-.49;
  float local=mix(g,polar,cap)-.53;
  float bed=.50+.26*local+.09*(field-.53);
  float intensity=mix(bed,a,valid);
  float high=clamp(a-b,-.23,.23)*valid;
  vec3 base=tint*(.408+.711*intensity+high*.41);
  if(kind==5)base*=.57+.48*intensity;
  if(kind==6)base=mix(base,vec3(.8,.73,.70)+.78*(map-low)+.33*(low-.5),.83*valid);
  if(kind==3){
    // Sulphur-coloured Io. Only compact dark patches can glow.
    base=mix(map,vec3(.99,.775,.365)*(.48+.82*a),.23);
    base+=vec3(.93,.72,.33)*high*.45;
    float molten=(1.-smoothstep(.18,.324,a))*smoothstep(.16,.51,b)*(1.-cap);
    float flicker=.69+.22*sin(2.75*clockSec+64.*g)+.09*sin(17.*a-clockSec*1.62);
    emission=vec3(1.,.257,.029)*molten*flicker*detail*(.47+.65*bump);
  }
  if(geology==2){
    // Reddish lineae and brighter intervening ice on Europa.
    float crack=smoothstep(.012,.18,-high);
    base=mix(base,vec3(.76,.46,.306)*(.42+.68*a),.61*crack);
    base+=vec3(.016,.031,.06)*(1.-crack);
  }
  if(geology==3){
    float fissure=smoothstep(.02,.17,-high)*smoothstep(.32,.84,-P.y);
    base=mix(base,vec3(.29,.62,.76),.5*fissure);
  }
  if(kind==2){
    // Titan has an orange haze layer. The optional false-colour surface is
    // procedural and does not identify any observed lakes.
    float t=clockSec*.027;
    float eddy=texture2D(grain,vec2(st.x+.013*sin(t),st.y*.79+.11)).r;
    float cloud=texture2D(grain,vec2(st.y*2.4+.016*eddy,.43+.15*sin(st.x*6.283185+t))).r;
    if(!titanSurface){
      float zone=.052*sin(st.y*24.+.45*eddy)+.023*sin(st.y*68.+2.*cloud);
      return vec3(1.,.582,.179)*(.65+.72*map.g+zone+.077*(cloud-.51)+.061*(eddy-.52));
    }
    float polarSea=smoothstep(.25,.78,abs(P.y));
    float shelf=textureLod(grain,vec2(st.x,.5+.7*(st.y-.5)),3.85).r;
    float basin=.48+(shelf-.51)*1.36+local*.385+.16*(field-.53)+.19*(eddy-.53)+.045*fine;
    float lake=smoothstep(.65,.705,basin+.074*polarSea)*smoothstep(.61,.81,abs(P.y));
    float dunes=sin(P.y*422.+8.*field+local*4.);
    base=mix(vec3(.51,.282,.143),vec3(.939,.72,.446),1.-smoothstep(.21,.86,basin));
    base*=1.+.052*dunes*(1.-polarSea);
    base=mix(base,vec3(.064,.127,.144)*(.83+.41*eddy),lake);
    emission+=vec3(.50,.38,.23)*lake*pow(max(0.,dot(normal,normalize(V+sunward+1e-6))),65.);
    valid=0.;
  }
  if(detail>0.){
    vec2 e=vec2(1.2/float(textureSize(surfaceMap,0).x),0.);
    vec2 slopes=vec2(texture2D(surfaceMap,st-e).g-texture2D(surfaceMap,st+e).g,
      texture2D(surfaceMap,st-e.yx*2.).g-texture2D(surfaceMap,st+e.yx*2.).g);
    float icy=geology==2?.29:kind==3?.39:.67;
    slopes=clamp(slopes,-.24,.24)*icy*valid;
    slopes+=vec2(field-.53,bump-.53)*(.041+.054*(1.-valid));
    if(kind!=2&&kind!=3&&geology!=2){
      vec2 crater=texture2D(craters,st*vec2(5.,2.5)+.014*field,-.23).rg-.502;
      slopes+=crater*(kind==6?.19:.40)*(1.-.76*valid)*(1.-cap);
      // Keep fine relief anchored to the body as the lens resolves a
      // small patch of an otherwise low-resolution icy surface.
      float close=smoothstep(500.,1850.,pixels)*(1.-cap);
      vec2 micro=texture2D(craters,st*vec2(57.,28.)+vec2(field,bump)*.036).rg-.502;
      slopes+=micro*close*(kind==6?.10:.23);
    }
    normal=normalize(normal+detail*(T*slopes.x+B*slopes.y));
    base*=1.+detail*(.10*local+.098*(field-.53)+.067*fine);
  }
  return base;
}
`;
