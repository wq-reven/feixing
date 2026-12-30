// Use the same transfer curve across all resolutions. NASA's near-black
// water mask drives the viewer's ocean colour and specular response.
const byte=n=>Math.min(255,Math.max(0,Math.round(n)));
const lift=Uint8Array.from({length:256},(_,i)=>byte(255*(i/255)**.86));
export function colourEarth(rgb){
  for(let i=0;i<rgb.length;i+=3){
    const r=rgb[i],g=rgb[i+1],b=rgb[i+2];
    if(r>=16||g>=39){
      rgb[i]=lift[r];rgb[i+1]=lift[g];rgb[i+2]=lift[b];
    }else{
      const sea=Math.min(1,(16-r)/11,(39-g)/14);
      rgb[i]=byte(lift[r]*(1-sea)+31*sea);
      rgb[i+1]=byte(lift[g]*(1-sea)+(52+Math.min(25,g))*sea);
      rgb[i+2]=byte(lift[b]*(1-sea)+(102+Math.min(30,b)*.4)*sea);
    }
  }
}
