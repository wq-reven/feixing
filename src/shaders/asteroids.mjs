const markerVS=`
attribute vec4 stone;
#ifdef DISTANT
attribute vec3 path;
uniform float days,focal,orthoDepth,farCount;
#else
uniform vec3 localOrigin;
#endif
uniform float dpr,opacity;
uniform bool compare,locators;
varying vec4 tint;
varying vec3 sun;
varying float solid;
void main(){
#ifdef DISTANT
  float a=position.x+position.y*days;
  vec2 dir=vec2(cos(a),sin(a));
  vec3 pos=vec3(position.z*dir.x,dot(path.xy,dir),-position.z*dir.y);
  vec4 v=modelViewMatrix*vec4(pos,1.);
  float k=focal/(orthoDepth>0.?orthoDepth:max(.001,-v.z));
  if(path.z>=farCount+max(0.,k-4.)*900.){
    gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;
  }
  float px=stone.x*k;
#else
  vec3 pos=position+localOrigin;
  vec4 v=modelViewMatrix*vec4(position,1.);
  float px=stone.x;
#endif
  gl_Position=projectionMatrix*v;
  solid=smoothstep(.36,2.4,px);
  float diameterPx=2.*px*dpr;
  gl_PointSize=compare?max(1.,diameterPx):max(1.35,(px*1.91+.94)*dpr);
  sun=normalize(-(mat3(modelViewMatrix)*pos));
  vec3 base=mix(vec3(.66,.72,.83),vec3(.99,.835,.66),stone.y);
  tint=vec4(base*(.81+.19*stone.w),mix((.31+.54*stone.z)*opacity,1.,solid));
  if(compare){
    // One fragment is the smallest addressable sample. Weight it by area,
    // and only add faint position hints when the label layer is enabled.
    float area=min(1.,diameterPx*diameterPx);
    float hint=locators?(.21+.32*stone.z)*opacity:0.;
    tint.a=mix(hint,1.,area);
  }
}`;
const markerFS=`
varying vec4 tint;
varying vec3 sun;
varying float solid;
void main(){
  vec2 p=(gl_PointCoord-.5)*vec2(2.,-2.);
  float r=dot(p,p);
  if(r>=1.)discard;
  vec3 normal=vec3(p,sqrt(1.-r));
  float light=.21+.86*sqrt(max(0.,dot(normal,sun)));
  float mask=1.-smoothstep(.12+.38*solid,1.,r);
  gl_FragColor=vec4(tint.rgb*mix(.89,light,solid),tint.a*mask);
}`;

const stoneVS=`
varying vec2 st;
varying vec3 N,tangent,sun,paint;
varying float occlusion,coverage,small;
attribute float shade;
uniform vec3 localOrigin;
void main(){
  mat3 M=mat3(modelViewMatrix)*mat3(instanceMatrix);
  vec3 sq=vec3(dot(M[0],M[0]),dot(M[1],M[1]),dot(M[2],M[2]));
  N=normalize(M*(normal/sq));
  float a=uv.x*6.28318531;
  tangent=normalize(M*vec3(sin(a),0.,cos(a)));
  sun=normalize(-(mat3(modelViewMatrix)*(instanceMatrix[3].xyz+localOrigin)));
  st=uv+vec2(instanceColor.x,0.);
  paint=mix(vec3(.60,.62,.67),vec3(.79,.683,.572),instanceColor.y)*(.77+.35*fract(5.3*instanceColor.x));
  coverage=instanceColor.z;
  occlusion=shade;
  gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
  small=1.-smoothstep(.013,.077,sqrt(sq.x)*projectionMatrix[1][1]/max(.001,gl_Position.w));
}`;
const stoneFS=`
varying vec2 st;
varying vec3 N,tangent,sun,paint;
varying float occlusion,coverage,small;
uniform sampler2D rockMap,slopeMap,grain;
void main(){
  vec3 n=normalize(N);
  vec3 t=normalize(tangent-n*dot(n,tangent)),b=cross(n,t);
  // Two scales of mineral contrast and topographic detail, in the spinning
  // rock's own frame. The light always points to the system's actual origin.
  vec2 uv=vec2(st.x,st.y*.74+.13);
  vec2 slope=(texture2D(slopeMap,uv,-.42).rg-.5)*2.46;
  float dust=texture2D(grain,vec2(st.x*4.,st.y),-.65).r;
  float map=texture2D(rockMap,uv,-.48).g;
  float base=texture2D(rockMap,uv,2.3).g;
  float v=clamp(.91+.69*(map-.48)+.85*(map-base)+.47*(dust-.54),.32,1.37);
  vec3 micro=normalize(n+t*slope.x+b*slope.y);
  float direct=max(0.,dot(micro,sun))*smoothstep(-.21,.16,dot(n,sun));
  // A cool fill keeps the outline and texture legible when the close view
  // faces into the Sun. Unresolved rocks get the same lift as the markers.
  float reverse=1.-smoothstep(-.88,.32,sun.z);
  float sky=max(0.,dot(micro,vec3(.32,.84,.44)));
  float scatter=.092+.085*reverse+(.133+.212*reverse)*sky+.155*small;
  scatter+=.10*pow(1.-clamp(n.z,0.,1.),3.);
  vec3 lit=vec3(1.21,1.135,1.04)*pow(direct,.62)+vec3(.72,.84,1.04)*scatter;
  gl_FragColor=vec4(paint*v*lit*occlusion,coverage);
}`;

export {markerVS,markerFS,stoneVS,stoneFS};
