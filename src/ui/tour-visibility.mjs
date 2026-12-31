// Playback has its own idle state. Do not toggle the user's label,
// orbit, measurement, or browser fullscreen preferences.
export function tourVisibility(){
  let playing=false,quiet=false,deadline=0;
  function set(next){
    if(next===quiet)return;
    quiet=next;
    document.body.classList.toggle('tripQuiet',quiet);
  }
  function wake(){
    if(!playing)return;
    const now=performance.now();
    deadline=now+2100;set(false);
  }
  for(const event of ['pointermove','pointerdown','wheel','keydown','focusin']){
    document.addEventListener(event,wake,{capture:true,passive:true});
  }
  return function update(active,now){
    if(!active){
      playing=false;set(false);
      return;
    }
    if(!playing){playing=true;deadline=now+870}
    if(!quiet&&now>=deadline){
      if(document.querySelector('dialog[open],.popup:not([hidden])'))deadline=now+900;
      else set(true);
    }
  };
}
