// Deterministic catalogues shared by the worker and the local fallback.
// These calculations only need raw pixels and numbers, never a WebGL context.
const TAU=Math.PI*2;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
function smoothstep(x,a,b){
  const t=clamp((x-a)/(b-a),0,1);
  return t*t*(3-2*t);
}
function randomStream(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
// A small, seamless set of correlated octave fields for gas and dust.
// Construct once, then filter in hardware along each line of sight.
function turbulence(){
  const side=256,count=side*side,rnd=randomStream(193776);
  const raw=new Uint8Array(count*4);
  const f=new Float32Array(count);
  for(let c=0;c<3;c++){
    f.fill(0);
    for(let n=4;n<=side;n*=2){
      const g=Float32Array.from({length:n*n},()=>rnd()-.5);
      const amp=Math.pow(4/n,.48);
      for(let j=0;j<side;j++){
        const v=j*n/side,y=Math.floor(v),b=smoothstep(v-y,0,1);
        const k=y*n,k2=(y+1)%n*n;
        for(let i=0;i<side;i++){
          const u=i*n/side,x=Math.floor(u),x2=(x+1)%n,a=smoothstep(u-x,0,1);
          f[i+j*side]+=amp*((g[k+x]*(1-a)+g[k+x2]*a)*(1-b)+(g[k2+x]*(1-a)+g[k2+x2]*a)*b);
        }
      }
    }
    for(let i=0;i<count;i++)raw[4*i+c]=clamp(128+f[i]*130,0,255);
  }
  // The spare channel stores sparse unresolved associations. Sharing the
  // mip chain averages their flux as a disc recedes, without point shimmer.
  for(let i=0;i<count;i++)raw[4*i+3]=255*rnd()**12;
  return raw;
}
function points(count,fill){
  const pos=new Float32Array(count*3),light=new Float32Array(count*4);
  const rand=randomStream(599+count);
  for(let i=0;i<count;i++)fill(pos,i*3,light,i*4,rand,i);
  return {pos,light};
}
function oort(LY){
  return points(36400,(p,j,c,k,r)=>{
    // A flattened inner component transitions into a spherical outer cloud.
    // With spherical coordinates sample uniform sin(latitude), not latitude.
    const radius=2000*Math.pow(50,r()**.78)/LY;
    const f=smoothstep(radius*LY,3000,24000);
    const h=(2*r()-1)*(.15+.85*f),a=r()*TAU;
    const rho=radius*Math.sqrt(1-h*h);
    p[j]=rho*Math.cos(a);p[j+1]=radius*h;p[j+2]=rho*Math.sin(a);
    // Retain the exact same positions and random stream. A visible proxy
    // for an icy nucleus is vastly larger than its physical diameter.
    const seed=r(),size=seed**3;
    c[k]=radius;c[k+1]=radius*(.00036+.0026*size);
    c[k+2]=seed;c[k+3]=size;
  });
}
function remote(){
  return points(39600,(p,j,c,k,r)=>{
    const y=r()*2-1,s=Math.sqrt(1-y*y),a=TAU*r();
    p[j]=s*Math.sin(a);p[j+1]=y;p[j+2]=s*Math.cos(a);
    const b=r()**9,t=r();
    c[k]=.43+.36*t;c[k+1]=.58;c[k+2]=.83-.39*t;c[k+3]=b;
  });
}
// Beyond the 85 pc catalogue, sample the unresolved stellar populations
// in six distance bands. Their positions stay fixed on every approach.
// Only a local portion of each band is used for foreground parallax.
function passage(){
  const batch=24576;
  const stars=points(6*batch,(p,j,c,k,r,i)=>{
    const radius=280*2**(Math.floor(i/batch)+r());
    const a=TAU*r(),h=2*r()-1,rho=radius*Math.sqrt(1-h*h);
    p[j]=rho*Math.cos(a);p[j+1]=h*radius;p[j+2]=rho*Math.sin(a);
    const warm=r(),power=r()**2.4;
    // Above the disc the thinner population blends into the halo.
    const flux=(.48+.52*r())*(1-.67*smoothstep(Math.abs(p[j+1]),700,6200));
    c[k]=(.68+.50*warm)*flux;
    c[k+1]=(.90+.13*Math.sin(warm*Math.PI)-.19*warm)*flux;
    c[k+2]=(1.19-.63*warm)*flux;
    c[k+3]=power;
  });
  return {...stars,batch};
}
// Statistical tracers between the edge of HYG and the whole disc. Sample
// the colour and brightness of the same arms as the diffuse stellar light.
export function associations(pixels,R0){
  // Group some of the original tracer budget into loose associations.
  // Choose blue, luminous ridges of the reconstruction at each radius.
  // Use an independent stream so the stellar passage near the Sun stays
  // identical, including at reduced render densities.
  const random=randomStream(68721);
  const address=(x,z)=>4*(Math.floor(256+x*512/130462.4)+512*Math.floor(256+z*512/130462.4));
  const groups=Array.from({length:1260},()=>{
    const radius=14000+random()*38000;
    let bright=-Infinity,x,z;
    for(let i=0;i<7;i++){
      const a=TAU*random(),u=radius*Math.cos(a),v=radius*Math.sin(a);
      const ix=address(u,v),score=2.2*pixels[ix+2]-pixels[ix];
      if(score>bright){bright=score;x=u;z=v}
    }
    return {x,z,y:(random()-.5)*470,size:155+random()*570,red:random()<.12};
  });
  return points(96000,(p,j,c,k,r)=>{
    const near=r()<.37;
    const radius=near?125*Math.pow(88,r()):56000*Math.sqrt(r());
    const theta=TAU*r();
    let x=radius*Math.cos(theta),z=radius*Math.sin(theta)+(near?R0:0);
    const power=r()**5;
    const height=near?Math.min(radius*.68,470):(.2+.8*r())*1340;
    const u=r();
    let y=(u+r()+r()-1.5)*height;
    if(near&&radius<920){
      // In the catalogue overlap, sample a 3D radius, not the distance
      // from the Galactic pole axis. A cylindrical exclusion is visible
      // as a circular hole when looking down onto the solar neighbourhood.
      const spherical=1-smoothstep(radius,280,920);
      const h=2*u-1;
      const planar=radius*Math.sqrt(1-h*h*spherical);
      x=planar*Math.cos(theta);z=planar*Math.sin(theta)+R0;
      y+=(radius*h-y)*spherical;
    }
    const knot=!near&&random()<.34?groups[Math.floor(random()*groups.length)]:null;
    if(knot){
      const a=random()*TAU,offset=knot.size*random()**.75;
      x=knot.x+Math.cos(a)*offset;z=knot.z+Math.sin(a)*offset;
      y=knot.y+(random()-.5)*knot.size*.48;
    }
    p[j]=x;p[j+1]=y;p[j+2]=z-R0;
    const t=address(x,z);
    const b=pixels[t+2]/255,a=pixels[t]/255;
    const intensity=(near?.51:.015)+Math.min(.82,3.9*Math.pow((b+a)*.5,1.4));
    const blue=r()+(b-a)*1.42>.44;
    c[k]=(blue?.63:1.09)*intensity;
    c[k+1]=(blue?.85:.79)*intensity;
    c[k+2]=(blue?1.23:.54)*intensity;
    c[k+3]=power;
    if(knot){
      const flux=(.16+intensity*.48)*(.26+.74*smoothstep(Math.hypot(x,z),13500,25200));
      c[k]=(knot.red?1.39:.64)*flux;c[k+1]=(knot.red?.50:.88)*flux;
      c[k+2]=(knot.red?.68:1.32)*flux;
      c[k+3]=.18+.82*Math.sqrt(power);
    }
  });
}

// Draw from the same face-on reconstruction as the volume. Weight the blue
// ridges against their own neighbourhood, so that the bright bulge does not
// collect most of the samples. Each of three passes covers the whole disc,
// so lower quality settings can draw just the first one or two.
function spiralStars(pixels,R0){
  const side=512,cell=130462.4/side,batch=81920,count=3*batch;
  const sum=new Float64Array(side*side),young=new Float32Array(side*side);
  const neighbours=[-9,9,-9*side,9*side,-6*side-6,-6*side+6,6*side-6,6*side+6];
  let total=0;
  for(let i=0;i<sum.length;i++){
    const x=(i%side+.5-side/2)*cell,z=((i/side|0)+.5-side/2)*cell;
    const r=Math.hypot(x,z);
    if(r>4200&&r<58500){
      const b=pixels[4*i+2],red=pixels[4*i];
      let background=0;
      for(const offset of neighbours)background+=pixels[(i+offset)*4+2];
      const contrast=b-background/8;
      const ridge=smoothstep(contrast,-10,24);
      const blue=smoothstep(b-red+.56*contrast,-21,16);
      const arm=young[i]=blue*(.25+.75*ridge);
      const edge=smoothstep(r,4200,15400)*(1-smoothstep(r,43500,58500));
      const local=1-smoothstep(Math.hypot(x,z-R0),3500,20100);
      total+=edge*clamp((b-6)/108,0,1)*(.061+.15*ridge+1.47*arm*arm)*(1+1.15*local);
    }
    sum[i]=total;
  }
  const random=randomStream(375091);
  const pos=new Float32Array(count*3),light=new Uint8Array(count*4);
  // Walk cumulative light in order. This also batches nearby fragments
  // together for blending, avoiding random writes across the framebuffer.
  let lo=0;
  for(let i=0;i<count;i++){
    const step=i%batch;
    if(!step)lo=0;
    const value=(step+random())*total/batch;
    while(lo<sum.length-1&&sum[lo]<=value)lo++;
    // Scatter along the local arm tangent, about 1 part inward for
    // 4 parts around the centre in the reconstruction. Keep the dust
    // lanes between arms clear. Use the same warp as the stellar volume.
    const u=(lo%side-side/2+random()+random()-.5)*cell;
    const v=((lo/side|0)-side/2+random()+random()-.5)*cell;
    const along=(random()+random()-1)*1770/Math.hypot(u,v);
    const x=u-along*(v+.25*u),z=v+along*(u-.25*v);
    const r=Math.hypot(x,z),arm=young[lo];
    const warp=670*smoothstep(r,34000,61000)*(x-.5*z)/r;
    pos[3*i]=x;
    pos[3*i+1]=warp+(random()+random()+random()-1.5)*(840-576*arm);
    pos[3*i+2]=z-R0;
    const warm=random()*(1-.63*arm),flux=.55+.45*random();
    light[4*i]=(146+107*warm)*flux;
    light[4*i+1]=(200+25*Math.sin(warm*Math.PI)-22*warm)*flux;
    light[4*i+2]=(255-133*warm)*flux;
    light[4*i+3]=255*random()**3.6;
  }
  return {pos,light};
}

// A seeded sample of the bulge, nuclear stellar disc and compact cluster.
// Constant sampling per logarithmic interval keeps sub-light-year stars
// resolvable. A finite inner scale thins them out near the black hole.
// These are illustrative populations, not a catalogue of individual orbits.
function cluster(){
  const rand=randomStream(124718);
  const count=138000,inner=.0019,soft=.65,outer=16900;
  const step=Math.log((outer+soft)/(inner+soft))/count;
  const positions=new Float32Array(count*3),colours=new Float32Array(count*4);
  for(let i=0;i<count;i++){
    const r=(inner+soft)*Math.exp((i+rand())*step)-soft;
    const a=rand()*Math.PI*2,h=rand()*2-1,rho=r*Math.sqrt(1-h*h);
    const disc=smoothstep(r,20,550)*(1-smoothstep(r,1300,7500));
    const flatten=1-.53*disc-.21*smoothstep(r,500,1600);
    positions[3*i]=rho*Math.cos(a);
    positions[3*i+1]=r*h*flatten;
    positions[3*i+2]=rho*Math.sin(a);
    const power=rand()**5;
    const t=Math.min(1,rand()**.85+.17*smoothstep(r,.5,85));
    colours[4*i]=.60+.62*t;
    colours[4*i+1]=.85+.13*Math.sin(t*Math.PI)-.19*t;
    colours[4*i+2]=1.25-.88*t;
    colours[4*i+3]=power;
  }
  return {positions,colours,step,soft,inner};
}
async function readAtlas(blob){
  let image;
  if(typeof createImageBitmap==='function')image=await createImageBitmap(blob);
  else{
    image=new Image();
    image.src=URL.createObjectURL(blob);
    try{await image.decode()}finally{URL.revokeObjectURL(image.src)}
  }
  try{
    const {width,height}=image;
    const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    // Native top-left UVs: Galactic centre (0.5,0.5), Sun (0.5,0.704).
    ctx.drawImage(image,0,0);
    const pixels=new Uint8Array(ctx.getImageData(0,0,width,height).data.buffer);
    canvas.width=canvas.height=512;
    ctx.drawImage(image,0,0,512,512);
    return {atlas:{pixels,width,height},sample:ctx.getImageData(0,0,512,512).data};
  }finally{image.close?.()}
}
function associations3D(){
  const n=56000,random=randomStream(137799);
  const pos=new Float32Array(n*3),power=new Float32Array(n*2);
  for(let i=0;i<n;i++){
    const a=TAU*random(),r=Math.pow(random(),.65);
    pos[3*i]=r*Math.cos(a);
    pos[3*i+1]=r*Math.sin(a);
    pos[3*i+2]=(random()+random()+random()-1.5)*.039;
    power[2*i]=random()**4;power[2*i+1]=random();
  }
  return {pos,power};
}
export async function buildFields({blob,LY,R0}){
  const fields={ice:oort(LY),remote:remote(),stars:cluster(),passage:passage()};
  if(blob){
    const {atlas,sample}=await readAtlas(blob);
    fields.atlas=atlas;
    fields.clouds={pixels:turbulence()};
    fields.tracers=associations(sample,R0);
    fields.arms=spiralStars(sample,R0);
    fields.associations=associations3D();
  }
  return fields;
}
