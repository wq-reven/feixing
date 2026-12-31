import * as T from 'three';

// The depth of an orthographic camera says nothing about the observer's
// location. Preserve the selected disk's centre and silhouette instead.
export function flightOrigin(pose,subject,tracked,planets,w,h,oldFocal,newFocal){
  let body=subject;
  if(!body){
    // Scrolling in the overview can leave a planet (or a single rock) in
    // close-up without going through the inspection panel.
    const visible=b=>b.onScreen!==false&&b.screen.x>=0&&b.screen.x<=w&&b.screen.y>=0&&b.screen.y<=h;
    const sun=planets[0];
    if(tracked&&visible(tracked)&&(tracked.px>=12||!visible(sun)))body=tracked;
    else body=planets.filter(b=>visible(b)&&!b.blocked).sort((a,b)=>b.px-a.px)[0]||sun;
  }
  // A sphere projects to f*r/sqrt(d²-r²), not f*r/d at close range.
  const dist=Math.hypot(body.rad,newFocal*pose.mapDist/oldFocal);
  const x=body.screen.x/w,y=body.screen.y/h;
  if(subject&&pose.lens>1)return {body,dist,x,y,roll:pose.roll};
  return {body,dist,x:T.MathUtils.clamp(x,-.25,1.25),y:T.MathUtils.clamp(y,-.25,1.25),roll:pose.roll};
}

// A map and a physical flight have different origins and projection types.
// Interpolating world coordinates would fly straight across several AU.
// Redraw the outgoing scene once (the WebGL buffer is not preserved), then
// dissolve that GPU copy over live frames. No CPU readback or second canvas.
export function projectionFade(renderer,scene){
  const size=new T.Vector2();
  const map={value:null},alpha={value:0};
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,depthTest:false,uniforms:{map,alpha},
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`uniform sampler2D map;uniform float alpha;varying vec2 st;
      void main(){gl_FragColor=vec4(texture2D(map,st).rgb,alpha);}`
  }));
  plane.visible=plane.frustumCulled=false;
  plane.renderOrder=1000;
  scene.add(plane);
  let t=0,duration=.38;
  function begin(camera,seconds=.38){
    renderer.render(scene,camera);
    renderer.getDrawingBufferSize(size);
    if(map.value)map.value.dispose();
    const image=new T.FramebufferTexture(size.x,size.y);
    image.minFilter=image.magFilter=T.LinearFilter;
    renderer.copyFramebufferToTexture(image);
    map.value=image;
    plane.visible=true;
    alpha.value=1;t=0;duration=seconds;
  }
  function update(dt,steering){
    if(!plane.visible)return;
    t=Math.min(1,t+Math.min(.05,dt)/(steering?.14:duration));
    alpha.value=1-t*t*(3-2*t);
    if(t===1){
      plane.visible=false;
      map.value.dispose();map.value=null;
    }
  }
  return {begin,update,get active(){return plane.visible}};
}
