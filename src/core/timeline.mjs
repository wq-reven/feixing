import {DAY,J2000} from '../astronomy/orbits.mjs';
import {realTime} from './rates.mjs';

// A live clock follows the device. An independent simulation keeps its own
// epoch and uses elapsed time, even at 1x. Camera frame limits apply to neither.
export function createTimeline(state,utc=Date.now,elapsed=()=>performance.now()){
  let origin=0,base=0;
  const today=()=>(utc()-J2000)/DAY;
  function seek(days,playing=false,rate=state.rate){
    state.days=base=days;
    origin=elapsed();
    state.playing=playing;
    state.rate=rate;
    state.live=false;
  }
  function sync(){
    seek(today(),true,realTime);
    state.live=true;
  }
  function advance(){
    if(!state.playing)return;
    state.days=state.live?today():base+(elapsed()-origin)*state.rate/1000;
    // Stop at the last selectable local second rather than jumping back.
    const end=(Date.UTC(3000,0,1)-state.zone*3600000-J2000)/DAY;
    if(state.days>=end)seek(end-1/86400);
  }
  function speed(rate){
    if(rate===state.rate)return;
    advance();
    seek(state.days,state.playing,rate);
  }
  function play(go){
    if(go===state.playing)return;
    advance();
    seek(state.days,go);
  }
  sync();
  return {seek,sync,advance,speed,play};
}
