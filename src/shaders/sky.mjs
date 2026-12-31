const skyVS=`
  uniform vec2 extent,shift;
  varying vec3 ray;
  varying vec2 lens;
  void main(){
    // Convert the ray into the same sky frame as the point catalogue.
    // Translation never changes the distant sky.
    lens=position.xy*extent+shift;
    ray=vec3(lens,-1.)*mat3(viewMatrix);
    gl_Position=vec4(position.xy,.99999,1.);
  }`;

const skyFS=`
  uniform samplerCube galaxy;
  uniform sampler2D coreRadiance;
  uniform bool hasCore;
  uniform mat3 skyFromWorld,galacticFromWorld;
  uniform float exposure,solarAngle,sunWeight,uncovered,pixelAngle,flightGlow,darkAdaptation;
  uniform vec2 solarCenter;
  uniform sampler2D glare;
  varying vec3 ray;
  varying vec2 lens;
  const vec3 luma=vec3(.2126,.7152,.0722);

  // A smooth shoulder on the peak channel keeps the colour of bright dust
  // clouds. Leave headroom for the separate additive catalogue pass.
  vec3 compressPeak(vec3 colour){
    float peak=max(colour.r,max(colour.g,colour.b));
    float bright=max(0.,peak-.46);
    return colour*(1.-bright*bright/((.40+bright)*max(.46,peak)));
  }

  // Enhance coherent dust filaments at two scales. Limit the correction by
  // the local signal so faint stars and compression noise stay out of it.
  float cloudDetail(float fine,float middle,float broad){
    float range=.23*min(middle,broad)+.001;
    float structure=clamp((middle-broad)*.41,-range,range);
    float edge=clamp(fine-middle,-range,range);
    float strength=smoothstep(.006,.065,broad);
    return fine+max(-.32*fine,structure+edge*(.08+.12*strength));
  }

  void main(){
    vec3 V=normalize(ray);
    vec3 direction=skyFromWorld*V;
    vec3 original=textureCube(galaxy,direction,-.12).rgb;
    vec3 neighbourhood=textureCube(galaxy,direction,2.45).rgb;
    float lum=dot(original,luma),local=dot(neighbourhood,luma);
    float residual=lum-local;
    float limit=.17*min(local,lum);
    float contrast=clamp(residual*.31,-limit,limit);
    vec3 background=original*(.93+.16*smoothstep(.016,.16,local)+contrast/max(lum,.023));
    vec3 g=galacticFromWorld*V;
    // Recover faint outer-disc detail from the existing panorama as the
    // solar glare recedes. Only the exposure changes, never the sky ray.
    float faint=(1.-smoothstep(.021,.084,local))*(1.-smoothstep(.055,.33,abs(g.y)));
    background+=min(neighbourhood,original)*2.3*darkAdaptation*faint;
    // The 16K Galactic map is centred on l=0 and increases to the left.
    // Use its star-subtracted radiance, not a circular glow over the dust.
    if(hasCore&&g.z<-.63&&abs(g.y)<.43){
      vec2 uv=.5+vec2(atan(g.x,-g.z)*.63661977237,asin(g.y)*1.13176848421);
      vec2 margin=.5-abs(uv-.5);
      float mask=smoothstep(.002,.157,margin.x)*smoothstep(.002,.19,margin.y);
      // Derive all scales from the same pixel footprint, including when
      // zoomed beyond one native texel per pixel.
      vec2 size=vec2(textureSize(coreRadiance,0));
      vec2 dx=dFdx(uv)*size,dy=dFdy(uv)*size;
      float level=.5*log2(max(1.,max(dot(dx,dx),dot(dy,dy))));
      float fine=textureLod(coreRadiance,uv,max(0.,level-.09)).r;
      float middle=textureLod(coreRadiance,uv,level+1.45).r;
      float broad=textureLod(coreRadiance,uv,level+4.0).r;
      // At native resolution a little mid-band signal suppresses grain
      // that would otherwise grow into visible blocks under magnification.
      fine=mix(fine,middle,.14*(1.-smoothstep(0.,.95,level)));
      float diffuse=cloudDetail(fine,middle,broad);
      diffuse*=1.03+.34*smoothstep(.026,.25,middle);
      // Sample the slowly changing colour separately from luminance. This
      // prevents a single star from tinting the dust at its own position.
      vec3 chroma=mix(original,neighbourhood,.65);
      vec3 hue=(chroma+.032)/(dot(chroma,luma)+.032);
      vec3 detail=diffuse*mix(vec3(1.),hue,.85);
      vec3 stars=max(original-max(detail*1.16,neighbourhood*1.13),vec3(0.));
      background=mix(background,detail+stars*.82,mask*.84);
    }
    background=compressPeak(background)*exposure;
    // Project the centre only. A common focal length for both axes keeps
    // the disk and its halo circular even far from the optical axis.
    vec2 radial=lens-solarCenter;
    if(sunWeight>0.&&dot(radial,radial)<.41){
      float d=length(radial);
      float a=solarAngle;
      float aa=pixelAngle*.76;
      float disc=1.-smoothstep(a-aa,a+aa,d);
      float mu=sqrt(max(0.,1.-(d*d)/(a*a)));
      // Keep the small, distant disk luminous right up to the limb. Most
      // of the warm colour belongs to the glare outside its true radius.
      vec3 photosphere=mix(vec3(1.,.922,.783),vec3(1.,.998,.967),sqrt(mu));
      // Preserve sub-pixel point sources on the outer planets. The optical
      // glow dims as the near planet covers the stellar disk.
      float width=max(a,pixelAngle*1.15);
      float q=d/width;
      float size=max(width*9.,.064+width*3.6);
      vec3 rays=texture2D(glare,.5+radial/(size*2.)).rgb;
      rays*=rays;
      float fade=1.-smoothstep(.76,1.,d/size);
      float energy=clamp(.40+sqrt(a)*4.4,.43,1.02);
      float aureole=(rays.r+.44*rays.b+.128*rays.g)*fade;
      vec3 gold=vec3(1.,.69,.39);
      vec3 glint=gold*(aureole*.94+.189*exp(-d/(.037+width*4.)));
      glint+=vec3(1.,.898,.749)*(.79*exp(-max(0.,q-1.)*2.12)+.27*exp(-q*.42));
      glint+=vec3(.45,.562,.787)*(.038*exp(-d/(.104+width*5.))+.145*exp(-q*.89));
      glint+=vec3(1.,.78,.48)*.118*exp(-abs(radial.y)/max(aa*1.3,width*.225)-d/(size*.52));
      if(flightGlow>0.){
        // Camera glare around a small white solar disk viewed in vacuum.
        // Keep its angular radius independent of the optical scatter.
        float spread=.065+min(.18,25.*a);
        vec3 spikes=texture2D(glare,.5+radial/(2.*spread)).rgb;
        spikes*=spikes;
        float star=dot(spikes,vec3(.66,.18,.44))*(1.-smoothstep(.63,1.,d/spread));
        float core=1.68*exp(-1.05*max(0.,q-1.))+.44*exp(-.25*q);
        float veil=.28*exp(-d/(.21*spread))+.082*exp(-d/(.85*spread));
        float streak=exp(-abs(radial.y)/max(aa,width*.16)-d/(.72*spread));
        vec2 blade=abs(mat2(.866,.5,-.5,.866)*radial);
        float gap=min(blade.x,min(abs(.5*blade.x-.866*blade.y),abs(radial.x)));
        float beam=exp(-gap/(aa+width*.20+.006*d)-d/(.45*spread));
        // Keep the warm central scatter and a much fainter cool outer
        // halo. The source texture supplies the fine radial structure.
        glint=vec3(1.,.982,.955)*(core+star+.34*beam)+vec3(1.,.91,.785)*veil+
          vec3(.60,.78,1.)*(.22*streak+.056*exp(-d/.18));
      }
      glint*=energy*uncovered*(1.-smoothstep(.4,.64,d));
      glint*=1.-.982*disc;
      float pin=exp(-q*q*1.6)*(1.-smoothstep(.0001,pixelAngle*1.5,a));
      vec3 source=mix(background,photosphere,max(pin,disc));
      background=mix(background,source+glint,sunWeight);
    }
    gl_FragColor=vec4(background,1.);
  }`;

