// The camera is expressed in units of the present particle horizon. Trace
// through to the *far* sky continuously, even as the eye passes the sphere.
export const horizonVS=`
uniform mat3 viewGal;
uniform vec2 extent,shift;
varying vec3 sight;
void main(){
  sight=viewGal*vec3(position.xy*extent+shift,-1.);
  gl_Position=vec4(position.xy,.99,1.);
}`;

export const horizonFS=`
varying vec3 sight;
uniform vec3 eye;
uniform float opacity,footprint,hasMap;
uniform sampler2D sky,palette;
const float pi=3.14159265;
void main(){
  vec3 ray=normalize(sight);
  float centre=-dot(eye,ray);
  float offset=length(cross(eye,ray));
  float px=max(.00001,abs(centre)*footprint);
  // Approximate last scattering just inside the horizon. The faint outer
  // contour marks our viewing limit; no temperature is sampled outside it.
  const float radius=.978;
  float delta=radius-offset;
  if(delta<-.39||centre<0.&&length(eye)>1.)discard;
  float dz=sqrt(max(0.,delta*(radius+offset)));
  float feather=smoothstep(-px,px,delta);
  float facing=smoothstep(-px,px,centre+dz);
  float outside=max(-delta,0.);
  vec3 col=vec3(.06,.155,.30)*exp(-14.*outside);
  col+=vec3(.21,.40,.61)*exp(-116.*outside);
  float line=abs(offset-1.);
  col+=vec3(.23,.46,.71)*exp(-line/max(px,.0016));
  col*=smoothstep(0.,.34,centre);
  if(delta>-px){
    vec3 dir=normalize(eye+ray*(centre+dz));
    vec2 uv=vec2(atan(-dir.x,-dir.z)*(.5/pi),.5-asin(clamp(dir.y,-1.,1.))/pi);
    // Explicit LOD to avoid a blurred seam at ±180° or an aliasing limb.
    float width=length(dir.xz);
    float res=footprint*abs(centre+dz)*244.46/max(.14,min(width,dz));
    float temp=textureLod(sky,uv,max(0.,log2(max(res,.01))-.6)).r;
    vec3 raw=texture2D(palette,vec2((255.*temp+.5)/256.,.5)).rgb;
    raw=mix(vec3(.14,.25,.43),raw,hasMap);
    float grazing=1.-min(1.,dz/radius);
    float rim=grazing*grazing;
    vec3 sphere=raw*(.94-.41*grazing)+vec3(.015,.048,.121)*grazing;
    sphere+=vec3(.55,.68,.83)*rim*rim*rim;
    col=mix(col,sphere,feather*facing);
  }
  gl_FragColor=vec4(col*opacity,1.);
}`;
