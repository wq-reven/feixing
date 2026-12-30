// PIA11707 has black no-data pixels at the southern edge and a thin
// internal gap in the partial southern swath. Fill before mip generation
// so the edge cannot bleed into the day side, even during rapid rotation.
// Input is bottom-up RGBA, as in decode.worker.
export function completePluto(rgba,width,height){
  const top=Math.ceil(.40*height),border=Math.ceil(.042*height);
  const distance=new Uint8Array(width*top);
  // Locate only the connected black margin. Some real reddish terrain
  // is almost as dark as the missing pixels.
  for(let x=0;x<width;x++){
    let y=0;
    while(y<.35*height&&rgba[4*(y*width+x)]<38)y++;
    for(let k=y;k<top;k++)distance[k*width+x]=Math.min(border,k-y+1);
    // Repair the narrow gap between the two exposures separately.
    // Interpolate only across the gap, retaining both banks of real data.
    if(x<.30*width||x>.46*width||y>.28*height)continue;
    let lo=Math.floor(.277*height),hi=Math.ceil(.307*height);
    while(lo<=hi&&rgba[4*(lo*width+x)]>=25)lo++;
    if(lo>hi)continue;
    while(hi>lo&&rgba[4*(hi*width+x)]>=25)hi--;
    lo-=2;hi+=2;
    for(let k=lo+1;k<hi;k++){
      const t=(k-lo)/(hi-lo);
      for(let c=0;c<3;c++)rgba[4*(k*width+x)+c]=
        rgba[4*(lo*width+x)+c]*(1-t)+rgba[4*(hi*width+x)+c]*t;
    }
  }
  // Distance from missing data in both directions. Keep a margin for
  // compression and resampling around the boundary, and wrap longitude.
  for(let y=0;y<top;y++){
    const row=y*width;
    for(const sign of [1,-1]){
      let d=border;
      for(let x=-border;x<width;x++){
        const i=row+(sign>0?(x<0?width+x:x):(x<0?-1-x:width-1-x));
        d=Math.min(distance[i],d+1);
        if(x>=0)distance[i]=d;
      }
    }
  }

  // Illustrative polar ice, not measured terrain. Mix the textures of
  // two different highland patches in a polar projection. Both coordinates
  // converge at the pole, without a reflected coastline or radial streaks.
  function highlands(u,v){
    const a=u*width-.5,b=v*height-.5,x=Math.floor(a),y=Math.floor(b);
    const i=(x+width*y)*4+1,j=i+width*4;
    const s=a-x,t=b-y;
    return (rgba[i]*(1-s)+rgba[i+4]*s)*(1-t)+(rgba[j]*(1-s)+rgba[j+4]*s)*t;
  }
  const sine=new Float32Array(width),cosine=new Float32Array(width);
  for(let x=0;x<width;x++){
    const a=2*Math.PI*(x+.5)/width;
    sine[x]=Math.sin(a);cosine[x]=Math.cos(a);
  }
  const guard=Math.max(2,.15*border);
  for(let y=0;y<top;y++){
    const r=Math.sin(Math.PI*y/height);
    for(let x=0;x<width;x++){
      const i=x+y*width,d=distance[i];
      if(d>=border)continue;
      const a=cosine[x]*r,b=sine[x]*r;
      const f=highlands(.326+.124*a,.778+.15*b);
      const g=highlands(.635+.121*b,.74-.156*a);
      const ice=.48*f+.41*g+24-27*r;
      const warm=(f-g)*.09+12*r;
      const t=Math.max(0,(d-guard)/(border-guard)),mix=1-t*t*(3-2*t);
      const j=4*i;
      rgba[j]+=mix*(ice+12+warm-rgba[j]);
      rgba[j+1]+=mix*(ice-rgba[j+1]);
      rgba[j+2]+=mix*(ice-5-warm*.48-rgba[j+2]);
    }
  }
}

