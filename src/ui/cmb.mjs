// Inverse Mollweide projection. The Galactic centre is at the map centre,
// longitude increases to the left, and Galactic north is up. The atlas and
// the 3D shell use the same scalar texture, independent of the camera.
function drawAtlas(dialog,sky){
  const image=sky.image,{width:w,height:h}=image;
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  canvas.setAttribute('aria-label','WMAP 九年全天微波背景温差图，银心居中，银北极朝上');
  const ctx=canvas.getContext('2d');
  ctx.drawImage(image,0,0);
  const src=ctx.getImageData(0,0,w,h).data;
  const frame=ctx.createImageData(w,h),values=new Uint8Array(w*h);
  for(let row=0;row<h;row++){
    const y=1-2*(row+.5)/h,theta=Math.asin(y),cos=Math.cos(theta);
    const lat=Math.asin((2*theta+Math.sin(2*theta))/Math.PI);
    const v=Math.min(h-1,Math.max(0,h*(.5-lat/Math.PI)-.5));
    const a=Math.floor(v)*w,b=Math.min(a+w,w*(h-1)),dy=v-Math.floor(v);
    for(let x=0;x<w;x++){
      const lon=(1-2*(x+.5)/w)/cos;
      if(Math.abs(lon)>1)continue;
      const u=w*(1+lon*.5)-.5,i=Math.floor(u)%w,j=(i+1)%w,dx=u-Math.floor(u);
      const north=src[4*(a+i)]*(1-dx)+src[4*(a+j)]*dx;
      const south=src[4*(b+i)]*(1-dx)+src[4*(b+j)]*dx;
      const pixel=row*w+x,k=values[pixel]=Math.round(north*(1-dy)+south*dy);
      for(let c=0;c<4;c++)frame.data[4*pixel+c]=sky.colors[4*k+c];
    }
  }
  ctx.putImageData(frame,0,0);
  dialog.querySelector('figure').append(canvas);
  const output=dialog.querySelector('output');
  function reset(){output.textContent='移动指针或轻触图中任意位置，查看温差'}
  function read(event){
    const box=canvas.getBoundingClientRect();
    const x=Math.floor(w*(event.clientX-box.left)/box.width);
    const y=Math.floor(h*(event.clientY-box.top)/box.height);
    const i=y*w+x;
    if(x<0||x>=w||y<0||y>=h||!frame.data[4*i+3]){reset();return}
    const delta=(values[i]-128)*2;
    const theta=Math.asin(1-2*(y+.5)/h);
    const lat=Math.asin((2*theta+Math.sin(2*theta))/Math.PI)*180/Math.PI;
    const lon=(360+180*(1-2*(x+.5)/w)/Math.cos(theta))%360;
    output.textContent='银经 '+lon.toFixed(1)+'°　银纬 '+lat.toFixed(1)+'°　温差约 '+(delta>0?'+':'')+delta+' μK';
  }
  reset();
  canvas.onpointermove=canvas.onpointerdown=read;
  canvas.onpointerleave=e=>{if(e.pointerType==='mouse')reset()};
}

export function cmbInterface(sky,zoom,redraw){
  const dialog=document.getElementById('cmbAtlas'),button=document.getElementById('cmbOpen');
  dialog.style.setProperty('--temperature',sky.gradient);
  button.style.setProperty('--temperature',sky.gradient);
  function open(){
    if(!sky.image||dialog.open)return;
    zoom.hold();
    redraw();
    if(!dialog.querySelector('canvas'))drawAtlas(dialog,sky);
    dialog.showModal();
  }
  button.onpointerdown=e=>e.stopPropagation();
  button.onclick=open;
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclick=e=>{
    if(e.target!==dialog)return;
    const rect=dialog.getBoundingClientRect();
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)dialog.close();
  };
  function update(span,measuring){
    button.hidden=span<9700||!sky.image;
    button.classList.toggle('withRuler',measuring);
  }
  return {open,update};
}
