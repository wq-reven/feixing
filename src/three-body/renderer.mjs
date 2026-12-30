import {
  Scene,Mesh,PlaneGeometry,SphereGeometry,ShaderMaterial,Vector2,Vector3,BufferAttribute,
  BufferGeometry,AdditiveBlending,NormalBlending,DoubleSide,MathUtils,PerspectiveCamera,Quaternion,DynamicDrawUsage
} from 'three';
import {TAU,starPower} from './dynamics.mjs';

// The portal reuses the solar viewer's context, sky and lights. Only this
// system's stellar meshes, terrain, trails and materials are local to it.
const smooth=(a,b,x)=>MathUtils.smoothstep(x,a,b);
export function makeRenderer({renderer,sky,skyDirection,dpr},maps,spec,TRACK){
  const {surface,flames,glare,grain}=maps;
  const skyEye=new PerspectiveCamera(),alignment=new Quaternion();
  let aligned=false;
  const scene = new Scene();
  const clock={value:0}, size={value:new Vector2(1,1)}, ratio={value:1};
  const quad=new PlaneGeometry(2,2), globe=new SphereGeometry(1,96,64);
  function mesh(geo,options,order=0){
    const o=new Mesh(geo,new ShaderMaterial(options));
    o.frustumCulled=false;
    o.renderOrder=order;
    if(options.side===DoubleSide)o.material.forceSinglePass=true;
    scene.add(o);
    return o;
  }
  // Repeatable variation for the plasma loops on the three stellar surfaces.
  let seed=982432;
  const rand=()=>{seed=(1664525*seed+1013904223)|0;return (seed>>>0)/4294967296};
  const trails=[],suns=[];
  const discs={value:[new Vector3(),new Vector3(),new Vector3(),new Vector3()]};
  // A screen-space ribbon keeps the core of each track sub-pixel smooth.
  function line(i){
    const geo=new BufferGeometry(), p=new Float32Array(TRACK*6),
      tangent=new Float32Array(TRACK*6), ep=new Float32Array(TRACK*4), index=[];
    for(let j=0;j<TRACK;j++){
      ep[j*4]=j;ep[j*4+1]=-1;ep[j*4+2]=j;ep[j*4+3]=1;
      const k=j*2;
      if(j<TRACK-1)index.push(k,k+1,k+2,k+1,k+3,k+2);
    }
    geo.setAttribute('position',new BufferAttribute(p,3).setUsage(DynamicDrawUsage));
    geo.setAttribute('along',new BufferAttribute(tangent,3).setUsage(DynamicDrawUsage));
    geo.setAttribute('tag',new BufferAttribute(ep,2));
    geo.setIndex(index);
    const style=spec[i];
    return mesh(geo,{
      uniforms:{size,discs,ratio,strength:{value:i===3?.98:.66},number:{value:1},shift:{value:0},tint:{value:new Vector3(...style.trail)}},
      transparent:true,depthWrite:false,blending:AdditiveBlending,side:DoubleSide,
      vertexShader:`
        uniform vec2 size;
        uniform float number,shift;
        attribute vec3 along;
        attribute vec2 tag;
        varying float feather,life;
        void main(){
          vec4 c=projectionMatrix*modelViewMatrix*vec4(position,1.);
          vec4 t=projectionMatrix*modelViewMatrix*vec4(along,0.);
          vec2 dir=normalize((t.xy*c.w-c.xy*t.w)*size+vec2(.00000001));
          vec2 normal=vec2(-dir.y,dir.x);
          life=1.-clamp((max(0.,tag.x-1.)+shift)/number,0.,1.);
          float w=4.6;
          c.xy+=normal*tag.y*c.w*2.*w/size;
          gl_Position=c;
          feather=tag.y*w;
        }`,
      fragmentShader:`
        varying float feather,life;
        uniform vec3 tint;
        uniform vec3 discs[4];
        uniform float strength;
        uniform float ratio;
        void main(){
          float x=feather*feather;
          float core=exp(-x/(.24+.26*life+.086/(ratio*ratio)));
          float a=pow(life,1.16)*strength;
          for(int i=0;i<4;i++){
            if(discs[i].z<=0.)continue;
            float dist=length(gl_FragCoord.xy/ratio-discs[i].xy);
            a*=smoothstep(.97,1.24,dist/discs[i].z);
          }
          vec3 col=tint*(core*(.77+.19*life)+.16*exp(-x*.23)) + vec3(.20)*core*pow(life,6.);
          gl_FragColor=vec4(col*a,1.);
        }`
    },-20+i);
  }
  function sun(i){
    const info=spec[i];
    const uniforms={clock,surface,flames,grain,glare,seed:{value:i*1.727+4.29},kind:{value:i},
      halo:{value:new Vector3(...info.halo)},bright:{value:new Vector3(...info.bright)},
      rd:{value:1}, visibility:{value:1},exposure:{value:1}};
    const photosphere=mesh(globe,{uniforms,
      vertexShader:`
        varying vec2 st;
        varying vec3 N,V;
        void main(){
          st=uv;
          vec4 p=modelViewMatrix*vec4(position,1.);
          V=-p.xyz;
          N=normalMatrix*normal;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        uniform sampler2D surface,grain;
        uniform float clock,seed,kind,exposure;
        varying vec2 st;
        varying vec3 N,V;
        void main(){
          float mu=clamp(dot(normalize(N),normalize(V)),0.,1.);
          vec2 p=st;
          float w=sin(3.14159265*p.y);
          float t=clock*.048+seed;
          float q=texture2D(grain,st+vec2(.016*sin(t),.0)).r;
          vec2 flow=vec2(sin(p.y*21.+1.32*t),cos(31.416*p.x+t+q*.64))*w;
          p+=flow*.0017;
          float activity=texture2D(surface,p,-.57).r;
          float plume=texture2D(surface,p+flow*.003+vec2(.003*cos(t+q),.001),-.3).r;
          float secondary=texture2D(surface,vec2(1.-p.x+.042*sin(t*.4),p.y*.85+.075)).r;
          float micro=texture2D(grain,vec2(p.x*2.+.003*sin(t),p.y),-.62).r;
          float hotRegion=smoothstep(.544,.913,activity*.79+plume*.21);
          float spot=(1.-smoothstep(.091,.241,activity+.09*(q-.5)))*.47;
          float granules=.74*(q-.50)+.51*(micro-.5);
          float x=(activity*.74+plume*.26-.448)*1.23+.315*granules+.22*(secondary-.45);
          // Wavelength-dependent limb darkening and a warmer rim.
          float rim=1.-mu;
          float h=clamp(.64+x+.09*hotRegion-.49*rim-.105*rim*rim,.0,1.);
          vec3 low,med,high;
          if(kind<.5){
            low=vec3(.67,.186,.025); med=vec3(1.,.627,.173); high=vec3(1.,.935,.682);
          }else if(kind<1.5){
            low=vec3(.229,.482,.835);med=vec3(.618,.822,1.);high=vec3(.974,.996,1.);
            h=.7*h+.257-.16*rim;
          }else{
            low=vec3(.585,.076,.024);med=vec3(1.,.356,.111);high=vec3(1.,.819,.477);
          }
          vec3 color=mix(low,med,smoothstep(.0,.478,h));
          color=mix(color,high,smoothstep(.365,.862,h));
          color+=vec3(.135,.15,.16)*hotRegion;
          color*=1.-.129*rim-.109*rim*rim;
          color*=1.-spot;
          color+=vec3(.135,.135,.113)*smoothstep(.72,1.,activity)*(.9+.1*sin(t+q*3.));
          gl_FragColor=vec4(color*exposure,1.);
        }`
    },1);
    const corona=mesh(quad,{uniforms,
      depthWrite:false,blending:AdditiveBlending,transparent:true,
      vertexShader:`
        varying vec2 v;
        uniform float rd;
        void main(){
          v=position.xy*1.78;
          vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
          p.xy+=v*rd;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        uniform sampler2D flames;
        uniform float clock,seed,kind;
        uniform vec3 halo,bright;
        varying vec2 v;
        void main(){
          float r=length(v);
          if(r<.965 || r>1.77)discard;
          float t=clock*.217+seed;
          float theta=atan(v.y,v.x);
          float a=theta*.15915494+seed+.0026*t;
          float u=a+.0016*sin(6.*theta+t*1.6)+.00091*cos(14.*theta-t*.87);
          float z=max(.0,r-1.);
          float h=z*(.77+.147*cos(theta*9.-t)+.108*sin(theta*27.+t));
          float plume=texture2D(flames,vec2(u,.97-h),-.42).r;
          float fine=texture2D(flames,vec2(2.*a-.006*t,.97-z*1.70),-.15).r;
          float l=plume*1.08+fine*.32;
          float edge=exp(-z*62.);
          vec3 glow=halo*(.092*edge+.76*l)+bright*(.066*edge+.37*l*l);
          gl_FragColor=vec4(glow*(1.-smoothstep(.42,.77,z)),1.);
        }`
    },3+i);
    const glow=mesh(quad,{uniforms,
      depthWrite:false,depthTest:false,blending:AdditiveBlending,transparent:true,
      vertexShader:`
        varying vec2 v;
        uniform float rd;
        void main(){
          v=position.xy;
          vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
          p.xy+=v*rd*6.25;gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        varying vec2 v;
        uniform float visibility;
        uniform sampler2D glare;
        uniform vec3 halo,bright;
        void main(){
          vec3 p=texture2D(glare,.5+.5*v).rgb;
          p*=p;
          float fade=smoothstep(.0225,.0279,dot(v,v));
          vec3 color=(halo*(p.r+p.b*.46)+bright*p.g)*(.041+.959*fade);
          gl_FragColor=vec4(color*visibility,1.);
        }`
    },11+i);
    const arches=makeProminences(uniforms,i);
    return {photosphere,corona,glow,arches,uniforms};
  }
  // Small bundles of plasma loops in stellar coordinates. The bases move
  // with the surface and the stellar disc hides loops on the far side.
  function makeProminences(uniforms,i){
    const base=[],tangent=[],bend=[],extra=[],indices=[];
    const patches=[[.958,.658],[.448,.428],[.023,.382],[.031,.6],[.242,.413],[.583,.408],[.99,.413],[.656,.402],[.25,.647],[.792,.392],[.518,.371],[.846,.6],[.677,.605],[.286,.444],[.904,.345],[.826,.423],[.016,.309],[.875,.408],[.779,.704],[.13,.663]];
    const steps=27;
    for(const [u,v] of patches){
      const a=u*TAU,b=(1-v)*Math.PI;
      const n=new Vector3(-Math.cos(a)*Math.sin(b),Math.cos(b),Math.sin(a)*Math.sin(b));
      const t=new Vector3(Math.sin(a),0,Math.cos(a)).applyAxisAngle(n,(rand()-.5)*2.55);
      const h=.085+.121*rand(),f=.6+rand()*.9,phase=rand()*TAU;
      for(let j=0;j<7;j++){
        const id=base.length/3,wide=j===6;
        const k=wide?.865:.65+j*.073;
        const drift=rand()*10;
        for(let s=0;s<=steps;s++){
          let r=s/steps,angle=Math.PI*r,off=Math.sin(angle);
          const leg=Math.cos(angle)*h*f*(k+.08*Math.cos(drift));
          for(const side of [-1,1]){
            base.push(...n.toArray());tangent.push(...t.toArray());
            bend.push(leg,off*h*k,Math.cos(angle));
            extra.push(side*(wide?.041:.0047),phase,drift,wide?.076:.23);
          }
          const j0=id+s*2;
          if(s<steps)indices.push(j0,j0+1,j0+2,j0+1,j0+3,j0+2);
        }
      }
    }
    const geo=new BufferGeometry();
    for(let [key,arr,n] of [['position',base,3],['tangentDir',tangent,3],['arch',bend,3],['props',extra,4]]){
      geo.setAttribute(key,new BufferAttribute(new Float32Array(arr),n));
    }
    geo.setIndex(indices);
    const o=mesh(geo,{uniforms,transparent:true,depthWrite:false,blending:AdditiveBlending,side:DoubleSide,
      vertexShader:`
        uniform float clock;
        attribute vec3 tangentDir,arch;
        attribute vec4 props;
        varying float energy,across;
        void main(){
          vec3 bin=cross(position,tangentDir);
          float t=clock*.316+props.y;
          float phase=sin(t)*.5+.5;
          float s=arch.z;
          float wiggle=sin(7.*s+t+props.z)*.063+sin(14.*s-2.*t+props.z)*.035;
          float h=arch.y*(.57+.79*phase+wiggle);
          float x=arch.x+(.19+.18*cos(t))*h;
          vec3 p=position*(.993+h)+tangentDir*x+bin*(h*wiggle+.002*(props.z-5.));
          vec4 view=modelViewMatrix*vec4(p,1.);
          vec3 tangent=normalMatrix*(tangentDir*arch.y-position*s*.14);
          vec2 axis=normalize(vec2(tangent.y,-tangent.x)+vec2(.00001));
          view.xy+=axis*props.x*length(modelMatrix[0].xyz);
          gl_Position=projectionMatrix*view;
          across=sign(props.x);
          float edge=1.-abs(dot(normalize(-view.xyz),normalize(normalMatrix*position)));
          energy=props.w*(.31+.69*phase)*(.8+.2*cos(11.*s+props.z-t))*smoothstep(.23,.89,edge);
        }`,
      fragmentShader:`
        varying float energy,across;
        uniform vec3 halo,bright;
        void main(){ gl_FragColor=vec4((halo+.5*bright)*(1.-abs(across))*energy,1.); }`
    },4+i);
    o.material.forceSinglePass=true;
    return o;
  }


  // LRO LOLA height gradients give the local slope. Three light directions
  // move independently, with inverse-square irradiance before exposure.
  // Subdivide the planet only for close views, then use the existing
  // elevation channel to displace its surface in local space.
  const terrainGlobe=new SphereGeometry(1,384,192);
  const planetUniforms={
    proximity:{value:0},
    clock,rockMap:maps.rock,slopeMap:maps.slope,weather:maps.weather,
    vector:{value:[new Vector3(),new Vector3(),new Vector3()]},
    power:{value:[new Vector3(),new Vector3(),new Vector3()]},
    rd:{value:1}
  };
  const planet=mesh(globe,{uniforms:planetUniforms,
    vertexShader:`
      varying vec3 N,V,T,B;
      varying vec2 st;
      uniform sampler2D slopeMap;
      uniform float proximity;
      void main(){
        float relief=0.;
        if(proximity>0.)relief=(texture2D(slopeMap,uv).b-.48)*.005*proximity;
        vec4 p=modelViewMatrix*vec4(position*(1.+relief),1.);
        vec3 t=normalize(vec3(normal.z,0.,-normal.x)+vec3(.000001,0.,0.));
        N=normalMatrix*normal;T=normalMatrix*t;B=normalMatrix*cross(normal,t);
        V=-p.xyz;st=uv;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform sampler2D rockMap,slopeMap,weather;
      uniform float proximity;
      // Reflect local detail about latitudes away from the poles and keep
      // longitude periodic. Each layer is locked to the rotating terrain.
      vec2 detailUV(vec2 p){
        return vec2(p.x,.16+.68*(1.-abs(fract(p.y*.73529412)*2.-1.)));
      }
      uniform vec3 vector[3],power[3];
      uniform float clock;
      varying vec3 N,V,T,B;
      varying vec2 st;
      void main(){
        vec3 n=normalize(N),eye=normalize(V);
        float mu=clamp(dot(n,eye),.0,1.);
        vec3 slope=texture2D(slopeMap,st,-.42).rgb;
        vec2 grad=(slope.rg-.5)*1.94;
        float rock=texture2D(rockMap,st,-.48).g;
        float dapple=0.;
        if(proximity>.0){
          vec2 u=detailUV(st*5.+vec2(.34,.62));
          vec2 v=detailUV(st*17.+vec2(.67,.3));
          vec2 w=detailUV(st*41.+vec2(.1,.76));
          vec3 mid=texture2D(slopeMap,u,-.38).rgb;
          vec3 fine=texture2D(slopeMap,v,-.32).rgb;
          vec3 grit=texture2D(slopeMap,w,-.28).rgb;
          float plates=texture2D(rockMap,v,-.17).g;
          float gravel=texture2D(rockMap,w,-.17).g;
          float rugged=clamp(.72+1.7*(slope.b-.45),.38,1.12);
          vec2 craters=(mid.rg-.5)*.93+(fine.rg-.5)*.68+(grit.rg-.5)*.39;
          grad=mix(grad,.49*grad+craters*rugged,proximity);
          dapple=(plates-.66)*.63+(gravel-.65)*.32+(fine.b-.48)*.42;
          rock=clamp(rock+proximity*dapple*.47,.1,1.);
        }
        vec3 rockN=normalize(n+normalize(T)*grad.x+normalize(B)*grad.y);
        float latitude=abs(st.y-.5)*2.;
        float frost=smoothstep(.59,.86,latitude+.38*(slope.b-.46)+.22*(rock-.62));
        float basin=1.-smoothstep(.285,.4,slope.b*.69+rock*.31-.092);
        vec3 regolith=mix(vec3(.123,.10,.091),vec3(.50,.345,.23),smoothstep(.4,.91,rock));
        regolith=mix(regolith,vec3(.032,.066,.098),basin);
        regolith=mix(regolith,vec3(.53,.64,.69),frost);
        float relief=clamp(.8+(rock-.7)*2.12+.36*(slope.b-.5),.24,1.32);
        vec2 c=st+vec2(clock*.0035,.0);
        float cloud=texture2D(weather,c,-.4).r;
        cloud=smoothstep(.13,1.,cloud)*.81*(1.-.66*proximity);
        vec3 radiance=vec3(.0),air=vec3(.0);
        for(int i=0;i<3;i++){
          vec3 light=mat3(viewMatrix)*vector[i];
          float sun=dot(n,light);
          float diffuse=max(0.,dot(rockN,light))*smoothstep(-.042,.11,sun);
          float wrap=max(0.,(sun+.08)/1.08);
          float scatter=pow(1.-mu,3.2);
          vec3 lit=power[i];
          vec3 albedo=regolith*relief;
          float shine=pow(max(0.,dot(n,normalize(light+eye))),72.)*.57;
          vec2 shadowDirection=vec2(dot(light,normalize(T)),dot(light,normalize(B)));
          float shadow=texture2D(weather,c+shadowDirection*.0028).r;
          vec3 land=albedo*(.86*diffuse+.14*wrap);
          land+=vec3(.94,.89,.8)*shine*basin*(1.-frost)*smoothstep(.0,.11,sun);
          land*=1.-.48*shadow;
          vec3 clouds=vec3(.89,.884,.90)*pow(wrap,.82);
          radiance+=lit*mix(land,clouds,cloud);
          float forward=pow(max(0.,dot(-eye,light)),4.);
          float horizon=pow(max(0.,sun*.72+.28),1.2);
          air+=lit*vec3(.115,.33,.68)*(scatter*.99+.028+forward*(.185+scatter*.48))*horizon;
          air+=vec3(.32,.593,.98)*lit*pow(1.-mu,8.)*smoothstep(-.38,.15,sun);
        }
        radiance+=air+vec3(.00065,.00106,.0023)*(.68+relief*.48+cloud*.61);
        // Keep the night side readable at low altitude. Cool diffuse
        // fill and rock-scale occlusion complement the three direct lights.
        if(proximity>0.){
          float skyLight=clamp(.47+dot(grad,vec2(-.66,.89)),0.,1.);
          float ao=clamp(.78+dapple+(.52*slope.b-.25),.26,1.38);
          vec3 mineral=mix(vec3(.54,.57,.67),vec3(.93,.84,.75),smoothstep(.28,.68,slope.b));
          vec3 dusk=vec3(.054,.074,.106)*mineral*(.085+1.18*skyLight*skyLight)*ao;
          radiance+=proximity*dusk*(.67+.54*relief);
          radiance*=1.+proximity*.4*clamp(dapple,-.6,.48);
        }
        vec3 exposed=1.-exp(-radiance*1.52);
        gl_FragColor=vec4(pow(exposed,vec3(.46)),1.);
      }`
  },1);
  const atmosphere=mesh(quad,{
    uniforms:planetUniforms, depthWrite:false,blending:AdditiveBlending,transparent:true,
    vertexShader:`
      varying vec2 d;
      uniform float rd;
      void main(){
        d=position.xy*1.23;
        vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
        p.xy+=d*rd;gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform vec3 vector[3],power[3];
      varying vec2 d;
      void main(){
        float h=max(0.,length(d)-1.);
        vec3 c=vec3(.008,.024,.052);
        for(int i=0;i<3;i++){
          vec3 l=mat3(viewMatrix)*vector[i];
          c+=power[i]*smoothstep(-.29,.83,dot(normalize(d),l.xy))*vec3(.3,.56,.98);
        }
        gl_FragColor=vec4(sqrt(c)*(.48*exp(-h*86.)+.126*exp(-h*18.)),1.);
      }`
  },8);
  const lightColors=[new Vector3(1,.644,.355),new Vector3(.46,.68,1),new Vector3(1,.283,.091)];
  const irr=new Float32Array(3);
  function lightPlanet(points,approach){
    const p=points[3];
    const close=approach?smooth(6.6,12.8,approach.step):0;
    planet.geometry=close>.12?terrainGlobe:globe;
    planetUniforms.proximity.value=close;
    planet.position.copy(p.world);
    planet.scale.setScalar(p.radius);
    planet.rotation.set(.13,clock.value*.147+1.35,-.31,'ZXY');
    atmosphere.position.copy(p.world);
    planetUniforms.rd.value=p.radius;
    let total=0;
    for(let i=0;i<3;i++){
      const delta=planetUniforms.vector.value[i].subVectors(points[i].world,p.world);
      irr[i]=starPower[i]/Math.max(.001,delta.lengthSq());
      total+=irr[i];delta.normalize();
    }
    const exposure=1.65/(.21+total);
    for(let i=0;i<3;i++){
      planetUniforms.power.value[i].copy(lightColors[i]).multiplyScalar(irr[i]*exposure);
    }
  }


  // An unresolved source is sampled as one small antialiased point. It
  // remains anchored to the body's depth. Neither the mesh nor its orbit
  // gets an artificial minimum radius, and the point fades away up close.
  const specks=[[1,.86,.57],[.72,.87,1],[1,.57,.34],[.74,.97,1]].map((rgb,i)=>
    mesh(quad,{
      transparent:true,depthWrite:false,blending:i===3?NormalBlending:AdditiveBlending,
      uniforms:{size,ratio,ink:{value:new Vector3(...rgb)},opacity:{value:0},radius:{value:0},bloom:{value:0}},
      vertexShader:`
        varying vec2 p;
        uniform vec2 size;
        uniform float ratio,radius,bloom;
        void main(){
          p=position.xy*(1.15+1./ratio+13.*bloom);
          vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.);
          c.z+=radius;
          gl_Position=projectionMatrix*c;
          gl_Position.xy+=p*2.*gl_Position.w/size;
        }`,
      fragmentShader:`
        varying vec2 p;
        uniform vec3 ink;
        uniform float ratio,opacity,bloom;
        void main(){
          float edge=.62/ratio;
          float a=1.-smoothstep(1.06-edge,1.06+edge,length(p));
          float r2=dot(p,p);
          float light=bloom*(.67*exp(-r2*.16)+.24*exp(-r2*.034));
          gl_FragColor=vec4(ink,opacity*a+light);
        }`
    },16));
  for(let i=0;i<3;i++){trails.push(line(i));suns.push(sun(i));}
  trails.push(line(3));
  return {
    dispose(){
      const geometry=new Set([globe,quad,terrainGlobe]);
      scene.traverse(o=>{
        if(o.geometry)geometry.add(o.geometry);
        if(o.material)o.material.dispose();
      });
      for(const g of geometry)g.dispose();
      scene.clear();
    },
    resize(w,h,density){
      size.value.set(w,h);ratio.value=dpr.value=density;
      renderer.setDrawingBufferSize(w,h,density);
    },
    render(cam,points,show,elapsed,bg,follow,approach,trueScale,passage,departing){
      clock.value=elapsed;
      lightPlanet(points,approach);
      const resolvedLight=smooth(.44,.59,passage);
      const bloom=resolvedLight*(1-smooth(.67,.86,passage));
      const paths=smooth(.73,.95,passage)*(1-smooth(.01,.13,departing));
      for(let i=0;i<4;i++){
        const p=points[i],o=suns[i],dot=specks[i];
        const resolved=(!trueScale&&passage===1)||p.r>.64;
        if(o)o.arches.visible=o.photosphere.visible=o.corona.visible=resolved;
        else planet.visible=atmosphere.visible=resolved;
        const luminous=i!==3&&bloom>0;
        dot.visible=(trueScale||passage<1)&&p.depth>cam.near&&p.depth<cam.far&&(p.r<1.34||luminous);
        if(dot.visible){
          dot.position.copy(p.world);
          dot.material.uniforms.bloom.value=luminous?bloom:0;
          dot.material.uniforms.opacity.value=(i===3?paths:resolvedLight)*(1-smooth(.62,1.34,p.r));
          dot.material.uniforms.radius.value=p.drawRadius;
        }
        if(p.depth>cam.near&&p.depth<cam.far)discs.value[i].set(p.x,size.value.y-p.y,p.r);
        else discs.value[i].set(0,0,0);
        if(o){
          o.photosphere.position.copy(p.world);
          o.photosphere.scale.setScalar(p.drawRadius);
          o.photosphere.rotation.set(.21+i*.23,elapsed*(.041+i*.012)+[1.46,3.856,5.5][i],i*.67-.26,'ZXY');
          o.arches.position.copy(p.world);
          o.arches.quaternion.copy(o.photosphere.quaternion);
          o.arches.scale.setScalar(p.drawRadius);
          o.glow.position.copy(p.world);o.corona.position.copy(p.world);
          o.uniforms.rd.value=p.drawRadius;
          o.uniforms.visibility.value=resolvedLight*p.light*(follow===3?.56:1.)*(1-planetUniforms.proximity.value);
          o.uniforms.exposure.value=follow===i?.954:1;
        }
        let trail=trails[i];

        trail.visible=show&&follow!==3&&paths>0;
        if(trail.visible){
          trail.material.uniforms.strength.value=(i===3?.98:.66)*paths;
          const count=p.history.length;
          const attr=trail.geometry.attributes, set=attr.position.array, tan=attr.along.array;
          const rebuild=p.stamp!==trail.stamp;
          trail.stamp=p.stamp;
          const upto=rebuild?count:2;
          for(let j=0;j<upto;j++){
            const prev=p.history[j>0?j-1:0],curr=p.history[j],next=p.history[Math.min(count-1,j+1)];
            for(let k=0;k<3;k++){
              const offset=j*6+k;
              set[offset]=set[offset+3]=curr[k];
              tan[offset]=tan[offset+3]=next[k]-prev[k];
            }
          }
          for(const buf of [attr.position,attr.along]){
            buf.clearUpdateRanges();buf.addUpdateRange(0,upto*6);buf.needsUpdate=true;
          }
          trail.geometry.setDrawRange(0,(count-1)*6);
          trail.material.uniforms.number.value=count-1;
          trail.material.uniforms.shift.value=p.fraction;
        }
      }
      // Keep the sky pointing along the incoming line of sight at entry.
      // The foreground is the original simulation in its own AU frame.
      if(!aligned){
        alignment.copy(skyDirection).multiply(cam.quaternion.clone().invert());
        aligned=true;
      }
      skyEye.quaternion.multiplyQuaternions(alignment,cam.quaternion);
      sky(skyEye,bg,size.value);
      const auto=renderer.autoClear;
      renderer.autoClear=false;
      try{renderer.render(scene,cam)}finally{renderer.autoClear=auto}
    }
  };
}
