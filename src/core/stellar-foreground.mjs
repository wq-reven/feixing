// The cell address fixes the offset, colour and brightness of each simulated
// star in Galactic space. Reversing the camera retraces the same points.
const {floor,log2,imul,abs}=Math;
export const foregroundCapacity=3072;
const radius=12,limit=radius*radius;
function ease(t){
  t=Math.min(1,Math.max(0,t));
  return t*t*(3-2*t);
}

// Leave room for the real nearby stars and the beginning of the
// acceleration. Use the same field width as the labels on all screens.
export const foregroundWeight=spanLy=>ease((spanLy-52)/48);

export function fillForeground({pos,light},eye,clip,density=1){
  const distance=eye.length();
  if(distance<=4.3)return 0;
  const log=log2(distance),band=floor(log),mix=ease(log-band);
  const e=clip.elements,threshold=density*65536;
  let count=0;
  // Blend adjacent scales without ever translating or resizing a star.
  // The radius of each layer is about 16% of its reference distance.
  for(let k=band;k<=band+1;k++){
    const weight=k===band?1-mix:mix;
    if(weight<.002)continue;
    const step=2**k/76,ex=eye.x/step,ey=eye.y/step,ez=eye.z/step;
    const iy=floor(ey),iz=floor(ez);
    for(let z=iz-radius;z<=iz+radius;z++){
      // Bound each row by the closest possible point inside a jittered cell.
      const section=limit-Math.max(0,abs(z+.5-ez)-.5)**2;
      const row=imul(z,83492791)^imul(k,2654435761);
      for(let y=iy-radius;y<=iy+radius;y++){
        const span=section-Math.max(0,abs(y+.5-ey)-.5)**2;
        if(span<=0)continue;
        const reach=Math.sqrt(span);
        const seed=row^imul(y,19349663);
        for(let x=floor(ex-reach);x<=ex+reach;x++){
          let v=seed^imul(x,73856093);
          v=imul(v^(v>>>16),0x7feb352d);
          v=imul(v^(v>>>15),0x846ca68b);
          v^=v>>>16;
          const a=x+(v&1023)/1024,b=y+((v>>>10)&1023)/1024,c=z+((v>>>20)&1023)/1024;
          const r2=(a-ex)**2+(b-ey)**2+(c-ez)**2;
          if(r2>=limit)continue;
          const X=a*step,Y=b*step,Z=c*step;
          // Keep the Sun's immediate neighbourhood clear up to Proxima.
          if(X*X+Y*Y+Z*Z<4.3**2)continue;
          const w=e[3]*X+e[7]*Y+e[11]*Z+e[15];
          if(w<=0||abs(e[0]*X+e[4]*Y+e[8]*Z+e[12])>1.2*w||
            abs(e[1]*X+e[5]*Y+e[9]*Z+e[13])>1.2*w)continue;
          const colour=imul(v,1664525)+1013904223;
          if((colour&65535)>=threshold)continue;
          const warm=((colour>>>16)&255)/255,power=((colour>>>24)/255)**2;
          const flux=weight*(1-ease((r2/limit-.38)/.62));
          if(flux<.005)continue;
          const j=count*3,i=count*4;
          pos[j]=X;pos[j+1]=Y;pos[j+2]=Z;
          light[i]=flux*(.66+.50*warm);
          light[i+1]=flux*(.87+.11*Math.sin(Math.PI*warm));
          light[i+2]=flux*(1.19-.46*warm);
          light[i+3]=power;
          if(++count===light.length/4)return count;
        }
      }
    }
  }
  return count;
}
