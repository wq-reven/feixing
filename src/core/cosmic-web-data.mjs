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
  const fog=layer(hazeCount,true),specks=layer(speckCount);
  const p=hubs.xyz;
  for(let i=offset;i<buffer.byteLength;i+=6){
    const n=samples(i);if(!n)continue;
    const a=d.getUint16(i,true)*3,b=d.getUint16(i+2,true)*3;
    if(a>=p.length||b>=p.length)throw Error('Invalid web node');
    const x=p[a],y=p[a+1],z=p[a+2],u=p[b]-x,v=p[b+1]-y,w=p[b+2]-z;
    const length=Math.sqrt(u*u+v*v+w*w);
    const strength=d.getUint8(i+4)/255;
    seed=(i*1193+d.getUint8(i+5))>>>0;
    // A bent spine, small along-ridge perturbations and off-axis clumps.
    // No lines face the viewer and there is no time-dependent random seed.
    const amp=length*.086;
    const ax=amp*scatter(),ay=amp*scatter(),az=amp*scatter();
    const bx=.44*amp*scatter(),by=.44*amp*scatter(),bz=.44*amp*scatter();
    const hue=rnd();
    for(let j=0;j<n;j++){
      const t=(j+.5+(rnd()-.5)*.28)/n;
      const f=Math.sin(Math.PI*t),g=Math.sin(2*Math.PI*t);
      const s=Math.PI*Math.cos(Math.PI*t),q=2*Math.PI*Math.cos(2*Math.PI*t);
      const jitter=amp*.084;
      const cx=x+u*t+ax*f+bx*g+jitter*scatter();
      const cy=y+v*t+ay*f+by*g+jitter*scatter();
      const cz=z+w*t+az*f+bz*g+jitter*scatter();
      const width=length*(.048+.041*rnd())*(.85+.27*strength);
      const k=put(fog,cx,cy,cz,width/5,strength*(.65+.48*rnd()),hue,rnd());
      fog.axes[k]=(u+ax*s+bx*q)/n;fog.axes[k+1]=(v+ay*s+by*q)/n;fog.axes[k+2]=(w+az*s+bz*q)/n;
      if(n>4&&j>0&&j<n-1){
        const r=width*(.26+.77*rnd());
        put(specks,cx+r*scatter(),cy+r*scatter(),cz+r*scatter(),strength,rnd(),hue,rnd());
      }
    }
  }
  // Outside the reconstruction, use independent statistical volumes. A
  // knot traces a clump, not an identified galaxy or a measured position.
  // The coarser volumes represent increasingly smoothed structure. Keep
  // the same seed and world-space spines when the direction is reversed.
  function distant(radius){
    const n=3250,knots=[];
    while(knots.length<n){
      const x=2*rnd()-1,y=2*rnd()-1,z=2*rnd()-1;
      if(x*x+y*y+z*z<1)knots.push({x:x*radius,y:y*radius,z:z*radius,p:rnd(),h:rnd()});
    }
    const samples=8,out=layer(n*(4*samples+2),true);
    const nearest=new Float64Array(4),ids=new Uint32Array(4);
    for(const [i,a] of knots.entries()){
      nearest.fill(Infinity);
      for(let j=0;j<n;j++){
        if(j===i)continue;
        const b=knots[j],x=a.x-b.x,y=a.y-b.y,z=a.z-b.z,d=x*x+y*y+z*z;
        if(d>=nearest[3])continue;
        let k=3;
        while(k>0&&d<nearest[k-1]){
          nearest[k]=nearest[k-1];ids[k]=ids[k-1];k--;
        }
        nearest[k]=d;ids[k]=j;
      }
      put(out,a.x,a.y,a.z,1,.33+.67*a.p,a.h,rnd());
      for(const j of ids){
        const b=knots[j],dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
        if(j<i)continue;
        const amp=.083*Math.sqrt(dx*dx+dy*dy+dz*dz);
        const bx=scatter()*amp,by=scatter()*amp,bz=scatter()*amp;
        const flux=.27+.34*(a.p+b.p)+.16*rnd();
        for(let k=0;k<samples;k++){
          const t=(k+.5+.36*(rnd()-.5))/samples,f=Math.sin(t*Math.PI),g=Math.PI*Math.cos(t*Math.PI);
          const noise=amp*(.065+.24*rnd());
          const index=put(out,a.x+t*dx+bx*f+noise*scatter(),a.y+t*dy+by*f+noise*scatter(),
            a.z+t*dz+bz*f+noise*scatter(),.17+.52*rnd(),flux*(.6+.51*rnd()),a.h*(1-t)+b.h*t,rnd());
          out.axes[index]=(dx+bx*g)/samples;
          out.axes[index+1]=(dy+by*g)/samples;
          out.axes[index+2]=(dz+bz*g)/samples;
        }
      }
    }
    return {...out,radius,xyz:out.xyz.slice(0,3*out.count),axes:out.axes.slice(0,3*out.count),light:out.light.slice(0,4*out.count)};
  }
  return {centres,stars,hubs,fog,specks,volumes:[1450,4350,13050].map(distant)};
}