const starsVS=`
  attribute vec4 starlight;
  uniform vec2 extent,shift;
  uniform float dpr,exposure,sunWeight,solarAngle,catalogueWeight;
  uniform vec2 solarCenter;
  varying vec4 light;
  varying vec3 profile;
  void main(){
    // Exact inverse of skyVS, also when the comparison view is orthographic.
    vec3 d=mat3(viewMatrix)*position;
    gl_Position=vec4((d.xy+d.z*shift)/extent,-d.z*.99999,-d.z);
    float m=starlight.a;
    float span=4.+11.*m*m+2.1*m;
    gl_PointSize=span*dpr;
    // Convolve the optical spot with the pixel footprint. A lower bound
    // in physical pixels keeps dim points steady between pixel centres.
    float r=.31+.48*m;
    float width=max(r*r+.08333/(dpr*dpr),.266/(dpr*dpr));
    float reference=.318+.565*m;
    profile=vec3(span,.5/width,(reference*reference+.08333)/width);
    float source=smoothstep(.001,solarAngle+.028,length(d.xy/max(.001,-d.z)-solarCenter)-solarAngle);
    float response=(.44+.63*exposure)*smoothstep(.04,.52,exposure)*catalogueWeight;
    light=vec4(starlight.rgb*mix(1.,source,sunWeight)*response*(1.1-.085*m),m);
  }`;
const starsFS=`
  varying vec4 light;
  varying vec3 profile;
  void main(){
    vec2 q=(gl_PointCoord-.5)*profile.x;
    float d=dot(q,q),m=light.a;
    float core=exp(-d*profile.y)*profile.z;
    float halo=(.021+.112*m)*exp(-d/(1.1+4.4*m*m));
    halo+=.022*m*m*exp(-d/(5.+21.*m*m));
    vec3 tint=mix(light.rgb,vec3(dot(light.rgb,vec3(.2126,.7152,.0722))),.21*m*min(1.,core));
    // Taper only the peak of a bright star so the additive colour survives.
    float peak=max(tint.r,max(tint.g,tint.b))*core;
    float bright=max(0.,peak-.64);
    core*=1.-bright*bright/((.22+bright)*max(.64,peak));
    gl_FragColor=vec4(tint*core+light.rgb*halo,1.);
  }`;

export {skyVS,skyFS,starsVS,starsFS};
