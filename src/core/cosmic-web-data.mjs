// Decode the compact survey once, off the animation thread. All positions
// in these buffers are in Mpc in the same Galactic frame as the local map.
const clamp=x=>Math.max(0,Math.min(1,x));
function smooth(x){x=clamp(x);return x*x*(3-2*x)}

export function expandSurvey(buffer){
  const d=new DataView(buffer);
  const galaxies=d.getUint32(4,true),nodes=d.getUint32(8,true),links=d.getUint32(12,true);
  // The remaining header bytes are float32 XYZ anchors. Keep this decoder
  // independent of Three.js so the worker needs no second rendering library.
  const count=(buffer.byteLength-16-8*(galaxies+nodes)-links*6)/12;
  if(d.getUint32(0)!==0x57454231||!Number.isInteger(count)||count<1||count>128)
    throw Error('Invalid cosmic web survey');
  const centres=new Float32Array(buffer.slice(16,16+count*12));
  let seed=481079;
  const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const scatter=()=>2*(rnd()+rnd()+rnd()-1.5);
  // Separate layers let the GPU skip every unresolved contribution.
  // Pack size/flux/hue/seed into four normalised bytes per instance.
  function layer(n,stroke=false){
    return {xyz:new Float32Array(n*3),light:new Uint8Array(n*4),axes:stroke?new Float32Array(n*3):null,count:0};
  }
  function put(dst,x,y,z,r,p,c,t){
    const i=dst.count++,j=i*3,k=4*i;
    dst.xyz[j]=x;dst.xyz[j+1]=y;dst.xyz[j+2]=z;
    dst.light[k]=Math.round(255*clamp(r));dst.light[k+1]=Math.round(255*clamp(p));
    dst.light[k+2]=Math.round(255*clamp(c));dst.light[k+3]=Math.round(255*clamp(t));
    return j;
  }
  let offset=16+12*count;
  const stars=layer(galaxies),hubs=layer(nodes);
  for(let i=0;i<galaxies+nodes;i++,offset+=8){
    const unit=i<galaxies?.01:.02;
    const x=d.getInt16(offset,true)*unit,y=d.getInt16(offset+2,true)*unit,z=d.getInt16(offset+4,true)*unit;
    const p=d.getUint8(offset+6)/255,flag=d.getUint8(offset+7);
    if(i<galaxies){
      put(stars,x,y,z,p,rnd(),flag,rnd());
    }else{
      // The same knots can be seen from either side. Diffuse reconstructed
      // peaks have a larger characteristic smoothing length.
      const r=.26+.74*smooth((Math.hypot(x,y,z)-20)/290);
      put(hubs,x,y,z,r,p,flag,rnd());
    }
  }
  let hazeCount=0,speckCount=0;
  function samples(i){
    const power=d.getUint8(i+4)/255;
    if(power<.23)return 0;
    return 3+Math.floor(6*power);
  }
  for(let i=offset;i<buffer.byteLength;i+=6){
    const n=samples(i);
    hazeCount+=n;speckCount+=n>4?n-2:0;
  }
  // Group members are fixed 3D samples of the same density field. Keep
  // them separate from the measured objects and out of catalogue labels.
  function members(mass,model){
    return Math.floor((model?23:86)*Math.max(0,(mass-.4)/.6)**3.45);
  }
  for(let i=0;i<nodes;i++)speckCount+=members(hubs.light[4*i+1]/255,hubs.light[4*i+2]);
  const fog=layer(hazeCount,true),specks=layer(speckCount);
  const p=hubs.xyz;
  function associates(dst,a,n,spread,outer){
    for(let i=0;i<n;i++){
      const r=spread*(.12+1.21*rnd()**1.53);
      const x=a.x+r*scatter(),y=a.y+r*scatter(),z=a.z+r*scatter();
      const flux=(.38+.62*rnd())*(.52+.48*a.mass);
      put(dst,x,y,z,outer?0:flux,outer?flux:rnd(),rnd(),rnd());
    }
  }
  // Sample each curve as consecutive chords. Both neighbours use the
  // same endpoint, even on a very thin ridge or an oblique sightline.
  function strand(dst,points,a,b,n,strength,hue,outer){
    const x=a.x,y=a.y,z=a.z,u=b.x-x,v=b.y-y,w=b.z-z;
    const length=Math.sqrt(u*u+v*v+w*w);
    const amp=length*(outer?.103:.069);
    const ax=amp*scatter(),ay=amp*scatter(),az=amp*scatter();
    const bx=.38*amp*scatter(),by=.38*amp*scatter(),bz=.38*amp*scatter();
    let X=x,Y=y,Z=z;
    const breadth=length*(.049+.028*rnd());
    for(let j=1;j<=n;j++){
      const t=j/n,f=Math.sin(Math.PI*t),g=Math.sin(2*Math.PI*t);
      const U=x+t*u+ax*f+bx*g,V=y+t*v+ay*f+by*g,W=z+t*w+az*f+bz*g;
      const cx=(X+U)*.5,cy=(Y+V)*.5,cz=(Z+W)*.5;
      const along=t-.5/n;
      const peak=a.mass+(b.mass-a.mass)*along;
      const width=breadth*(.74+.42*peak)*(.89+.22*rnd());
      const flux=strength*(.84+.28*rnd())*(.83+.24*peak);
      const size=outer?Math.min(.96,width/(.046*Math.hypot(cx,cy,cz))):width/5;
      const light=rnd();
      const density=outer?light:a.rich+(b.rich-a.rich)*along;
      const k=put(dst,cx,cy,cz,Math.max(1/255,size),flux,hue,density);
      dst.axes[k]=U-X;dst.axes[k+1]=V-Y;dst.axes[k+2]=W-Z;
      X=U;Y=V;Z=W;
      if(n>4&&j>1&&j<n){
        const r=width*(.24+1.03*rnd());
        put(points,cx+r*scatter(),cy+r*scatter(),cz+r*scatter(),
          outer?0:strength,outer?flux:rnd(),rnd(),rnd());
      }
    }
  }
  const peaks=Array.from({length:nodes},(_,i)=>{
    const mass=hubs.light[4*i+1]/255;
    const rich=hubs.light[4*i+2]?0:smooth((mass-.64)/.30);
    const a={x:p[3*i],y:p[3*i+1],z:p[3*i+2],mass,rich};
    associates(specks,a,members(mass,hubs.light[4*i+2]),.58+hubs.light[4*i]/135,false);
    return a;
  });
  for(let i=offset;i<buffer.byteLength;i+=6){
    const n=samples(i);if(!n)continue;
    const a=peaks[d.getUint16(i,true)],b=peaks[d.getUint16(i+2,true)];
    if(!a||!b)throw Error('Invalid web node');
    seed=(i*1193+d.getUint8(i+5))>>>0;
    strand(fog,specks,a,b,n,d.getUint8(i+4)/255,rnd(),false);
  }

  // Extend the reconstructed ridges outwards, starting on the same
  // boundary peaks. Sampling at constant density per log radius keeps
  // the distant model affordable. It is illustrative, not a catalogue.
  seed=872716;
  const radius=q=>Math.hypot(q.x,q.y,q.z);
  // Carry the same density peaks through the less complete outer part
  // of the reconstruction. Do not leave a gap at the survey boundary.
  const knots=[];
  for(const q of peaks){
    const r=radius(q);
    if(r<205||r>=520)continue;
    if(r<260?q.mass>.48:rnd()<(.10+.48*q.mass)*Math.min(1,340/r)){
      knots.push({...q,r});
    }
  }
  knots.sort((a,b)=>a.r-b.r);
  const start=knots.findIndex(q=>q.r>=260),number=9100;
  if(start<8)throw Error('Missing outer survey peaks');
  for(let i=0;i<number;i++){
    const r=520*Math.pow(13650/520,(i+rnd())/number);
    const s=2*rnd()-1,t=rnd()*Math.PI*2,c=r*Math.sqrt(1-s*s);
    knots.push({r,x:c*Math.cos(t),y:r*s,z:c*Math.sin(t),mass:.26+.73*rnd()**1.7});
  }
  const distance2=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2;
  const edges=[],near=new Float64Array(8),ids=new Uint32Array(8);
  const companions=a=>Math.floor(1+23*a.mass**3.7);
  let total=knots.length-start;
  // Every new knot has a path inwards. Reject short triangular detours
  // and avoid connecting across large voids just to fill the frame.
  for(let i=start;i<knots.length;i++){
    const a=knots[i];
    total+=companions(a);
    near.fill(Infinity);
    for(let j=i-1;j>=0;j--){
      const b=knots[j];
      if((a.r-b.r)**2>near[7])break;
      const d=distance2(a,b);
      if(d>=near[7])continue;
      let k=7;
      while(k>0&&d<near[k-1]){near[k]=near[k-1];ids[k]=ids[k-1];k--}
      near[k]=d;ids[k]=j;
    }
    let linked=0;
    for(let k=0;k<8&&linked<3;k++){
      const b=knots[ids[k]],length=Math.sqrt(near[k]);
      if(k>0&&length>.197*a.r)break;
      let shortcut=false;
      for(let j=0;j<k;j++){
        if(distance2(b,knots[ids[j]])<.96*near[k]){shortcut=true;break}
      }
      if(shortcut)continue;
      const n=length<.067*a.r?4:6;
      const power=(.27+.71*Math.sqrt(a.mass*b.mass))*(1-.53*smooth((length/a.r-.12)/.15));
      edges.push({i,j:ids[k],n,power});
      total+=n===4?4:10;
      linked++;
    }
  }
  const outer=layer(total,true);
  outer.ranges=[];
  let e=0;
  for(let i=start;i<knots.length;i++){
    const a=knots[i];
    // The first byte distinguishes compact knots (255), unresolved
    // clumps (0), and segments whose width scales with distance.
    put(outer,a.x,a.y,a.z,1,a.mass,rnd(),rnd());
    associates(outer,a,companions(a),.015*a.r,true);
    while(e<edges.length&&edges[e].i===i){
      const {j,n,power}=edges[e++];
      strand(outer,outer,a,knots[j],n,power,rnd(),true);
    }
    if(i%100===0||i===knots.length-1){
      outer.ranges.push({end:outer.count,min:0});
    }
  }
  // Consecutive blocks are ordered outwards. Compute conservative
  // bounds from all the samples, including curves that bend inwards.
  let from=0;
  for(const block of outer.ranges){
    let min2=Infinity;
    for(;from<block.end;from++){
      const k=3*from;
      min2=Math.min(min2,outer.xyz[k]**2+outer.xyz[k+1]**2+outer.xyz[k+2]**2);
    }
    block.min=Math.sqrt(min2);
  }
  for(let i=outer.ranges.length-2;i>=0;i--){
    outer.ranges[i].min=Math.min(outer.ranges[i].min,outer.ranges[i+1].min);
  }
  return {centres,stars,hubs,fog,specks,outer};
}
