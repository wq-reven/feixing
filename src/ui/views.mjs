import {solarBodies as bodies,PLUTO,MOON} from '../astronomy/bodies.mjs';
import {satellites} from '../astronomy/satellites.mjs';
import {calendarParts} from '../astronomy/calendar.mjs';
import {validView} from '../core/view-memory.mjs';

const key='solar.views.v1';
const $=id=>document.getElementById(id);
function viewLabel(view){
  if(view.cosmic)return '银河之旅';
  const s=view.scene;
  if(s.focus>=MOON)return satellites[s.focus-MOON].name;
  if(s.focus===bodies.length)return '小行星带';
  if(s.focus>=0)return s.satelliteView?(s.focus===3?'地月同框':bodies[s.focus].name+'卫星'):bodies[s.focus].name;
  if(view.nav?.base)return view.nav.free?'自由视角':'正常视角';
  if(s.inner)return '内行星';
  if(s.outer)return '柯伊伯带';
  return s.galactic?'银河视角':'日心视角';
}
function read(){
  try{
    const data=JSON.parse(localStorage.getItem(key)||'[]');
    // Pre-Pluto bookmarks use the original contiguous target and moon IDs.
    for(const {view} of data){
      if(!view?.scene||'outer' in view.scene)continue;
      view.scene.outer=false;
      if(view.scene.focus>=PLUTO)view.scene.focus++;
      for(const id of ['reference','tracked'])if(view.nav?.[id]>=PLUTO)view.nav[id]++;
    }
    return data.filter(item=>typeof item?.name==='string'&&validView(item.view));
  }catch{return []}
}

export function viewTools(state,action,closeMenu,play,scales,syncNow){
  const {views}=action;
  const modal=$('savedViews'),list=$('savedList'),input=$('viewName'),status=$('viewStatus');
  let entries=[],current,resume=false,live=false;
  function step(direction){
    closeMenu();
    views.move(direction);
  }
  $('previousView').onclick=()=>step(-1);
  $('nextView').onclick=()=>step(1);
  function write(next){
    try{localStorage.setItem(key,JSON.stringify(next))}
    catch{status.textContent='本机存储不可用或空间不足，未能保存更改。';return false}
    entries=next;
    render();
    return true;
  }
  function render(){
    list.replaceChildren();
    status.textContent=entries.length?'已收藏 '+entries.length+' 个视角':'暂未收藏视角';
    for(const [index,{name,view}] of entries.entries()){
      const s=view.scene,body=bodies[s.focus]||satellites[s.focus-MOON];
      const row=document.createElement('div');
      const open=document.createElement('button'),remove=document.createElement('button');
      open.className='openView';
      const thumbnail=document.createElement('i');
      if(body||s.focus===MOON){
        thumbnail.className='globe '+(body?.en||'Moon');
        thumbnail.style.setProperty('--tint',body?.tint||'#ede7d8');
      }else thumbnail.innerHTML='<svg><use href="#orbit"/></svg>';
      const label=document.createElement('span'),meta=document.createElement('small');
      label.textContent=name;
      const zone=s.zone??0,{date,clock}=calendarParts(s.days,zone);
      meta.textContent=date.replaceAll('-','.')+' '+clock+(zone?' 北京':' UTC')+' · '+scales[s.scale][0];
      label.append(meta);open.append(thumbnail,label);
      open.onclick=()=>{
        resume=false;
        modal.close();
        views.open(view);
      };
      remove.className='removeView icon';
      remove.title='删除收藏';
      remove.setAttribute('aria-label','删除收藏 '+name);
      remove.innerHTML='<svg><use href="#trash"/></svg>';
      remove.onclick=()=>{
        const confirm=document.createElement('button'),cancel=document.createElement('button');
        confirm.className='confirmDelete';confirm.textContent='确认删除';
        cancel.textContent='取消';
        cancel.onclick=()=>{render();list.children[index].lastChild.focus()};
        confirm.onclick=()=>{
          if(write(entries.filter((_,i)=>i!==index)))(list.children[index]?.firstChild||$('closeViews')).focus();
        };
        row.replaceChildren(label,confirm,cancel);
        cancel.focus();
      };
      row.append(open,remove);list.append(row);
    }
  }
  $('bookmarks').onclick=()=>{
    closeMenu();
    action.stop();
    current=views.capture();
    if(!current)return;
    resume=state.playing;
    live=state.live;
    play(false);
    entries=read();
    const zoom=1/current.zoom;
    input.value=viewLabel(current)+(current.scene.focus>=0&&zoom>1.05?' · '+Number(zoom.toFixed(1))+'×':'');
    render();
    modal.showModal();
    list.scrollTop=0;
  };
  $('saveView').onsubmit=ev=>{
    ev.preventDefault();
    const name=input.value.trim()||viewLabel(current);
    if(write([{name,view:current},...read()])){
      status.textContent='已收藏「'+name+'」';
      list.scrollTop=0;
    }
  };
  input.onfocus=()=>input.select();
  $('closeViews').onclick=()=>modal.close();
  modal.addEventListener('click',ev=>{
    const r=modal.getBoundingClientRect();
    if(ev.target===modal&&(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom))modal.close();
  });
  modal.onclose=()=>{
    if(resume){if(live)syncNow();else play(true)}
    $('focus').focus({preventScroll:true});
  };
  return {step,update(){
    $('previousView').disabled=!views.previous;
    $('nextView').disabled=!views.next;
  }};
}
