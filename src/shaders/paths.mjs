export const orbitVS=`
    uniform vec3 p,q;
    uniform vec2 screenSize;
    uniform float e,highlight;
    varying float across,along;
    attribute float phase;
    void main(){
      vec3 pos=(position.x-e)*p+position.y*q;
      vec3 tangent=position.x*q-position.y*p;
      vec4 c=projectionMatrix*modelViewMatrix*vec4(pos,1.);
      vec4 t=projectionMatrix*modelViewMatrix*vec4(tangent,0.);
      vec2 dir=normalize((t.xy*c.w-c.xy*t.w)*screenSize);
      vec2 normal=vec2(-dir.y,dir.x);
      c.xy+=normal*position.z*(2.0+highlight*.65)*c.w/screenSize;
      gl_Position=c;
      along=phase;across=position.z;
    }`;

export const orbitFS=`
    uniform vec3 tint;
    uniform float opacity,highlight,phaseNow;
    varying float across,along;
    void main(){
      float behind=fract(phaseNow-along);
      float trail=exp(-behind*19.);
      float alpha=(1.-smoothstep(.06,1.,abs(across)))*opacity;
      vec3 base=mix(vec3(.57,.67,.82),tint,.11+highlight*.64);
      vec3 color=mix(base,tint,trail*.9);
      gl_FragColor=vec4(color,alpha*(.37+.47*trail+.39*highlight));
    }`;

export const journeyVS=`
attribute vec3 slope;
attribute vec2 pathInfo;
uniform vec2 screenSize;
uniform float progress,weight;
varying float across,life;
void main() {
  vec4 v=projectionMatrix*modelViewMatrix*vec4(position,1.);
  vec4 t=projectionMatrix*modelViewMatrix*vec4(slope,0.);
  vec2 d=normalize((t.xy*v.w-v.xy*t.w)*screenSize+vec2(.0000001));
  float u=pathInfo.x;
  life=1.-clamp((u+progress*step(.5,u))/736.,0.,1.);
  across=pathInfo.y*5.;
  v.xy+=vec2(-d.y,d.x)*across*weight*2.*v.w/screenSize;
  gl_Position=v;
}`;
export const journeyFS=`
varying float across,life;
uniform vec3 color;
uniform float opacity,hot;
void main() {
  float x=across*across;
  float head=pow(life,10.);
  float core=exp(-x/(.19+.24*life+.1*hot));
  float glow=exp(-x*.27);
  float energy=opacity*pow(life,1.36);
  vec3 radiance=(color*(.60+.28*life)+vec3(.20)*head)*core;
  radiance+=color*(.12+.11*head+.14*hot)*glow;
  gl_FragColor=vec4(radiance*energy*(1.+hot*.8),1.);
}`;

export const dustVS=`
    uniform vec3 displacement;
    attribute vec2 info;
    varying vec3 tint;
    uniform float opacity,dpr;
    void main(){
      vec3 rel=mod(position-displacement+280.,560.)-280.;
      vec4 view=modelViewMatrix*vec4(rel,1.);
      float a=1.-smoothstep(190.,280.,length(rel));
      float nearFade=smoothstep(20.,145.,-view.z);
      gl_Position=projectionMatrix*view;
      gl_PointSize=clamp((1.4+info.y*2.1)*420./max(1.,-view.z),1.,9.)*dpr;
      tint=mix(vec3(.64,.77,1.),vec3(1.,.85,.7),info.x)*a*nearFade*opacity*(.18+.46*info.y);
    }`;

export const dustFS=`
    varying vec3 tint;
    void main(){
      vec2 d=gl_PointCoord-.5;
      gl_FragColor=vec4(tint*exp(-dot(d,d)*14.),1.);
    }`;
