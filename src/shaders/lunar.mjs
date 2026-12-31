import {surfaceImagery} from './worlds.mjs';
import {eclipseGLSL} from './eclipse.mjs';
import {satelliteSurface} from './satellite.mjs';
import {ringProfile} from './ring-density.mjs';
const lunarVS=`
varying vec3 n,p;
varying vec2 st;
void main(){
  p=position; n=normal; st=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const lunarFS=`
varying vec3 n,p;
varying vec2 st;
uniform sampler2D surfaceMap,relief,grain;
uniform vec3 eye,sunward,tint,parentDir;
uniform float distanceR,radiusR,sunSize,pixels;
uniform vec3 parentPole;
uniform float stretch;
#ifdef SATURN_MOON
uniform sampler2D parentRings;
${ringProfile}
#endif
${eclipseGLSL}
uniform int kind;
#ifdef LUNAR_GLOBE
uniform sampler2D craters;
uniform float passLight;
${surfaceImagery}
#else
${satelliteSurface}
#endif
void main(){
  vec3 N=normalize(n),V=normalize(eye-p),L=sunward;
  float mu=max(0.,dot(N,V));
  vec3 T=normalize(vec3(N.z,0.,-N.x)+vec3(.00001,0.,0.));
  vec3 B=cross(N,T);
  vec3 map=texture2D(surfaceMap,st,-.52).rgb;
  float reliefScale=1.;
  #ifdef LUNAR_GLOBE
    vec2 uv=pixels>1200.?groundUV(st):st;
    if(surfaceEnabled){
      map=terrain(map,uv);
      // WAC morphology already records crater shadows. Retain the actual
      // solar phase, but minimise double shading by the coarser slope map.
      reliefScale=1.-.88*lunarPhoto;
    }
  #endif
  float g=texture2D(grain,st,-.26).r;
  float bump=texture2D(grain,st*vec2(3.,2.),-.18).g;
  vec3 ground;
  #ifdef LUNAR_GLOBE
    // LRO albedo and topographic slope of the terrestrial Moon.
    vec2 gradient=(texture2D(relief,uv,-.31).rg-.5)*1.95;
    float closePass=passLight*smoothstep(34.,150.,pixels);
    float horizon=dot(N,L);
    // Retain the mapped crater walls, temper the brightest isolated
    // slopes and restore albedo contrast between the highlands and maria.
    if(closePass>0.){
      vec3 low=texture2D(surfaceMap,uv,1.85).rgb;
      vec3 mid=texture2D(surfaceMap,uv,-.18).rgb;
      map+=clamp(mid-low,vec3(-.09),vec3(.09))*(.48*closePass);
      gradient*=mix(1.,.83*inversesqrt(1.+dot(gradient,gradient)*1.6),closePass);
    }
    // The offline slope map spans several screen pixels under a long
    // lens. Keep its broad relief and add fine, surface-locked slopes.
    // Actual high-resolution WAC imagery replaces the illustrative layer.
    float detail=smoothstep(1650.,6800.,pixels)*(1.-lunarPhoto);
    if(detail>.001){
      vec2 soil=texture2D(grain,uv*vec2(51.,26.)).rg-.5;
      vec2 cr=texture2D(craters,uv*vec2(203.,101.)+soil*.018).rg-.502;
      vec2 smallCr=texture2D(craters,uv*vec2(397.,198.)+soil*.073).rg-.502;
      vec2 dust=texture2D(grain,uv*vec2(217.,109.)).rg-.5;
      gradient*=1.-.42*detail;
      float coverage=.26+.74*smoothstep(-.23,.16,soil.x+soil.y);
      gradient+=detail*(coverage*(.135*cr+.082*smallCr)+.083*soil+.068*dust);
      map*=1.+detail*(.13*dust.r+.082*soil.g);
    }
    N=normalize(N+(T*gradient.x+B*gradient.y)*smoothstep(5.,32.,pixels)*reliefScale);
    ground=max(vec3(.07),map*vec3(1.15,1.16,1.18)-.105);
  #else
    if(pixels>20.)ground=iceAndRock(normalize(p),V,T,B,N,map,g,bump);
    else ground=kind==3?mix(map,tint,.24):tint*(.68+.43*map.g);
  #endif
  // Distances for eclipses use physical units, independent of display scale.
  vec3 toPrimary=parentDir*distanceR-p*radiusR;
  // Stretch along the parent pole in moon-local space to include the
  // flattened limb of a giant. Ring gaps transmit more light than bands.
  vec3 q=toPrimary+parentPole*(stretch*dot(toPrimary,parentPole));
  float slope=dot(L,parentPole);
  vec3 ray=normalize(L+parentPole*(stretch*slope));
  float visible=uneclipsed(q,ray,1.,sunSize,max(length(dFdx(q)),length(dFdy(q))));
  #ifdef SATURN_MOON
    float depth=dot(toPrimary,parentPole)/(slope>=0.?max(.0001,slope):min(-.0001,slope));
    float u=(length(L*depth-toPrimary)-1.12)/1.22;
    if(depth>0.&&u>0.&&u<1.){
      float blur=log2(max(1.,float(textureSize(parentRings,0).x)*sunSize*depth));
      float optical=ringDensity(1.12+1.22*u,textureLod(parentRings,vec2(u,.5),blur).a,sunSize*depth);
      visible*=.078+.922*exp(-optical*1.06/max(.18,abs(slope)));
    }
  #endif
  float day=dot(N,L);
  float diffuse=pow(max(0.,day),.55);
  float back=.055;
  float small=1.-smoothstep(3.,23.,pixels);
  vec3 ambient=vec3(.77,.87,1.)*(back+.18*small);
  #ifdef LUNAR_GLOBE
    float phase=clamp(-dot(parentDir,L),-1.,1.);
    ambient+=vec3(.061,.091,.141)*max(0.,dot(N,parentDir))*(.5+.5*phase);
    if(closePass>0.){
      // A slope cannot see the Sun far below the geometric horizon.
      // Keep a narrow band of sunlit peaks along the terminator.
      float horizonLight=smoothstep(-.070,.044,horizon);
      float incidence=max(day,0.);
      float ls=incidence/max(.09,incidence+max(0.,dot(N,V)));
      float soil=sqrt(.60*incidence+.70*ls)*horizonLight;
      diffuse=mix(diffuse,soil,closePass);
      ambient+=closePass*vec3(.023,.029,.039)*(1.-smoothstep(.01,.45,horizon));
    }
  #else
    float side=clamp(dot(N,parentDir),-1.,1.);
    float reflected=smoothstep(-.42,.35,side)*(.34+.66*max(0.,side));
    ambient+=planetLight*reflected;
    if(inspect)ambient+=vec3(.053,.061,.073)*(1.-visible)+vec3(.026,.031,.04);
    if(kind==2&&!titanSurface)diffuse=pow(max(0.,(day+.173)/1.173),.48);
  #endif
  vec3 radiance=vec3(1.15,1.12,1.075)*diffuse*visible;
  if(kind==1)radiance+=vec3(.23,.062,.017)*diffuse*(1.-visible);
  vec3 rgb=ground*(ambient+radiance);
  #ifndef LUNAR_GLOBE
    rgb+=emission;
    if(kind==2&&!titanSurface){
      float rim=pow(1.-mu,2.6);
      rgb+=vec3(.99,.581,.167)*rim*(.108+.601*diffuse*visible);
      rgb+=vec3(.349,.53,.692)*pow(1.-mu,12.)*(.21+.54*visible);
    }
    if(kind==6)rgb+=vec3(.176,.321,.414)*pow(1.-mu,5.)*(.063+.476*diffuse*visible);
  #endif
  gl_FragColor=vec4(min(rgb,vec3(.85))+.15*(1.-exp(-max(vec3(0.),rgb-.85)*6.66)),1.);
}`;

export {lunarVS,lunarFS};
