// Instanced footprints on a common 3D survey. Project both the centre and
// the tangent of each ridge; a head-on filament foreshortens into a knot.
export const webVS=`
attribute vec3 centre;
attribute vec4 light;
#if defined(FILAMENT) || defined(DEEP)
attribute vec3 axis;
uniform float radiusMpc;
#endif
uniform vec2 screen;
uniform float unit,focal,depth,span,opacity;
uniform vec3 basin;
varying vec2 q;
varying vec3 tint;
varying vec3 profile;
void main(){
  vec4 eye=modelViewMatrix*vec4(centre,1.);
  vec4 clip=projectionMatrix*eye;
  float z=-eye.z/unit;
  float section=abs(z-depth)/min(.41*span+6.,29.+.103*span);
  if(z<=.01||section>1.82||any(greaterThan(abs(clip.xy),vec2(clip.w*1.32)))){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  float k=focal/z;
  float radius=length(centre);
  float wide=smoothstep(85.,425.,span);
  float local=1.-smoothstep(46.,103.,distance(centre,basin));
  float edge=1.-smoothstep(380.,550.,radius);
  float focus=exp(-1.75*section*section);
  float weight=opacity*edge*focus*smoothstep(.15,.63,z/depth);
  float power=light.x;
  float seed=light.w;
  float unitPx=clamp(min(screen.x,screen.y)/855.,.60,1.22);
  float warm=local*(1.-wide*.74);
  vec2 extent;
  vec2 dir=vec2(1.,0.);
  vec3 steel=vec3(.47,.67,1.);
  vec3 gold=vec3(1.,.66,.32);
  #ifdef DEEP
    // World-space tangents and independent knot and filament profiles.
    // A slice, thickening with the field, keeps the voids legible.
    float a=radius/radiusMpc;
    float band=abs(z-depth)/(.205*span);
    float wideEdge=1.-smoothstep(.73,1.,a);
    weight=opacity*wideEdge*exp(-1.65*band*band)*smoothstep(.17,.64,z/depth);
    weight*=1.-smoothstep(1.36,1.82,section);
    float flux=light.y;
    vec3 delta=mat3(modelViewMatrix)*axis/unit;
    vec2 slope=(delta.xy+eye.xy/(-eye.z)*delta.z)*k;
    float len=length(slope);
    if(len>.0001)dir=slope/len;
    float node=step(.99,power);
    float size=clamp((.0014+.009*power)*radiusMpc*k,.4,55.);
    extent=vec2(min(168.,len*1.6+size*2.),size*2.75);
    extent.x=mix(extent.x,extent.y,node);
    weight*=flux*flux*(.32+.65*seed);
    tint=mix(vec3(.43,.33,.91),vec3(.36,.76,1.),light.z);
    tint=mix(tint,vec3(1.,.62,.36),smoothstep(.77,1.,light.z)*.87);
    profile=vec3(node,seed,unitPx);
  #elif defined(SURVEY)
    // Display small galaxies with a pixel floor. Interpolate from
    // resolved, tilted disks to the intensity of unresolved sources.
    float minor=.19+.80*fract(seed*35.24);
    float theta=light.y*6.283185;
    dir=vec2(cos(theta),sin(theta));
    float r=(.009+.057*power*power)*k;
    float size=unitPx*(.67+power*1.05)+min(30.,r*2.8);
    float resolved=smoothstep(2.,8.,size);
    extent=vec2(size*2.45);
    profile=vec3(minor,resolved,seed);
    weight*=1.-smoothstep(243.,310.,radius);
    weight*=mix(.7,1.24,smoothstep(55.,172.,radius));
    weight*=mix(1.,.63,wide)*(.18+.64*power*power);
    weight*=1.-light.z*(1.-smoothstep(5.,20.,span))*(1.-smoothstep(35.,50.,radius));
    float old=fract(seed*17.01);
    tint=mix(mix(steel,vec3(.93,.94,1.),seed),mix(gold,vec3(1.,.91,.71),seed),clamp(.74*old+.33*warm,0.,1.));
  #elif defined(HUB)
    float mass=light.y;
    float size=clamp(k*light.x*(.74+2.2*mass),1.6*unitPx,116.);
    extent=vec2(size*2.6);
    profile=vec3(mass,size,seed);
    weight*=pow(mass,3.2)*(.32+.75*seed)*mix(1.,.62,light.z);
    tint=mix(mix(vec3(.40,.41,.94),vec3(.66,.86,1.),seed),gold,warm);
  #elif defined(FILAMENT)
    vec3 delta=mat3(modelViewMatrix)*axis/unit;
    vec2 slope=(delta.xy+eye.xy/(-eye.z)*delta.z)*k;
    float lengthPx=length(slope);
    if(lengthPx>.0001)dir=slope/lengthPx;
    float size=clamp(5.*power*k,.51*unitPx,48.);
    extent=vec2(min(155.,lengthPx*1.65+size*1.2),size*3.);
    float p=light.y;
    weight*=pow(p,2.38)*(.27+.52*seed);
    weight*=.44+.56*smoothstep(0.,1.,lengthPx);
    tint=mix(mix(vec3(.54,.37,.86),vec3(.36,.72,1.),light.z),vec3(1.,.64,.35),warm);
    profile=vec3(seed,size,p);
  #else
    float size=(.54+seed*.9)*unitPx+min(k*.026,1.85);
    extent=vec2(size*2.4);
    weight*=power*power*(.08+.88*light.y*light.y);
    tint=mix(mix(vec3(.51,.55,1.),vec3(.87,.94,1.),light.z),vec3(1.,.83,.58),warm);
    profile=vec3(0.);
  #endif
  if(weight<.003){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  q=position.xy;
  tint*=weight*.52;
  vec2 pixel=mat2(dir,vec2(-dir.y,dir.x))*(q*extent);
  clip.xy+=pixel*2./screen*clip.w;
  gl_Position=clip;
}`;

