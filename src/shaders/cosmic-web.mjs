// Instanced footprints on a common 3D survey. Project both the centre and
// the tangent of each ridge; a head-on filament foreshortens into a knot.
export const webVS=`
attribute vec3 centre;
attribute vec4 light;
#if defined(FILAMENT) || defined(DEEP)
attribute vec3 axis;
#endif
uniform vec2 screen;
uniform float unit,focal,depth,span,opacity,members;
uniform vec3 basin;
varying vec2 q;
varying vec3 tint;
varying vec3 profile;
#ifdef SURVEY
uniform float reach,discs;
varying vec3 field;
#endif
void main(){
  vec4 eye=modelViewMatrix*vec4(centre,1.);
  vec4 clip=projectionMatrix*eye;
  float z=-eye.z/unit;
  float radius=length(centre);
  float sectionWidth=min(.41*span+6.,29.+.103*span);
  // Preserve the same filaments as the view widens. Include the
  // depth of rich groups instead of cutting them at the focal plane.
  float panorama=smoothstep(90.,224.,span);
  #if defined(DEEP)
    sectionWidth=min(.37*span,.29*radius+.118*span+8.);
  #else
    sectionWidth=mix(sectionWidth,min(.63*span+12.,86.+.16*radius),panorama);
    #if defined(FILAMENT)
      sectionWidth*=1.+.86*panorama*light.w;
    #elif defined(HUB)
      float rich=(1.-light.z)*smoothstep(.64,.94,light.y);
      sectionWidth*=1.+.86*panorama*rich;
    #endif
  #endif
  float section=abs(z-depth)/sectionWidth;
  bool outside=section>1.82;
  #ifdef SURVEY
    // The density reconstruction is a slice through the web. During
    // the pullback we can see galaxies far behind that slice as well.
    outside=outside&&(reach==0.||light.z>.5);
  #endif
  if(z<=.01||outside||any(greaterThan(abs(clip.xy),vec2(clip.w*1.32)))){
    gl_Position=vec4(2.,2.,2.,1.);return;
  }
  float k=focal/z;
  float wide=smoothstep(85.,425.,span);
  float local=1.-smoothstep(46.,103.,distance(centre,basin));
  float edge=1.-smoothstep(436.,554.,radius);
  float focus=exp(-1.75*section*section);
  float weight=opacity*edge*focus*smoothstep(.15,.63,z/depth);
  float power=light.x;
  float seed=light.w;
  // Cull the faintest samples before projecting chords or computing
  // the orientation of a disc that would barely reach one colour step.
  #if defined(DEEP)
    weight=opacity*focus*smoothstep(.17,.64,z/depth)*smoothstep(.026,.32,radius/span);
    weight*=smoothstep(207.,352.,radius);
    weight*=1.-smoothstep(11800.,13700.,radius);
    weight*=light.y*light.y*(.55+.69*seed);
    if(weight<.003){gl_Position=vec4(2.,2.,2.,1.);return;}
  #elif defined(FILAMENT)
    if(weight*light.y*light.y<.007){gl_Position=vec4(2.,2.,2.,1.);return;}
  #elif defined(SPECK)
    if(weight*power*power<.002){gl_Position=vec4(2.,2.,2.,1.);return;}
  #endif
  float unitPx=clamp(min(screen.x,screen.y)/855.,.60,1.22);
  float warm=local*(1.-wide*.53);
  vec2 extent;
  vec2 dir=vec2(1.,0.);
  vec3 steel=vec3(.47,.67,1.);
  vec3 gold=vec3(1.,.66,.32);
  #if defined(DEEP) || defined(FILAMENT)
    // Project both endpoints of the chord. Midpoint tangents alone
    // leave gaps where a long thread recedes steeply into the screen.
    vec3 delta=mat3(modelViewMatrix)*axis/unit;
    float tilt=clamp(.5*delta.z/z,-.9,.9);
    vec2 slope=(delta.xy+eye.xy/(-eye.z)*delta.z)*k/(1.-tilt*tilt);
    clip.xy+=slope*tilt/screen*clip.w;
    float len=length(slope);
    if(len>.0001)dir=slope/len;
  #endif
  #ifdef DEEP
    // One radial model. Distant branches are already rooted in the
    // survey before they enter from the sides of the frame.
    float flux=light.y;
    float node=step(.99,power);
    float speck=1.-step(.002,power);
    float angular=radius*k;
    float size=clamp(mix(.041*power,.018,node)*angular,.46*unitPx,30.);
    extent=vec2(min(156.,len*1.58+size*1.42),size*3.1);
    if(node>.5)extent=vec2(size*2.45);
    tint=mix(vec3(.42,.35,.86),vec3(.46,.79,1.),light.z);
    tint=mix(tint,vec3(1.,.70,.43),smoothstep(.82,1.,light.z)*.74);
    profile=vec3(node-speck,seed,size);
    if(speck>.5){
      float a=light.z*6.283185;
      dir=vec2(cos(a),sin(a));
      float major=clamp(1.24*unitPx+angular*.009*flux*flux,1.25*unitPx,15.*unitPx);
      extent=vec2(major,max(1.15*unitPx,major*(.23+.74*fract(seed*23.9))));
      profile.z=major;
      tint=mix(tint,vec3(1.21,.74,.39),.68*smoothstep(.63,.96,seed));
      weight*=1.35;
    }else{
      // A resolved strand is mostly discrete associations. Its glow
      // builds up only as their angular separations become subpixel.
      float resolved=smoothstep(1.05,5.8,size);
      weight*=mix(1.,node>.5?.47:.22,resolved);
      weight*=1.-.93*smoothstep(8.,23.,size);
    }
  #elif defined(SURVEY)
    // Fade galaxies behind the focal plane by depth before returning
    // to the slice. Never draw the nearby catalogue a second time here.
    if(reach>0.&&light.z<.5){
      float depthFalloff=exp(-max(0.,z-depth)*.0051);
      float visibility=reach*depthFalloff*smoothstep(.27,.87,z/depth);
      weight=max(weight,opacity*visibility);
    }
    weight*=1.-smoothstep(243.,310.,radius);
    weight*=mix(.7,1.24,smoothstep(55.,172.,radius));
    weight*=mix(1.,.63,wide)*(.18+.64*power*power);
    weight*=1.-light.z*(1.-smoothstep(5.,36.,span));
    if(weight<.001){gl_Position=vec4(2.,2.,2.,1.);return;}
    float minor=.19+.80*fract(seed*35.24);
    float theta=light.y*6.283185;
    dir=vec2(cos(theta),sin(theta));
    float r=(.009+.057*power*power)*k;
    float size=unitPx*(.67+power*1.05)+min(30.,r*2.8);
    float resolved=smoothstep(2.,8.,size);
    extent=vec2(size*2.45);
    float old=fract(seed*17.01);
    tint=mix(mix(steel,vec3(.93,.94,1.),seed),mix(gold,vec3(1.,.91,.71),seed),clamp(.74*old+.33*warm,0.,1.));
    profile=vec3(minor,resolved,seed);
    field=vec3(0.);
    if(discs>0.){
      vec2 skyDir=dir;
      // One fixed spatial orientation for each entry. The tilt and
      // position angle change with the sightline on manual orbits.
      float u=fract(seed*43.21+light.y*19.71);
      float v=fract(seed*21.13+light.y*11.05);
      float pole=2.*v-1.;
      vec3 normal=normalize(mat3(modelViewMatrix)*vec3(dir*sqrt(max(0.,1.-pole*pole)),pole));
      vec3 sight=normalize(-eye.xyz);
      vec3 axis=cross(normal,sight);
      vec3 tangent=normalize(vec3(sight.z,0.,-sight.x));
      dir=normalize(vec2(dot(axis,tangent),dot(axis,cross(sight,tangent)))+vec2(.000001));
      float facing=abs(dot(normal,sight));
      float thickness=old>.68?.43+.44*u:.07+.17*v;
      float ratio=sqrt(mix(thickness*thickness,1.,facing*facing));
      // Size depends on projected distance. A few larger discs carry
      // visible structure, most only need a compact light profile.
      float scatter=.75+1.16*u+3.64*pow(u,6.);
      float major=clamp((1.28+3.86*power*power)*scatter*pow(.078*k,.72),1.7*unitPx,28.*unitPx);
      major*=mix(1.-.34*light.z,1.59,members);
      float height=max(1.35*unitPx,major*ratio);
      extent=mix(extent,vec2(major,height),discs);
      float hue=fract(light.y*43.61+seed*18.91);
      vec3 young=mix(vec3(.31,.62,1.43),vec3(.86,1.,1.21),smoothstep(.04,.57,hue));
      vec3 mature=mix(vec3(1.31,.91,.53),vec3(1.57,.29,.13),smoothstep(.65,1.,hue));
      vec3 colour=mix(young,mature,smoothstep(.4,.59,hue+.25*step(.68,old)));
      colour=mix(colour,mix(steel,gold,warm),.36*panorama);
      tint=mix(tint,colour,discs);
      weight*=mix(1.,(1.41+1.76*u*u)*(1.-.36*light.z),discs);
      // Evaluate both profiles in their own axes through the handoff.
      // Since the far footprint is circular the basis can then be dropped
      // with no visible rotation, including on a reverse zoom.
      vec2 projected=mat2(dir,vec2(-dir.y,dir.x))*position.xy;
      field=vec3(major,dot(projected,skyDir),dot(projected,vec2(-skyDir.y,skyDir.x)));
      profile.x=ratio;
      field.z/=mix(.82,minor,resolved);
    }
  #elif defined(HUB)
    float mass=light.y;
    float size=clamp(k*light.x*(.74+2.2*mass)*(1.+.59*panorama*rich),1.6*unitPx,116.);
    extent=vec2(size*2.6);
    profile=vec3(mass,size,seed);
    weight*=pow(mass,3.2)*mix(.32+.75*seed,.83,panorama)*mix(1.,.52,light.z);
    weight*=mix(1.,.72+rich*1.57,panorama)*(1.-.70*smoothstep(13.,38.,size));
    tint=mix(mix(vec3(.40,.41,.94),vec3(.66,.86,1.),seed),gold,warm);
    tint=mix(tint,vec3(1.,.90,.73),rich*panorama*.52);
  #elif defined(FILAMENT)
    float size=clamp(5.*power*k,.48*unitPx,40.);
    extent=vec2(min(155.,len*1.62+size*1.22),size*3.);
    float p=light.y;
    weight*=pow(p,2.04)*(.51+.48*seed);
    weight*=.44+.56*smoothstep(0.,1.,len);
    weight*=1.-.33*smoothstep(240.,430.,radius);
    weight*=1.-.93*smoothstep(.55,4.6,size);
    tint=mix(mix(vec3(.54,.37,.86),vec3(.36,.72,1.),light.z),vec3(1.,.64,.35),warm);
    profile=vec3(seed,size,p);
  #else
    float size=(.54+seed*.9)*unitPx+min(k*.026,1.85);
    extent=vec2(size*2.4);
    weight*=power*power*(.08+.88*light.y*light.y);
    tint=mix(mix(vec3(.51,.55,1.),vec3(.87,.94,1.),light.z),vec3(1.,.83,.58),warm);
    float angle=light.z*6.283185;
    dir=vec2(cos(angle),sin(angle));
    float major=unitPx*1.24+min(k*(.14+.56*seed*seed)*power,15.*unitPx);
    float ratio=.19+.80*fract(seed*13.6);
    extent=mix(extent,vec2(major,max(1.25*unitPx,major*ratio)),members);
    weight*=1.+members*(1.81+.92*power);
    vec3 colour=mix(vec3(.37,.64,1.29),vec3(1.21,.74,.42),smoothstep(.22,.86,fract(seed*26.31)+.18*warm));
    tint=mix(tint,colour,members*.82);
    profile=vec3(members,seed,major);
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
#ifdef SURVEY
uniform float discs;
varying vec3 field;
#endif
#if defined(SPECK) || defined(DEEP)
vec3 smallGalaxy(vec2 p,vec3 light,float size,float seed){
  float r=length(p);
  float core=exp(-r*r*(7.+size*size));
  float disc=exp(-4.7*r);
  float resolved=smoothstep(2.4,7.,size);
  if(resolved>.01){
    float wave=2.*atan(p.y,p.x+.0001)+(seed<.5?-1.:1.)*log(.19+r)*4.6;
    disc*=1.+.87*resolved*cos(wave+.64*sin(p.x*7.+seed*6.28));
  }
  return 1.35*disc*light+1.73*core*mix(light,light.bgr,.32*resolved);
}
#endif
void main(){
  float d=dot(q,q);
  if(d>1.)discard;
  vec3 col;
  #ifdef DEEP
    float y=q.y*q.y;
    if(profile.x<-.5){
      col=smallGalaxy(q,tint,profile.z,profile.y);
    }else if(profile.x>.5){
      float peak=.34*exp(-5.*d)+2.68*exp(-11.*sqrt(d));
      float sparkle=exp(-d*min(480.,4.8*profile.z*profile.z));
      col=tint*peak+mix(tint,tint.bgr,.43)*(1.9+.9*profile.y)*sparkle;
    }else{
      float band=exp(-3.75*q.x*q.x);
      float thin=mix(16.,68.,smoothstep(.55,4.,profile.z));
      col=tint*band*(.18*exp(-4.6*y)+.44*exp(-thin*y));
    }
  #elif defined(SURVEY)
    col=vec3(0.);
    if(discs>0.){
      float r=sqrt(d);
      float size=field.x;
      float detail=smoothstep(3.6,11.,size);
      float core=exp(-d*min(360.,9.+.94*size*size));
      float disc=exp(-4.92*r);
      vec3 nucleus=mix(tint,vec3(1.19,1.,.79)*dot(tint,vec3(.34,.49,.17)),.50*detail);
      col=tint*1.25*disc+nucleus*core*1.75;
      float kind=fract(profile.z*17.01);
      if(detail>.001&&kind<.68){
        // The central and off-centre components use the same disc axes.
        // At just a few pixels across, resolve the envelope before arms.
        float seed=profile.z;
        float shape=fract(79.14*seed);
        float edge=1.-smoothstep(.14,.51,profile.x);
        float warp=(shape-.5)*q.x*q.x;
        vec2 p=vec2(q.x,q.y+warp);
        vec3 body;
        if(kind<.18){
          // Clumpy, asymmetric systems; avoid a central spike in every one.
          vec2 h=p-vec2(.13+.24*shape,.065);
          vec2 k=p+vec2(.24,.13-.3*shape);
          float knots=.92*exp(-38.*dot(h,h))+.77*exp(-57.*dot(k,k));
          body=tint*(1.34*exp(-5.4*length(p))+.76*knots)+.69*nucleus*core;
        }else{
          float a=atan(p.y,p.x+.00001),rad=length(p);
          float spin=seed<.5?-1.:1.;
          float bar=smoothstep(.53,.92,fract(39.1*seed));
          float wave=(2.+step(.56,kind))*a+spin*log(.14+rad)*(4.2+5.9*shape)+seed*13.;
          float arm=.5+.5*cos(wave+.78*sin(a+5.*rad)+.38*sin(a*3.-10.*rad));
          float knots=.5+.5*cos(5.*a+17.*rad+seed*54.);
          float ridge=arm*arm*(.43+1.07*knots);
          float contrast=smoothstep(4.,15.,size)*(1.-edge)*(.52+.48*fract(seed*58.));
          float lane=exp(-112.*p.y*p.y);
          vec3 arms=tint*vec3(.82,.99,1.21)*mix(1.24,.39+3.58*ridge,contrast)*exp(-4.92*rad);
          float centre=bar*exp(-12.*p.x*p.x-147.*p.y*p.y);
          vec3 bulge=nucleus*(1.68*core+.39*exp(-8.*r)+.69*centre);
          body=(bulge+arms)*(1.-.74*edge*lane);
        }
        col=mix(col,body,detail);
      }else{
        col+=detail*nucleus*(.92*exp(-10.*r)+.24*core);
      }
    }
    if(discs<1.){
      float t=profile.y;
      vec2 disk=discs>0.?field.yz:q*vec2(1.,1./mix(.82,profile.x,t));
      float ell=length(disk);
      float bulge=exp(-d*mix(21.,145.,t));
      float arms=1.;
      if(t>.06){
        float a=atan(disk.y,disk.x+.00001);
        arms+=.54*t*cos(a*2.+log(.062+ell)*(5.+profile.z*3.))*smoothstep(.023,.16,ell);
      }
      vec3 point=tint*(bulge*1.24+arms*exp(-7.*ell)*1.02+.074*exp(-5.*d));
      point+=tint*vec3(.34,.2,.015)*bulge*t;
      col=mix(point,col,discs);
    }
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
    if(profile.x>0.)col=mix(col,smallGalaxy(q,tint,profile.z,profile.y),profile.x);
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
uniform float haze;
varying vec2 vUV;
void main(){
  vec3 c=texture2D(light,vUV).rgb;
  vec3 energy=c*2.24;
  if(haze>0.){
    vec2 s=texel*1.65;
    vec3 surround=texture2D(light,vUV+s).rgb+texture2D(light,vUV-s).rgb+
      texture2D(light,vUV+vec2(-s.x,s.y)).rgb+texture2D(light,vUV+vec2(s.x,-s.y)).rgb;
    energy=mix(energy,c*1.94+.126*surround,haze);
  }
  gl_FragColor=vec4(1.-exp(-energy),1.);
}`;
