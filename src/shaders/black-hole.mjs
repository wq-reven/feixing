// Rays and radii in the equatorial frame of the accretion disk. The
// observer is outside the horizon. An AU-scale coordinate never has to
// be subtracted from a kpc-scale number in a float shader.
export const lensVS=`
uniform vec2 extent,shift;
uniform mat3 toDisk;
varying vec3 ray;
void main(){
  ray=toDisk*vec3(position.xy*extent+shift,-1.);
  gl_Position=vec4(position.xy,.99,1.);
}`;

export const lensFS=`
uniform vec3 observer;
uniform sampler2D clouds;
uniform samplerCube sky;
uniform mat3 toSky;
uniform float alpha,seconds,footprint;
varying vec3 ray;
const float PI=3.14159265359;
const float BC=2.59807621135;
const vec3 gold=vec3(1.,.535,.215);

// The compact star field is evaluated in outgoing ray directions, so
// light sources shear into short arcs near the lens as the eye moves.
vec3 farStars(vec2 st,vec2 freq,float sampleWidth){
  vec2 uv=st*freq;
  vec3 h=fract(floor(uv).xyx*vec3(.1031,.1030,.0973));
  h+=dot(h,h.yzx+33.33);
  vec3 n=fract((h.xxy+h.yzz)*h.zyx);
  vec2 offset=fract(uv)-.5-(n.xy-.5)*.65;
  float r2=dot(offset,offset);
  float flux=pow(n.z,12.);
  float core=.0011+.00205*flux;
  float s=core+.12*sampleWidth*sampleWidth;
  float f=exp(-r2/s)*core/s+.065*exp(-r2/.015);
  return mix(vec3(.64,.8,1.2),vec3(1.1,.78,.54),n.x)*flux*f;
}

// An analytic radial envelope with shearing, advected filaments. The
// colours and optical depth deliberately depict a luminous disk.
vec4 plasma(float r,vec3 radial,float momentum,float order,float screenWidth){
  float edge=max(.055,screenWidth*.45);
  float density=smoothstep(2.85-edge,3.24+edge,r)*(1.-smoothstep(7.5,14.,r));
  float a=atan(radial.z,radial.x)/(2.*PI);
  float shear=seconds*.019*pow(3./max(r,2.8),1.5);
  float phase=a+shear+.025*log(r);
  vec3 sheet=texture2D(clouds,vec2(phase,.033*r)).rgb-.5;
  float band=r+.18*sheet.g+.085*sheet.r;
  vec3 longWave=texture2D(clouds,vec2(phase*2.,band*.118)).rgb-.5;
  vec3 fine=texture2D(clouds,vec2(phase*5.-.02*r,band*.49)).rgb-.5;
  float resolve=1.-smoothstep(.013,.22,screenWidth);
  float rings=sin(43.*band+longWave.r*3.)+.45*sin(89.*band+fine.r);
  float turbulence=sheet.r*1.35+longWave.g*1.93+resolve*(fine.r*1.12+rings*.075);
  float streak=exp(clamp(turbulence,-1.72,1.3));
  float velocity=.55/sqrt(max(1.,r-1.));
  float beam=1./max(.5,1.+velocity*momentum/r);
  float temperature=clamp(1.26*pow(3./r,.52)*beam-.23+sheet.b*.16,0.,1.);
  vec3 tint=mix(vec3(1.,.30,.083),vec3(1.,.69,.32),smoothstep(0.,.79,temperature));
  tint=mix(tint,vec3(1.,.93,.79),smoothstep(.65,1.,temperature));
  float heat=2.43*pow(3.4/max(2.9,r),1.69);
  float stream=1.+.32*exp(-3.*abs(band-3.75));
  return vec4(tint*heat*density*streak*stream*pow(beam,2.15)*order,density*.94);
}

// Null geodesic in a Schwarzschild orbital plane, u=Rs/r.
// d²u/dphi² = 1.5 u² - u. A fourth-order Taylor step plus Hermite
// interpolation locates the front and back disk intersections independently.
void main(){
  float dist=length(observer);
  vec3 radial=observer/dist;
  vec3 d=normalize(ray);
  float inward=-dot(d,radial);
  vec3 lateral=d+inward*radial;
  float sa=max(1.e-7,length(lateral));
  vec3 tangent=lateral/sa;
  float b=dist*sa*inversesqrt(max(.01,1.-1./dist));
  float momentum=cross(radial,tangent).y*b;
  float height=radial.y;
  float phi=atan(max(abs(height),.00001),height>=0.?-tangent.y:tangent.y);
  vec3 line=radial*cos(phi)+tangent*sin(phi);
  float u=1./dist;
  float v=inward/max(.00001,b);
  float angle=0.,order=1.,visibility=1.;
  float pixel=max(.0003,footprint*dist);
  vec3 colour=vec3(0.);
  bool escaped=false;
  const float h=.206;
  for(int i=0;i<47;i++){
    float a=u*(1.5*u-1.);
    float m=3.*u-1.,j=m*v,k=m*a+3.*v*v,l=m*j+9.*a*v;
    float un=u+h*(v+h*(.5*a+h*(j/6.+h*k/24.)));
    float vn=v+h*(a+h*(.5*j+h*(k/6.+h*l/24.)));
    if(phi<=angle+h){
      float t=clamp((phi-angle)/h,0.,1.);
      float at=mix(u,un,t*t*(3.-2.*t))+h*t*(1.-t)*((1.-t)*v-t*vn);
      if(at>.045&&at<.37){
        vec4 layer=plasma(1./at,line,momentum,order,pixel/max(.3,order));
        float filterRing=order>.92?1.:smoothstep(.0,pixel*2.3,abs(b-BC));
        colour+=layer.rgb*visibility*filterRing;
        visibility*=1.-layer.a;
      }
      phi+=PI;
      order*=.86;
      line=-line;
    }
    if(un>=1.)break;
    if(un<=0.){
      angle+=h*u/(u-un);
      escaped=true;
      break;
    }
    u=un;v=vn;angle+=h;
  }
  vec3 outgoing=radial*cos(angle)+tangent*sin(angle);
  vec3 skyDir=toSky*outgoing;
  vec2 starUV=vec2(atan(skyDir.x,skyDir.z),asin(clamp(skyDir.y,-1.,1.)))/(2.*PI)+.5;
  float px=clamp(length(fwidth(starUV)),.000001,.003);
  vec3 distant=textureCube(sky,skyDir,-.5).rgb;
  vec3 stars=farStars(starUV,vec2(680.,680.),px*470.)*1.75;
  stars+=farStars(starUV+vec2(.03,.17),vec2(1590.),px*1180.)*1.9;
  if(escaped)colour+=(distant*vec3(1.82,1.8,2.13)+stars*1.65)*visibility;
  if(inward>0.){
    float rim=abs(b-BC);
    float width=max(.016,pixel*.98);
    float ring=exp(-rim*rim/(width*width))*min(2.55,.058/width);
    float scatter=exp(-rim*6.)*.29+.11*exp(-rim*1.6);
    colour+=(visibility*.92+.08)*(vec3(1.,.86,.64)*ring+gold*scatter);
    // Atmospheric scatter in the camera, both around the photon ring
    // and across the nearly edge-on lane in front of the shadow.
    float y=abs(d.y+height)*dist;
    float extent=exp(-b*.09);
    float haze=(.31*exp(-y*2.8)+.084*exp(-y*.78))*(.18+.82*smoothstep(1.5,2.8,b));
    colour+=gold*haze*extent*(1.-smoothstep(.16,.54,abs(height)));
    colour+=gold*.084*exp(-rim*1.85);
  }
  // Gentle filmic shoulder with black preserved inside the shadow.
  colour=1.-exp(-colour*vec3(1.10,.974,.88));
  // As the disk first resolves, retain the same 3D background stars
  // outside its silhouette. Let the geodesic sky gradually take over.
  float foreground=inward>0.?1.-smoothstep(15.,30.,b):0.;
  float fill=.16+.84*(1.-smoothstep(36.,250.,dist));
  gl_FragColor=vec4(colour,alpha*max(foreground,fill));
}`;