export const webFS=`
varying vec2 q;
varying vec3 tint;
varying vec3 profile;
void main(){
  float d=dot(q,q);
  if(d>1.)discard;
  vec3 col;
  #ifdef DEEP
    float r=sqrt(d),y=q.y*q.y;
    float band=exp(-3.45*q.x*q.x);
    float cloud=band*(.155*exp(-4.6*y)+.39*exp(-44.*y));
    float peak=.50*exp(-6.*d)+1.64*exp(-10.*r);
    float sparkle=pow(profile.y,2.6)*exp(-335.*d);
    float dust=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    cloud*=.87+.26*dust;
    col=tint*mix(cloud,peak,profile.x)+tint*vec3(4.1,3.7,3.4)*sparkle;
  #elif defined(SURVEY)
    float t=profile.y;
    vec2 disk=q*vec2(1.,1./mix(.82,profile.x,t));
    float r=length(disk);
    float bulge=exp(-d*mix(21.,145.,t));
    float arms=1.;
    if(t>.06){
      float a=atan(disk.y,disk.x+.00001);
      arms+=.54*t*cos(a*2.+log(.062+r)*(5.+profile.z*3.))*smoothstep(.023,.16,r);
    }
    col=tint*(bulge*1.24+arms*exp(-7.*r)*1.02+.074*exp(-5.*d));
    col+=tint*vec3(.34,.2,.015)*bulge*t;
  #elif defined(HUB)
    float r=sqrt(d);
    float e=exp(-9.*r);
    col=tint*(.28*exp(-4.8*d)+e*1.9+vec3(2.,1.8,1.54)*exp(-31.*r));
  #elif defined(FILAMENT)
    float band=exp(-3.6*q.x*q.x);
    float y=q.y*q.y;
    float thin=mix(13.,68.,smoothstep(.7,4.,profile.y));
    col=tint*band*(.27*exp(-4.2*y)+.55*exp(-thin*y));
  #else
    col=tint*(1.24*exp(-21.*d)+.11*exp(-5.*d));
  #endif
  gl_FragColor=vec4(col*(1.-smoothstep(.60,1.,d)),1.);
}`;

export const combineVS=`
varying vec2 vUV;
void main(){
  vUV=.5+.5*position.xy;
  gl_Position=vec4(position.xy,.99,1.);
}`;

export const combineFS=`
uniform sampler2D light;
uniform vec2 texel;
varying vec2 vUV;
void main(){
  vec3 c=texture2D(light,vUV).rgb;
  vec2 s=texel*1.65;
  vec3 haze=texture2D(light,vUV+s).rgb+texture2D(light,vUV-s).rgb+
    texture2D(light,vUV+vec2(-s.x,s.y)).rgb+texture2D(light,vUV+vec2(s.x,-s.y)).rgb;
  vec3 energy=c*1.94+.126*haze;
  gl_FragColor=vec4(1.-exp(-energy),1.);
}`;
