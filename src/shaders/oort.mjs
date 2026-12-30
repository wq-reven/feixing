// The distant samples are matt flecks. Normal alpha compositing keeps the
// projected core from accumulating into a self-luminous blue star cluster.
export const oortVS=`
attribute vec4 ice;
uniform float dpr,focal,unitLy,fieldLy,opacity;
uniform int selected;
varying vec4 frost;
varying vec2 axis;
void main(){
  vec4 v=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*v;
  float range=length(v.xyz)/unitLy;
  float proximity=gl_VertexID==selected?1.:1.-smoothstep(.48,.68,range/ice.x);
  float px=ice.y*focal/max(.0000001,-v.z/unitLy);
  float resolved=proximity*smoothstep(1.65,3.8,px);
  float size=.96+.84*ice.w+.15*ice.z;
  size=mix(size,clamp(px*1.65,size,5.7),proximity);
  gl_PointSize=max(1.2,size*dpr);
  float a=ice.x/fieldLy;
  float weight=gl_VertexID==selected?1.:smoothstep(.003,.091,a)*(1.-smoothstep(1.35,3.2,a));
  vec3 light=normalize(-(mat3(modelViewMatrix)*position));
  float phase=clamp(.5+.5*dot(light,normalize(-v.xyz)),0.,1.);
  vec3 albedo=mix(vec3(.31,.36,.40),vec3(.53,.60,.66),ice.z);
  float angle=ice.z*73.1;
  axis=vec2(cos(angle),sin(angle));
  frost=vec4(albedo*(.64+.36*phase),opacity*weight*(.31+.44*ice.z)*(1.-resolved));
}`;
export const oortFS=`
varying vec4 frost;
varying vec2 axis;
void main(){
  vec2 p=gl_PointCoord-.5;
  vec2 q=vec2(dot(axis,p),dot(vec2(-axis.y,axis.x),p));
  q.y*=1.24;
  float edge=max(length(q),abs(q.x-.43*q.y)*1.04);
  gl_FragColor=vec4(frost.rgb,frost.a*(1.-smoothstep(.21,.50,edge)));
}`;

// Transform the light into the rock's local frame. This keeps the frost
// stationary on its surface, even in a rolled or rapidly turning camera.
export const nucleusVS=`
attribute float shade;
varying vec3 local,N,sun,fill,eye;
varying float coverage,occlusion,small,seed;
void main(){
  mat3 m=mat3(modelViewMatrix)*mat3(instanceMatrix);
  vec3 scale=vec3(length(m[0]),length(m[1]),length(m[2]));
  mat3 basis=mat3(m[0]/scale.x,m[1]/scale.y,m[2]/scale.z);
  N=normalize(normal/scale);
  seed=instanceColor.x;
  local=position;
  vec4 v=modelViewMatrix*instanceMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*v;
  eye=normalize(-v.xyz)*basis;
  sun=normalize(-mat3(modelViewMatrix)*instanceMatrix[3].xyz)*basis;
  fill=normalize(vec3(-.36,.66,.66))*basis;
  coverage=instanceColor.z;
  occlusion=shade;
  small=1.-smoothstep(.023,.13,scale.x*projectionMatrix[1][1]/max(.001,gl_Position.w));
}`;

// Triplanar mapping uses all three rock faces and has no longitude seam.
// Use the same small, already resident relief and grain maps at every scale.
export const nucleusFS=`
uniform sampler2D rockMap,slopeMap,grain;
varying vec3 local,N,sun,fill,eye;
varying float coverage,occlusion,small,seed;
vec3 sampleFace(sampler2D map,vec3 p,vec3 w){
  return texture2D(map,p.zy).rgb*w.x+texture2D(map,p.xz).rgb*w.y+texture2D(map,p.xy).rgb*w.z;
}
void main(){
  vec3 n=normalize(N);
  vec3 w=n*n;w*=w;w/=dot(w,vec3(1.));
  vec3 p=.5+.346*local;
  vec3 ridge=sampleFace(slopeMap,p,w)-.5;
  vec3 grit=sampleFace(grain,p.zxy,w.zxy)-.5;
  float dry=sampleFace(rockMap,p.yzx,w.yzx).r;
  float crust=sin(5.6*local.x+3.3*local.z+17.*seed+2.2*sin(3.5*local.y));
  float pockets=dry+.15*crust+.34*grit.x+.24*ridge.y+.4*(occlusion-.9);
  float frost=smoothstep(.34,.74,pockets);
  vec3 rough=ridge.xyx*vec3(1.3,1.5,-.76)+grit*.45;
  vec3 micro=normalize(n+rough);
  vec3 stone=mix(vec3(.225,.218,.222),vec3(.675,.748,.81),.15+.82*frost);
  stone*=occlusion*clamp(.82+.7*grit.x+.33*(dry-.48),.48,1.28);
  float direct=max(0.,dot(micro,sun))*smoothstep(-.19,.22,dot(n,sun));
  float sky=.115+.39*max(0.,dot(micro,fill))+.17*small;
  vec3 light=vec3(1.13,1.08,1.01)*pow(direct,.68)+vec3(.65,.81,1.)*sky;
  float glint=pow(max(dot(normalize(eye+sun),micro),0.),38.)*direct*frost;
  gl_FragColor=vec4((stone*light+.24*glint)*(1.-.20*small),coverage);
}`;
