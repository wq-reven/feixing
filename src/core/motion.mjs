// Change only the WebGL back buffer: the CSS overlay, camera angles, hit
// tests and simulation are always expressed in the original viewport units.
export function motionResolution(renderer,dpr){
  let width,height,native,preferred,minimum,ratio,active=false;
  let elapsed=0,frames=0,late=0,settle=0,steady=0;
  let playback,pressure=0,recovery=0,cooldown=0;
  function apply(value){
    if(value===ratio)return false;
    ratio=dpr.value=value;
    renderer.setDrawingBufferSize(width,height,value);
    return true;
  }
  function resize(w,h,profile){
    width=w;height=h;
    const pixels=w*h;
    const full=!!globalThis.__RECORD_FULL_RES__;
    native=full?(devicePixelRatio||1):Math.min(devicePixelRatio||1,profile?.dpr??2,Math.sqrt((profile?.pixels??4200000)/pixels));
    const budget=full?native:Math.sqrt((profile?.motion??1700000)/pixels);
    // No resolution change for ordinary displays unless they miss frames.
    preferred=native>budget*1.15?budget:native;
    minimum=Math.min(preferred,Math.max(.55,Math.sqrt(720000/pixels)));
    active=false;ratio=null;steady=pressure=recovery=cooldown=0;playback=native;
    apply(native);
  }
  function update(dt,moving,playing,activeSunRadius=0,adaptive=false,transition=false,betweenPasses=false){
    if(globalThis.__RECORD_FULL_RES__)return apply(native);
    // Learn a playback budget while exploring the local system. Keep it
    // across short gestures. A pause restores the requested still resolution.
    if(!adaptive)playback=native;
    if(!adaptive||moving||active||!playing||dt<=0||playback<=preferred){
      pressure=0;
    }else{
      // Account for intermittent missed refreshes before the next input.
      // A lone browser hiccup is absorbed by the following timely frames.
      pressure=Math.max(0,pressure+(dt>.022?Math.min(dt,.05):-dt*.28));
      if(pressure>.19){
        playback=Math.max(preferred,Math.min(playback*.8,Math.sqrt(3686400/(width*height))));
        pressure=steady=0;
      }
    }
    if(!moving){
      // A running scene gives us a preview of the GPU load. If it already
      // keeps up, avoid reallocating a high-DPI canvas on the first drag.
      // A paused scene's empty animation callbacks give no such evidence.
      if(active||!playing||dt<=0)steady=0;
      else steady=dt>.022?Math.max(0,steady-8):Math.min(25,steady+1);
      active=false;
      return apply(playing?playback:native);
    }
    if(!active){
      active=true;
      elapsed=frames=late=recovery=cooldown=0;
      // A large EUV disk plus its corona can cover most of a dense
      // framebuffer. Reserve fill rate for the changing limb on a drag.
      const largeSun=activeSunRadius*native>336;
      // Reallocating the multisampled buffer on pointer-down can cost more
      // than the first few frames of motion. Keep the working size and
      // change it only after measuring the actual gesture.
      const changed=adaptive?false:apply(steady>=18&&!largeSun?native:preferred);
      settle=changed?3:0;
      return changed;
    }
    if(settle>0){settle--;return false}
    // The whole tour is a single gesture. A slow first upload over the
    // ice should not leave the Moon and every later planet at reduced
    // resolution. Only try a step back up in an open stretch of sky.
    cooldown=Math.max(0,cooldown-dt);
    if(betweenPasses&&cooldown===0&&ratio<preferred-.01&&dt>0){
      recovery=Math.max(0,recovery+(dt<.020?dt:-Math.min(.32,dt*5)));
      if(recovery>1.35){
        elapsed=frames=late=recovery=0;
        cooldown=6;settle=4;
        return apply(Math.min(preferred,ratio/.82));
      }
    }else recovery=0;
    // A short fly-to is also a burst of texture uploads. Avoid reallocating
    // the buffer twice for a transient miss at ordinary desktop resolutions.
    if(transition&&native===preferred)return false;
    if(dt<=0||ratio<=minimum+.02)return false;
    // Very slow GPUs can hit the simulation's 120 ms cap continuously.
    // Count those frames, but never let one outlier drive the decision.
    elapsed+=Math.min(dt,.05);
    frames++;
    if(dt>.022)late++;
    if(elapsed<.31)return false;
    // Hysteresis: only sustained misses change the interaction budget.
    const slow=adaptive?late*2>=frames||elapsed/frames>.025:late*4>=frames||elapsed/frames>.0215;
    elapsed=frames=late=0;
    if(!slow)return false;
    recovery=0;cooldown=Math.max(cooldown,1.1);
    settle=3;
    return apply(Math.max(minimum,Math.min(preferred,ratio*.82)));
  }
  return {resize,update};
}
