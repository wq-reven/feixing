// Fraction of a uniformly bright solar disk left visible behind a circular
// occluder. Work in a plane through the occluder, in parent equatorial radii.
// Only partial overlaps need inv. trig. The pixel footprint softens tiny
// silhouettes in the distance without enlarging the satellite's shadow.
export const eclipseGLSL=`
float segmentArea(float x){
  return acos(x)-x*sqrt(max(0.,1.-x*x));
}
float uneclipsed(vec3 delta,vec3 lightDir,float radius,float angularRadius,float pixel){
  float z=dot(delta,lightDir);
  if(z<=0.)return 1.;
  vec3 perp=delta-lightDir*z;
  float d2=dot(perp,perp);
  float s=max(.000001,length(vec2(angularRadius*z,.54*pixel)));
  if(d2>=(radius+s)*(radius+s))return 1.;
  float rr=radius*radius,ss=s*s;
  if(d2<=(radius-s)*(radius-s))return max(0.,1.-rr/ss);
  float d=sqrt(d2);
  // A very large parent looks locally straight. This avoids subtracting
  // two nearly equal large numbers at the edge of a tiny penumbra.
  if(s<.012*radius)return 1.-segmentArea(clamp((d-radius)/s,-1.,1.))*.318309886;
  float a=clamp((d2+ss-rr)/(2.*d*s),-1.,1.);
  float b=clamp((d2+rr-ss)/(2.*d*radius),-1.,1.);
  float area=ss*segmentArea(a)+rr*segmentArea(b);
  return clamp(1.-area/(3.14159265*ss),0.,1.);
}
`;

export const satelliteShadows=eclipseGLSL+`
uniform vec4 eclipse[7];
uniform int eclipseCount;
uniform float sunSize,sunParallax;
float directSun(vec3 pos){
  if(eclipseCount==0)return 1.;
  float pixel=max(length(dFdx(pos)),length(dFdy(pos)));
  vec3 L=normalize(sunward-pos*sunParallax);
  float light=1.;
  for(int j=0;j<7;j++){
    if(j>=eclipseCount)break;
    light*=uneclipsed(eclipse[j].xyz-pos,L,eclipse[j].w,sunSize,pixel);
  }
  return light;
}
`;
