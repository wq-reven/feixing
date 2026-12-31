// Playback has its own idle state. Do not toggle the user's label,
// orbit, measurement, or browser fullscreen preferences.
export function tourVisibility(){
  let playing=false,quiet=false,deadline=0,changed=0,from=1;
  const value=now=>{
    const t=Math.min(1,Math.max(0,(now-changed)/(quiet?420:180)));
    return from+((quiet?0:1)-from)*t*t*(3-2*t);
  };
  function set(next,now){
    if(next===quiet)return;
    from=value(now);changed=now;quiet=next;
    document.body.classList.toggle('tripQuiet',quiet);
  }
  function wake(){
    if(!playing)return;
    const now=performance.now();
    deadline=now+2100;set(false,now);
  }
  for(const event of ['pointermove','pointerdown','wheel','keydown','focusin']){
    document.addEventListener(event,wake,{capture:true,passive:true});
  }
  return function update(active,now){
    if(!active){
      playing=false;set(false,now);from=1;
      return 1;
    }
    if(!playing){playing=true;deadline=now+870}
    if(!quiet&&now>=deadline){
      if(document.querySelector('dialog[open],.popup:not([hidden])'))deadline=now+900;
      else set(true,now);
    }
    return value(now);
  };
}
