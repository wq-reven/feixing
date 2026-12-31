import {solarSurface,corona,glare} from './solar.mjs';
import {planetSurface} from './worlds.mjs';
import {satelliteShadows} from './eclipse.mjs';
import {ringProfile} from './ring-density.mjs';
const surfaceVS=`
uniform float polar;
varying vec2 st;
varying vec3 n,p;
void main(){
  vec3 axes=vec3(1.,polar,1.);
  p=position*axes;
  n=normal/axes;
  st=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const header=`
uniform vec3 eye,sunward,tone,air;
uniform float spin,clockSec,contrast,haze;
uniform sampler2D albedo;
varying vec2 st;
varying vec3 n,p;
`;
const solarFS=header+solarSurface, planetFS=header+planetSurface;
const ringVS=`varying vec3 pos;
void main(){
  pos=position;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const ringFS=`uniform sampler2D ringmap;
uniform vec3 sunward,eye;
uniform float polar,ringTime,passLight;
varying vec3 pos;
${satelliteShadows}
${ringProfile}
void main(){
  float r=length(pos),u=(r-1.12)/1.22;
  float width=fwidth(r);
  vec4 band=texture2D(ringmap,vec2(u,.5));
  float density=ringDensity(r,band.a,width);
  vec3 scale=vec3(1.,1./polar,1.);
  vec3 q=pos*scale, L=normalize(sunward*scale);
  // Ray from this point of the ring to the Sun, in units of Saturn radii.
  float shadow=uneclipsed(-q,L,1.,sunSize,max(length(dFdx(q)),length(dFdy(q))))*directSun(pos);
  vec3 sight=normalize(eye-pos);
  float lit=smoothstep(-.03,.035,sign(eye.y)*sunward.y);
  float cosine=dot(sight,sunward);
  float scatter=pow(max(0.,-cosine),5.);
  float opposition=pow(max(0.,cosine),24.);
  float light=(.101+.899*shadow)*(.72+.42*sqrt(abs(sunward.y)));
  float coarse=1.-smoothstep(.0012,.006,width);
  float fine=1.-smoothstep(.00013,.00117,width);
  // Closely spaced density waves and trailing wakes are only evaluated
  // when resolved. Integral angular frequencies keep the seam closed.
  float ripples=.114*sin(1236.*u+2.6*sin(221.*u))+.047*cos(472.*u);
  float wake=0.;
  if(fine>0.){
    float angle=atan(-pos.z,pos.x);
    float crest=sin(5520.*r+4.6*sin(r*452.+2.*angle-7.*ringTime));
    float lanes=sin(9150.*r+.62*crest+3.*angle-12.*ringTime);
    wake=fine*(.099*crest+.064*lanes+.051*sin(3103.*r+1.7*crest));
  }
  float contrast=coarse*ripples+wake;
  float icy=smoothstep(.36,.87,density);
  vec3 rgb=mix(band.rgb,vec3(dot(band.rgb,vec3(.33,.51,.16))),.31);
  if(passLight>0.){
    vec3 zone=texture2D(ringmap,vec2(u,.5),2.20).rgb;
    rgb+=clamp(band.rgb-zone,vec3(-.076),vec3(.076))*.94;
  }
  rgb*=mix(vec3(1.86,1.71,1.56),vec3(1.91,1.91,1.97),icy)*light*(1.+contrast);
  rgb*=mix(1.32-.76*density,1.+.12*opposition,lit);
  rgb+=vec3(1.,.857,.68)*scatter*shadow*(.76-.63*density);
  rgb+=vec3(.94,.89,.81)*shadow*(.042+.103*icy);
  rgb*=1.+passLight*.14*(density-.47);
  vec3 excess=max(vec3(0.),rgb-.68);
  rgb-=excess*excess/(excess+.32);
  float tau=density*(.97+.39/max(.071,abs(sight.y)));
  float ray=1.-exp(-tau);
  float alpha=mix(min(1.,pow(density,.88)*1.12),ray,.48);
  // Resolve the ribbon into individual ice at very short range.
  alpha*=1.-.74*(1.-smoothstep(.025,.25,distance(eye,pos)));
  alpha*=1.+.36*contrast;
  float edge=smoothstep(.0,.009,u)*(1.-smoothstep(.993,1.,u));
  gl_FragColor=vec4(rgb,edge*min(1.,alpha)*smoothstep(.022,.126,distance(eye,pos)));
}`;

// Face the halo toward the actual eye, even away from the screen center.
// The projected sphere's silhouette is slightly larger than its radius.
const billboardVS=`
uniform float extent, radius, polar;
varying vec2 xy;
varying vec3 limbBasis;
void main() {
  xy=position.xy*extent;
  vec3 center=modelViewMatrix[3].xyz;
  if(projectionMatrix[3][3]>0.5) center=vec3(0.,0.,center.z);
  vec3 f=normalize(-center), right=normalize(cross(vec3(0.,1.,0.),f)), up=cross(f,right);
  float sz=radius*inversesqrt(max(.01,1.-radius*radius/dot(center,center)));
  vec3 v=modelViewMatrix[3].xyz+(right*xy.x+up*xy.y)*sz;
  // The solar limb is sampled in the rotating body's local coordinates.
  limbBasis=(right*xy.x+up*xy.y)*mat3(modelViewMatrix);
  #ifdef ATMOSPHERIC_LIMB
    // Unscale both the model basis and the billboard geometry.
    limbBasis*=sz/(radius*radius);
  #endif
  // Follow the projected limb of an oblate planet, including at its poles.
  vec3 axis=normalize(modelViewMatrix[1].xyz);
  vec2 north=vec2(dot(axis,right),dot(axis,up));
  float m2=dot(north,north);
  float k=inversesqrt(1.-(1.-polar*polar)*m2);
  xy+=north*(k-1.)*dot(north,xy)/max(m2,.00001);
  gl_Position=projectionMatrix*vec4(v,1.);
}`;

const atmosphereFS=`
uniform vec3 air,eye,sunward;
uniform float haze,backscatter,polar;
varying vec3 limbBasis;
void main(){
  vec3 plane=limbBasis*vec3(1.,1./polar,1.);
  vec3 V=normalize(eye*vec3(1.,1./polar,1.)-plane);
  vec3 limb=plane-V*dot(plane,V);
  float r=length(limb),d=max(0.,r-1.);
  if(r<.995||r>1.176)discard;
  vec3 N=limb/r;
  float facing=dot(N,sunward);
  float lit=smoothstep(-.28,.42,facing+.73*sqrt(1.7*d));
  float forward=pow(max(0.,-dot(V,sunward)),8.);
  float low=exp(-d*138.),high=exp(-d*44.);
  vec3 c=air*(.13+1.24*lit)*haze*(1.04*low+.39*high+.04*exp(-d*17.));
  c+=mix(air,vec3(.59,.74,1.),.43)*forward*sqrt(haze)*(.41*low+.135*high);
  vec3 tangent=sunward-V*dot(V,sunward);
  float arc=clamp(dot(N,tangent)/max(.00001,length(tangent)),0.,1.);
  float scatter=backscatter*sqrt(haze);
  c+=scatter*air*pow(arc,7.)*(1.38*exp(-d*83.)+.35*exp(-d*19.));
  c+=scatter*vec3(1.,.775,.45)*pow(arc,52.)*1.69*high;
  gl_FragColor=vec4(c*(1.-smoothstep(.104,.176,d)),1.);
}`;

export {surfaceVS,planetFS,solarFS,ringVS,ringFS,billboardVS,atmosphereFS,glare,corona};

export const uranusRingFS=`
        uniform vec3 sunward;
        uniform float screenRadius;
        varying vec3 pos;
        float strand(float r,float center,float width){
          float offset=(r-center)/width;
          return exp(-offset*offset*2.6);
        }
        void main(){
          float r=length(pos)*25559.;
          float w=clamp(fwidth(r),92.,920.);
          float eps=strand(r,51149.-390.*pos.x/length(pos),w*1.35);
          float edge=.72*eps+.18*strand(r,50024.,w);
          edge+=.38*strand(r,48300.,w)+.25*strand(r,47627.,w)+.16*strand(r,47176.,w);
          edge+=.275*strand(r,45661.,w)+.255*strand(r,44718.,w);
          edge+=.13*strand(r,42571.,w)+.13*strand(r,42234.,w)+.11*strand(r,41837.,w);
          edge+=.029*strand(r,46700.,4700.)+.018*strand(r,39600.,2100.);
          float dist=length(pos+sunward*max(0.,-dot(pos,sunward)));
          float light=.12+.88*smoothstep(.968,1.02,dist);
          gl_FragColor=vec4(vec3(.67,.73,.76)*light,edge*smoothstep(12.,86.,screenRadius));
        }`;
