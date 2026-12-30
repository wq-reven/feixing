// Keep every star at the same position as the camera travels. Distances
// are in light years relative to Sgr A*, never relative to the Sun.
export const nuclearVS=`
attribute vec4 starlight;
uniform float eyeDistance,unitLy,rsLy,reference,dpr,opacity,exposure,quality;
uniform vec2 screen;
uniform mat4 lastClip;
varying vec3 light;
varying vec2 trail;
varying float side,sigma,halo;
void main(){
  vec4 local=vec4(position,1.);
  vec4 eye=modelViewMatrix*local;
  vec4 clip=projectionMatrix*eye;
  float z=-eye.z/unitLy;
  float power=starlight.w;
  float radius=length(position);
  float relative=radius/reference;
  // The faint, unresolved population merges into the background light.
  // Keep the distant stars even when the observer reaches the inner cavity.
  float shell=smoothstep(.004,.155,relative)*(.22+.78*smoothstep(.085,.66,relative));
  shell*=1.-smoothstep(3.,18.,relative);
  if(z<=.000001||shell<.001||any(greaterThan(abs(clip.xy),vec2(clip.w*1.20)))||
     (power<.23&&fract(float(gl_VertexID)*.61803)>quality)){
    gl_Position=vec4(2.,2.,2.,1.);
    gl_PointSize=1.;
    return;
  }
  float range=length(eye.xyz)/unitLy;
  // Primary weak-field image for the resolved stars outside the disk.
  // In the strong-field region the ray-traced pass covers these points.
  if(eyeDistance<.16){
    vec3 axis=normalize(modelViewMatrix[3].xyz);
    vec3 dir=eye.xyz/(range*unitLy);
    float cosine=dot(axis,dir);
    if(cosine>.50&&range>eyeDistance){
      vec3 tangent=dir-cosine*axis;
      float angle=length(tangent);
      float einstein2=2.*rsLy/eyeDistance*(1.-eyeDistance/range);
      float bend=.5*(sqrt(angle*angle+4.*einstein2)-angle);
      bend*=smoothstep(.50,.93,cosine)*(1.-smoothstep(.06,.16,eyeDistance));
      dir+=bend*tangent/max(.000001,angle);
      clip=projectionMatrix*vec4(dir*(range*unitLy),1.);
    }
  }
  float near=1.-smoothstep(.02,.75,range/reference);
  float pass=near*smoothstep(.01,.21,eyeDistance);
  float response=clamp(pow(reference/max(.0001,range),.55),.31,2.75);
  float flux=opacity*shell*response*(.28+1.38*power);
  flux*=smoothstep(.0,.016,z/reference);
  // A compact PSF for most stars, and larger halos for a few bright
  // foreground members. The footprint grows as we approach the star.
  halo=power*power*(.24+.76*near)+pass*power*.83;
  sigma=max(.48/dpr,.47)+.32*power+.93*halo;
  float width=3.2+power*6.+halo*21.;
  light=starlight.rgb*flux*(1.+.58*pass);
  trail=vec2(0.);
  if(exposure>0.&&pass>.001){
    vec4 old=lastClip*local;
    if(old.w>0.){
      vec2 delta=(old.xy/old.w-clip.xy/clip.w)*.5*screen;
      delta*=exposure*pass;
      float limit=5.+9.*halo;
      trail=delta*(limit/(limit+length(delta)));
    }
  }
  side=width+length(trail);
  gl_PointSize=side*dpr;
  clip.xy+=trail/screen*clip.w;
  gl_Position=clip;
}`;

export const nuclearFS=`
varying vec3 light;
varying vec2 trail;
varying float side,sigma,halo;
void main(){
  vec2 pixel=(gl_PointCoord-.5)*vec2(side,-side);
  float len2=dot(trail,trail);
  float t=clamp(dot(pixel,trail)/max(.0001,len2),-.5,.5);
  vec2 radial=pixel-t*trail;
  float r2=dot(radial,radial);
  float peak=exp(-.5*r2/(sigma*sigma))/(1.+.28*sqrt(len2)/sigma);
  float glow=exp(-dot(pixel,pixel)*19./(side*side));
  vec3 colour=light*(peak+(.078+.075*halo)*glow);
  colour+=min(light,vec3(1.))*peak*halo*.32;
  gl_FragColor=vec4(colour*(1.-smoothstep(.16,.25,r2/(side*side))),1.);
}`;

