// Optical maps and sub-resolution structure use the galaxy's own axes.
// Filter in drawing-buffer pixels, including during adaptive resolution.
// Explicit LOD also works inside non-uniform branches and the ray volume.
export const galaxyLight=`
uniform sampler2D clouds,optical;
uniform float dpr,hasOptical;
const vec3 luma=vec3(.26,.60,.14);
vec3 population(vec2 p,float tile,float lod){
  vec2 quadrant=vec2(mod(tile,2.),floor(tile*.5));
  vec2 uv=clamp(.5+p/2.24,vec2(.04),vec2(.96));
  return textureLod(optical,.5*(uv+quadrant),clamp(lod,0.,5.)).rgb;
}
// Shear along the disc, with independent sizes for dust wisps, young
// stellar complexes and the compact light sources in the alpha channel.
vec4 filaments(vec2 p,float pitch,float px,float seed){
  float lod=log2(256./max(1.,px));
  vec2 origin=vec2(seed*3.51,seed*5.77);
  vec4 base=textureLod(clouds,p*1.48+origin,lod+.22);
  vec2 q=p+.033*(base.gb-.5);
  float twist=pitch*log(1.+dot(q,q)*13.);
  float c=cos(twist),s=sin(twist);
  vec2 w=mat2(c,s,-s,c)*q;
  vec4 mid=textureLod(clouds,3.1*w+origin,lod+1.78);
  vec4 fine=textureLod(clouds,10.3*w+.14*mid.gb+origin,lod+3.53);
  vec4 grain=textureLod(clouds,23.7*p+.26*fine.rg+origin,lod+4.33);
  vec3 f=(mid.rgb-.5)*.65+(fine.rgb-.5)*.78+(grain.rgb-.5)*.71;
  float points=textureLod(clouds,p*.48+origin,lod-1.08).a;
  float stars=.78*max(0.,points-.17)+max(0.,base.a-.15)+max(0.,mid.a-.15)+max(0.,fine.a-.15);
  return vec4(f,stars);
}
`;
