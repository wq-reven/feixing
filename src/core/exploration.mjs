import * as T from 'three';
import {shots,spaceCamera} from './shots.mjs';

const $=id=>document.getElementById(id);
const shortcuts={KeyI:'immersive',KeyT:'cinema',KeyJ:'storm'};
const modes=Object.values(shortcuts);
export function exploration(state,ui,actions){
  const root=$('experience'),touch=matchMedia('(pointer:coarse)');
  const caption=$('modeCaption'),progress=$('shotProgress').firstElementChild;
  const target=new T.Vector3();
  let mode='',saved,wasPlaying,wasLive,time=0,index=0,hide;
  function wake(){
    clearTimeout(hide);
    root.classList.remove('quiet');
    if(mode)hide=setTimeout(()=>{
      root.classList.add('quiet');
    },mode==='immersive'?2200:4200);
  }
  function setCaption(top,text){
    caption.firstElementChild.textContent=top;
    caption.lastElementChild.textContent=text;
  }
  function play(go){
    ui.play(go);
    $('modePause').querySelector('use').setAttribute('href',go?'#pause':'#play');
    $('modePause').setAttribute('aria-label',go?'暂停':'继续');
  }
  function leave(){
    if(!mode)return;
    clearTimeout(hide);
    document.body.classList.remove('immersive');
    root.hidden=true;
    root.removeAttribute('data-mode');
    mode='';
    $('cut').style.opacity=0;
    if(saved){
      // End the cinematic clock before seeking. Pausing after the seek
      // would advance a previously frozen view by the UI restore time.
      actions.timeline.play(false);
      actions.restore(saved);
      if(wasLive)ui.syncNow();else ui.play(wasPlaying);
      saved=null;
    }
    actions.refresh();
  }
  function showShot(i){
    index=(i+shots.length)%shots.length;
    const shot=shots[index];
    time=0;
    state.focus=shot[0];
    setCaption('自动运镜   '+String(index+1).padStart(2,'0')+' / '+String(shots.length).padStart(2,'0'),shot[1]);
    actions.timeline.speed(shot[3]?1/240:1/1440);
    actions.refresh();
  }
  function start(name){
    if(!modes.includes(name))return;
    const same=mode===name;
    if(mode)leave();
    if(same)return;
    ui.closeMenu();
    if(name==='storm'){actions.storm();return}
    const focus=state.focus;
    if(name!=='immersive'){
      saved=actions.capture();
      if(!saved)return;
      wasPlaying=state.playing;
      wasLive=state.live;
      actions.prepare();
    }
    mode=name;
    document.activeElement?.blur();
    root.hidden=false;root.dataset.mode=mode;
    document.body.classList.add('immersive');
    const cinema=mode==='cinema';
    $('lookPad').hidden=$('modeTools').hidden=!cinema;
    if(cinema){
      showShot(Math.max(0,shots.findIndex(s=>s[0]===focus)));
      play(true);
    }else setCaption('沉浸模式',touch.matches?'轻触显示控件':'移动鼠标显示控件');
    wake();actions.refresh();
  }
  $('leaveMode').onclick=leave;
  $('modePause').onclick=()=>play(!state.playing);
  $('priorShot').onclick=()=>showShot(index-1);
  $('nextShot').onclick=()=>showShot(index+1);
  for(const event of ['pointermove','pointerdown','wheel','focusin']){
    window.addEventListener(event,()=>{if(mode)wake()},{passive:true,capture:true});
  }
  window.addEventListener('keydown',event=>{
    const {code,repeat}=event;
    if(event.ctrlKey||event.metaKey||event.altKey||document.querySelector('dialog[open]')||
      event.target.closest('input,form,[contenteditable]'))return;
    if(shortcuts[code]){
      event.preventDefault();event.stopPropagation();
      if(!repeat)start(shortcuts[code]);
      return;
    }
    if(!mode)return;
    if(code==='Escape'||code==='KeyR'){
      leave();
      if(code==='Escape'){event.preventDefault();event.stopPropagation()}
      return;
    }
    if(code==='Tab'||code==='Enter'){wake();return}
    if(code==='KeyF'||mode!=='cinema')return;
    if(/^Digit\d$|^Key[PVKNZ]$/.test(code)){leave();return}
    event.preventDefault();event.stopPropagation();
    if(repeat)return;
    if(code==='Space'){play(!state.playing);wake()}
    if(code==='ArrowRight'||code==='ArrowLeft'){
      const dir=code==='ArrowRight'?1:-1;
      showShot(index+dir);
      wake();
    }
  },true);
  function tick(dt){
    if(mode==='cinema'){
      if(state.playing){
        time+=dt;
        if(time>=shots[index][2])showShot(index+1);
      }
      const duration=shots[index][2];
      progress.style.transform='scaleX('+time/duration+')';
      $('cut').style.opacity=state.playing?1-T.MathUtils.smoothstep(Math.min(time,duration-time),0,.48):0;
    }
  }
  return {start,tick,
    get space(){return mode==='cinema'},
    camera(camera,body,offset,w,h){
      target.copy(body.pos).add(offset);
      return spaceCamera(camera,body,target,w,h,shots[index],time);
    }
  };
}
