import {DAY,AU_KM} from '../astronomy/orbits.mjs';
import {lunarConditions,solarSeparation,calendarParts,calendarDays} from '../astronomy/calendar.mjs';
import {hasEphemeris} from '../astronomy/ephemeris.mjs';
import {solarBodies as bodies,diameterKm,MOON,BELT,PLUTO} from '../astronomy/bodies.mjs';
import {moonCount,satellites} from '../astronomy/satellites.mjs';
import {profiles,earthZoomLimit} from '../core/quality.mjs';
import {viewTools} from './views.mjs';
import {rates,rateName,savedRate,defaultRateIndex,realTime} from '../core/rates.mjs';
const $=s=>document.querySelector(s);
const icon=name=>`<svg class="${name}" aria-hidden="true"><use href="#${name}"/></svg>`;
const scales=[
 ['展示比例','拉近轨道，放大天体以便观察'],
 ['直径等比','全景比较直径，自由飞行还原距离'],
 ['近真实比例','保留轨道间距比例，日心距离可调']
];
function rotationPeriod(days){
  if(days>=2)return +days.toFixed(2)+' 天';
  const total=Math.round(days*1440);
  return Math.floor(total/60)+' 时 '+total%60+' 分';
}
export function setupUI(state,action){
  const guide=$('#guide'), opts=['orbits','names'];
  let openBtn=null,restorePlay=false,restoreLive=false;
  function closeMenu(){
    if(!openBtn)return;
    $('#'+openBtn.id+'Menu').hidden=true;
    openBtn.setAttribute('aria-expanded','false');
    openBtn=null;
  }
  function menu(key,onopen){
    const trigger=$('#'+key),box=$('#'+key+'Menu');
    trigger.onclick=()=>{
      const was=openBtn===trigger;
      closeMenu();
      if(was)return;
      openBtn=trigger;
      trigger.setAttribute('aria-expanded','true');
      if(onopen)onopen();
      if(key==='focus'){showModes(false);tools.update()}
      box.hidden=false;
      const r=trigger.getBoundingClientRect(),fromTop=r.top<innerHeight*.38;
      const y=fromTop?r.bottom+12:innerHeight-r.top+12;
      box.style.maxHeight=(innerHeight-y-12)+'px';
      box.style.bottom=fromTop?'auto':y+'px';
      box.style.top=fromTop?y+'px':'auto';
      const center=r.left+r.width*.5-box.offsetWidth*.5;
      box.style.left=Math.max(12,Math.min(innerWidth-box.offsetWidth-12,center))+'px';
      const active=box.querySelector('[aria-pressed=true]');
      if(active)active.scrollIntoView({block:'nearest'});
      if(!trigger.matches(':focus-visible'))return;
      (active||box.querySelector('button,input'))?.focus({preventScroll:true});
    };
  }
  function list(key,entries,select,choose,el=$('#'+key+'Menu')){
    entries.forEach((html,i)=>{
      const button=document.createElement('button');
      button.innerHTML=html+icon('check');
      if(key==='focus'&&i===1)button.className='sun';
      button.onclick=()=>{closeMenu();choose(i);$('#'+key).focus({preventScroll:true})};
      el.appendChild(button);
    });
    menu(key,()=>{
      el.querySelectorAll(':scope > button').forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===select())));
    });
  }
  function setRate(i){
    action.timeline.speed(rates[Math.max(0,Math.min(rates.length-1,i))]);
    renderTimeControls();
  }
  function renderTimeControls(){
    state.rateIndex=rates.indexOf(state.rate);
    $('#rate span').textContent=state.rate===realTime?'实时 1×':rateName(state.rate);
    $('#slow').disabled=state.rateIndex===0;
    $('#fast').disabled=state.rateIndex===rates.length-1;
    updateSpeedHint();
    const go=state.playing;
    document.body.classList.toggle('paused',!go);
    $('#toggle use').setAttribute('href',go?'#pause':'#play');
    $('#toggle').title=(go?'暂停':'继续')+' (空格)';
    $('#toggle').setAttribute('aria-label',go?'暂停':'继续');
    $('#clockMode').textContent=state.live?'此刻':go?'推演':'暂停';
    $('#calendar').dataset.live=String(state.live);
  }
  function updateSpeedHint(){
    const b=bodies[state.focus];
    const text=$('#rateMenu');
    delete text.dataset.spin;
    $('#rate').title='设置时间流速';
    if(!b)return;
    const sec=b.day/state.rate;
    const duration=sec>=60?+(sec/60).toFixed(1)+' 分钟':+sec.toFixed(2)+' 秒';
    const note=b.name+(sec<1?'每秒自转约 '+Number((1/sec).toFixed(2))+' 圈':'自转一圈约需 '+duration);
    text.dataset.spin=note;
    $('#rate').title=note;
  }
  function play(go){
    action.timeline.play(go);
    renderTimeControls();
  }
  for(const key of opts) $('#'+key).onclick=()=>{
    const prop=key==='orbits'&&state.focus>=0?'localOrbits':key;
    state[prop]=!state[prop];
    $('#'+key).setAttribute('aria-pressed',state[prop]?'true':'false');
  };
  $('#toggle').onclick=()=>play(!state.playing);
  $('#slow').onclick=()=>setRate(state.rateIndex-1);
  $('#fast').onclick=()=>setRate(state.rateIndex+1);
  $('#home').onclick=()=>action.focus(-1);
  const surfaceZoom=$('#earthZoom'),out=$('#earthOut'),closer=$('#earthIn'),whole=$('#earthReset');
  const panel=$('#panelToggle'),folded=new Set();
  try{if(localStorage.getItem('solar.earth.folded')==='yes')folded.add(3)}catch{}
  function surfaceControls(){
    const lunar=state.focus===MOON,body=lunar?'月球':'地球';
    panel.hidden=state.satelliteView||state.focus<0||(state.focus===bodies.length&&state.scale===0);
    const hidden=!panel.hidden&&folded.has(state.focus);
    document.body.classList.toggle('hideDetails',hidden);
    $('#details').inert=hidden;
    const label=hidden?'展开资料':'收起资料';
    panel.querySelector('span').textContent=label;
    panel.title=label+' (H)';
    panel.setAttribute('aria-expanded',String(!hidden));
    surfaceZoom.setAttribute('aria-label',body+'地表缩放');
    out.setAttribute('aria-label','缩小'+body);
    whole.title='返回'+body+'全貌';whole.setAttribute('aria-label',whole.title);
    closer.title=lunar?'放大月面':'放大选中位置或视野中心';
    closer.setAttribute('aria-label','放大'+body);
    $('#moonClose').hidden=state.focus!==3;
    $('#details').classList.toggle('moonView',lunar);
  }
  panel.onclick=()=>{
    if(panel.hidden)return;
    if(folded.has(state.focus))folded.delete(state.focus);else folded.add(state.focus);
    if(state.focus===3)try{localStorage.setItem('solar.earth.folded',folded.has(3)?'yes':'no')}catch{}
    surfaceControls();
  };
  $('#moonClose').onclick=()=>action.focus(MOON);
  out.onclick=()=>action.earthZoom(2);
  closer.onclick=()=>action.earthZoom(.5);
  whole.onclick=()=>action.earthZoom(0);
  function updateEarthZoom(zoom,goal,transition){
    const show=(state.focus===3||state.focus===MOON)&&!state.satelliteView&&!transition;
    if(surfaceZoom.hidden===show)surfaceZoom.hidden=!show;
    if(!show)return;
    const n=1/zoom,label=(n<1?+n.toFixed(2):+n.toFixed(1))+'×';
    if(whole.textContent!==label)whole.textContent=label;
    if(out.disabled!==(goal>=1))out.disabled=goal>=1;
    const limit=state.focus===MOON?64:earthZoomLimit(state.profile,zoom,goal);
    if(closer.disabled!==(goal<=1/limit))closer.disabled=goal<=1/limit;
  }
  $('#fly').onclick=action.roam;
  const satellitePicker=$('#satellitePicker');
  satellitePicker.onchange=()=>{
    const id=satellitePicker.value;
    satellitePicker.blur();
    if(id)action.focus(Number(id));
  };
  $('#back').onclick=()=>action.focus(state.focus>MOON?satellites[state.focus-MOON].parent:-1);
  function syncFrame(){
    $('#galactic').setAttribute('aria-pressed',String(state.galactic));
    $('#heliocentric').setAttribute('aria-pressed',String(!state.galactic));
  }
  function setFrame(galactic,restart=false) {
    closeMenu();
    action.views.record();
    if(restart){
      state.seconds=0;
      syncNow();updateDate();
    }
    state.galactic=galactic;
    syncFrame();
    action.frame();
  }
  $('#galactic').onclick=()=>setFrame(true);
  $('#heliocentric').onclick=()=>setFrame(false);
  function setStudy(alternate,backlight=false,daySide=false){
    action.views.record();
    if(state.focus>MOON){
      const m=satellites[state.focus-MOON];
      if(alternate&&m.en==='Titan'){
        state.titanSurface=!state.titanSurface;
        updateStudy();action.redraw();return;
      }
      state.moonView=backlight?'backlit':daySide?'parent':alternate?'far':'sun';
      action.observing();return;
    }
    if(state.focus===MOON){
      state.moonView=alternate?'far':daySide?'near':'sun';
      action.observing();return;
    }
    state.satelliteView=false;
    state.localOrbits=false;
    state.backlight=backlight;
    state.daySide=daySide;
    state.manualAim=false;
    if(state.focus===3)state.night=alternate;
    if(state.focus===0)state.photosphere=alternate;
    if(state.focus===bodies.length)state.rockDetail=alternate;
    action.observing();updateFocus();
  }
  $('#normal').onclick=()=>setStudy(false);
  $('#daySide').onclick=()=>setStudy(false,false,true);
  $('#alternate').onclick=()=>setStudy(true);
  $('#backlight').onclick=()=>setStudy(false,true);
  $('#specialStudy').onclick=()=>action.explore('storm');
  function showModes(explore){
    $('#exploreList [data-mode=galaxy] span').textContent=state.cosmic?'播放或暂停穿行':'穿行至可观测宇宙';
    $('#focusList').hidden=explore;
    $('#exploreList').hidden=!explore;
    $('#targetsTab').setAttribute('aria-expanded',String(!explore));
    $('#exploreTab').setAttribute('aria-expanded',String(explore));
  }
  $('#targetsTab').onclick=()=>showModes(false);
  $('#exploreTab').onclick=()=>showModes(true);
  $('#cosmos').onclick=()=>{
    closeMenu();
    if(action.isCosmos())action.focus(-1);
    else action.explore('cosmos');
  };
  for(const button of document.querySelectorAll('#exploreList button')){
    button.onclick=()=>{closeMenu();action.explore(button.dataset.mode)};
  }
  $('#satView').onclick=()=>{
    action.views.record();
    if(state.focus>=MOON){
      state.satelliteView=state.localOrbits=true;
      action.observing(satellites[state.focus-MOON].parent);return;
    }
    state.satelliteView=!state.satelliteView;
    state.localOrbits=state.satelliteView;
    state.night=state.daySide=state.backlight=state.manualAim=false;
    action.observing();
  };
  $('#restart').onclick=()=>setFrame(false,true);
  $('#info').onclick=()=>{
    closeMenu();
    action.stop();
    restorePlay=state.playing;
    restoreLive=state.live;
    play(false);
    guide.showModal();
  };
  $('#close').onclick=()=>guide.close();
  guide.addEventListener('close',()=>restoreLive?syncNow():play(restorePlay));
  guide.addEventListener('click',ev=>{
    const r=guide.getBoundingClientRect();
    if(ev.target===guide&&(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom))guide.close();
  });
  $('#full').hidden=!document.fullscreenEnabled;
  $('#full').onclick=async()=>{
    if(document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  };
  document.addEventListener('fullscreenchange',()=>{
    const active=!!document.fullscreenElement;
    $('#full use').setAttribute('href',active?'#collapse':'#expand');
    $('#full').title=(active?'退出全屏':'全屏')+' (F)';
    $('#full').setAttribute('aria-label',active?'退出全屏':'全屏');
  });
  list('rate',rates.map(rateName),()=>state.rateIndex,setRate);
  const levelLabels=['节省内存','兼顾清晰度和流畅度','原版星空与银心细节','银心细节 · 提高绘图上限'];
  const qualityButton=$('#quality'),qualityStatus=$('#qualityStatus');
  function updateQuality(){
    qualityButton.title='画质 · '+state.profile.name+' · 星空 '+state.profile.sky+' px';
    qualityButton.dataset.level=state.profile.id;
  }
  updateQuality();
  let statusTimer;
  function meter(level){
    const bars=[0,1,2,3].map(n=>`<b style="height:${n*4+6}px;opacity:${level>=n?1:.2}"></b>`);
    return `<i class="meter" aria-hidden="true">${bars.join('')}</i>`;
  }
  list('quality',profiles.map((p,i)=>meter(i)+`<span>${p.name}<small>${levelLabels[i]} · ${p.sky} px</small></span>`),
    ()=>profiles.indexOf(state.profile),async i=>{
      if(profiles[i]===state.profile||qualityButton.disabled)return;
      qualityButton.disabled=true;
      clearTimeout(statusTimer);
      qualityStatus.hidden=false;
      qualityStatus.textContent='正在切换画质…';
      try{
        await action.quality(profiles[i]);updateQuality();
        qualityStatus.textContent='画质 · '+state.profile.name;
      }catch{
        qualityStatus.textContent='星空加载失败，已保留当前画质';
      }finally{
        qualityButton.disabled=false;
        statusTimer=setTimeout(()=>{qualityStatus.hidden=true},1700);
      }
    });
  const scaleIcons=['scaleDisplay','scaleDiameter','scaleOrbit'];
  function syncScale(){
    $('#scale span').textContent=scales[state.scale][0];
    $('#scale').title='切换比例 · '+scales[state.scale][0];
    distanceBox.hidden=!state.accurate;
  }
  list('scale',scales.map(([a,b],i)=>icon(scaleIcons[i])+`<span>${a}<small>${b}</small></span>`),()=>state.scale,i=>{
    if(state.scale===i)return;
    action.views.record();
    const previous=state.scale;
    state.scale=i;
    syncScale();
    action.scale(previous);
  });
  const distanceBox=document.createElement('div');
  distanceBox.id='distanceBox';distanceBox.hidden=true;
  distanceBox.innerHTML=`<label for="compression">全景日心距离</label><output for="compression"></output>
    <input id="compression" type="range" min="1" max="20" step="1" value="${state.compression}">
    <span>真实比例</span><span>压缩到 1/20</span>`;
  $('#scaleMenu').append(distanceBox);
  const slider=$('#compression');
  function updateDistance(){
    const value='1 / '+state.compression;
    $('#scaleMenu button:nth-child(3) small').textContent=state.compression===1?'全景使用真实距离，比例可调':'全景日心距离压缩至 1/'+state.compression+'，可调';
    distanceBox.querySelector('output').value=state.compression===1?'1 : 1':value;
    slider.setAttribute('aria-valuetext',state.compression===1?'真实比例':'实际距离的 '+value);
    slider.style.setProperty('--progress',100*(state.compression-1)/(slider.max-1)+'%');
  }
  updateDistance();
  slider.oninput=()=>{
    action.views.record('slider');
    state.compression=slider.valueAsNumber;
    updateDistance();
    action.compression();
  };
  const views=[icon('lens')+'全景视角',...bodies.map(b=>`<b class="globe ${b.en}" style="--tint:${b.tint}"></b>${b.name}`),icon('asteroids')+'小行星带','<b class="globe Moon" style="--tint:#ede7d8"></b>月球'];
  const outerIndex=views.length;
  views.push(icon('asteroids')+'柯伊伯带');
  const galaxyIndex=views.length;
  views.push(icon('spiral')+'银河系');
  const normalIndex=views.length,freeIndex=normalIndex+1;
  views.push(icon('orbit')+'正常视角',icon('compass')+'自由视角');
  list('focus',views,()=>state.cosmic?galaxyIndex:state.flightView?(state.roaming?freeIndex:normalIndex):state.outer?outerIndex:state.focus>MOON?satellites[state.focus-MOON].parent+1:state.focus+1,i=>{
    if(i===outerIndex)action.outer();
    else if(i===galaxyIndex)action.galaxy();
    else if(i<normalIndex)action.focus(i-1);
    else if((i===freeIndex)!==state.roaming)action.roam();
  },$('#focusList'));
  const normalOption=$('#focusList').children[normalIndex];
  normalOption.hidden=true;
  const tools=viewTools(state,action,closeMenu,play,scales,syncNow);
  const when=$('#when'),whenClock=$('#whenClock'),zone=$('#zone');
  const time=$('time'),clock=$('#clock'),zoneLabel=$('#zoneLabel');
  let selectedZone=8;
  function setFields(days){
    const {date,clock}=calendarParts(days,selectedZone);
    when.value=date;whenClock.value=clock;zone.value=String(selectedZone);
    showPreview();
  }
  const selectedTime=()=>calendarDays(when.value,whenClock.value,selectedZone);
  const km=distance=>Math.round(distance).toLocaleString('en-US')+' km';
  const percent=f=>(100*f).toFixed(1)+'%';
  function showPreview(){
    const days=selectedTime();
    if(!Number.isFinite(days)||!when.validity.valid||!whenClock.validity.valid){
      $('#phasePreview').hidden=$('#solarSeparation').hidden=true;
      $('#timeSource').textContent='请选择完整的日期和时间';return;
    }
    const info=lunarConditions(days);
    $('#phasePreview').hidden=$('#solarSeparation').hidden=false;
    $('#phaseName').textContent=info.name+' · 照亮 '+percent(info.illuminated);
    $('#phaseStats').textContent=km(info.distance)+' · 日月距角 '+info.elongation.toFixed(1)+'°';
    $('#timeSource').textContent=(hasEphemeris(days)?'JPL DE440s':'近似轨道')+' · 从地心看月球';
    const observer=state.focus>MOON?satellites[state.focus-MOON].parent:state.focus>0&&state.focus<=PLUTO?state.focus:3;
    $('#solarSeparation span').textContent='从'+bodies[observer].name+'看，太阳与银心相距';
    $('#solarSeparation strong').textContent=solarSeparation(days,observer).toFixed(1)+'°';
    const waxing=info.phase<180,side=waxing?1:0;
    const t=1-2*info.illuminated;
    const arc='M24 2 A22 22 0 0 '+side+' 24 46 A'+(22*Math.abs(t)).toFixed(3)+' 22 0 0 '+(t<0?side:1-side)+' 24 2Z';
    $('#phaseDisk path').setAttribute('d',arc);
  }
  menu('calendar',()=>{selectedZone=state.zone;setFields(state.days)});
  when.oninput=whenClock.oninput=showPreview;
  zone.onchange=()=>{
    const before=selectedTime();
    selectedZone=Number(zone.value);
    setFields(Number.isFinite(before)?before:state.days);
  };
  $('#midnight').onclick=()=>{whenClock.value='00:00:00';showPreview()};
  function syncNow(){
    action.timeline.sync();
    renderTimeControls();
  }
  function seek(days){
    action.timeline.seek(days);
    renderTimeControls();
  }
  $('#today').onclick=()=>{
    action.views.record();
    state.zone=selectedZone;
    syncNow();
    closeMenu();action.dateChanged();updateDate();
  };
  $('#calendarMenu').onsubmit=ev=>{
    ev.preventDefault();
    const days=selectedTime();
    if(!Number.isFinite(days))return;
    action.views.record();
    state.zone=selectedZone;
    seek(days);
    closeMenu();action.dateChanged();updateDate();
  };
  let last='',lastPhase=null;
  function updateDate(){
    const second=Math.floor(Math.round(state.days*DAY)/1000);
    const key=second+'-'+state.zone;
    if(last!==key){
      last=key;
      const fields=calendarParts(state.days,state.zone);
      const label=fields.date.replaceAll('-','.');
      if(time.textContent!==label)time.textContent=label;
      time.dateTime=fields.date+'T'+fields.clock+(state.zone?'+08:00':'Z');
      clock.textContent=fields.clock;
      const z=state.zone?'北京':'UTC';
      if(zoneLabel.textContent!==z)zoneLabel.textContent=z;
    }
    if(state.focus===MOON&&lastPhase!==second){
      lastPhase=second;
      const info=lunarConditions(state.days);
      const values=$('#details dl').querySelectorAll('dd');
      const distance=km(info.distance),label=info.name+' '+percent(info.illuminated);
      if(values[2].textContent!==distance)values[2].textContent=distance;
      if(values[3].textContent!==label)values[3].textContent=label;
    }
  }
  function updateStudy(){
    const lunar=state.focus===MOON;
    const special=$('#specialStudy');
    special.hidden=state.satelliteView||state.focus!==5;
    special.textContent='大红斑';
    special.title='跟随大红斑 · 模拟补光 (J)';
    special.setAttribute('aria-pressed',String(state.storm));
    $('#daySide').textContent=lunar?'月球正面':'向阳面';
    $('#daySide').title=lunar?'观察朝向地球的一面':'转到向阳面观察云层';
    if(state.focus>MOON){
      const moon=satellites[state.focus-MOON],parent=bodies[moon.parent].name;
      $('#normal').textContent='向阳面';
      $('#daySide').textContent='回望'+parent;
      $('#daySide').title='从'+moon.name+'附近回望'+parent;
      const titan=moon.en==='Titan';
      $('#alternate').textContent=titan?(state.titanSurface?'看大气':'模拟地表'):'背面';
      $('#backlight').hidden=$('#alternate').hidden=$('#daySide').hidden=false;
      $('#backlight').setAttribute('aria-pressed',String(!state.manualAim&&state.moonView==='backlit'));
      for(const [id,view] of [['normal','sun'],['daySide','parent'],['alternate','far']])
        $('#'+id).setAttribute('aria-pressed',String(titan&&id==='alternate'?!!state.titanSurface:!state.manualAim&&state.moonView===view));
      return;
    }
    if(lunar){
      $('#normal').textContent='向阳面';$('#alternate').textContent='月球背面';
      $('#backlight').hidden=true;$('#alternate').hidden=$('#daySide').hidden=false;
      for(const [id,view] of [['normal','sun'],['daySide','near'],['alternate','far']])
        $('#'+id).setAttribute('aria-pressed',String(!state.manualAim&&state.moonView===view));
      return;
    }
    const isEarth=state.focus===3,isSun=state.focus===0,inBelt=state.focus===bodies.length;
    const alt=inBelt?state.rockDetail:isEarth?state.night:isSun&&state.photosphere;
    $('#normal').textContent=inBelt?'对比火星':isSun?'太阳活动':isEarth?'晨昏线':'向阳面';
    $('#alternate').textContent=inBelt?'近看细节':isSun?'光球黑子':'城市夜景';
    $('#alternate').hidden=!inBelt&&!isSun&&!isEarth;
    $('#backlight').hidden=isSun||inBelt;
    $('#daySide').hidden=!isEarth;
    $('#daySide').setAttribute('aria-pressed',String(state.daySide&&!state.manualAim));
    $('#normal').setAttribute('aria-pressed',String(!state.storm&&!state.satelliteView&&!state.manualAim&&!alt&&!state.backlight&&!state.daySide));
    $('#alternate').setAttribute('aria-pressed',String(!state.manualAim&&alt));
    $('#backlight').setAttribute('aria-pressed',String(state.backlight&&!state.manualAim));
  }
  let hintTimer;
  function updateFocus(){
    syncFrame();
    const lunar=state.focus===MOON;
    const satellite=state.focus>MOON;
    const b=state.focus>=MOON?satellites[state.focus-MOON]:bodies[state.focus];
    const parent=satellite?b.parent:state.focus;
    $('#back').lastChild.textContent=satellite?'返回'+bodies[parent].name:'返回全景';
    $('#details').classList.toggle('satelliteDetail',satellite);
    satellitePicker.hidden=parent<4||parent>8;
    if(!satellitePicker.hidden){
      satellitePicker.replaceChildren();
      if(!satellite){
        const prompt=new Option('探索卫星 · '+moonCount(parent)+' 颗','');
        prompt.disabled=prompt.selected=true;satellitePicker.add(prompt);
      }
      satellites.forEach((m,i)=>{
        if(m.parent===parent)satellitePicker.add(new Option(m.name+' · '+m.en,MOON+i,false,state.focus===MOON+i));
      });
    }
    surfaceControls();
    action.earth(state.focus===3);
    const inBelt=state.focus===bodies.length;
    const compareRock=inBelt&&state.scale!==0;
    const count=moonCount(state.focus);
    updateSpeedHint();
    document.body.classList.toggle('inspect',!!b||compareRock);
    normalOption.hidden=!state.flightView;
    $('#focusList').children[freeIndex].hidden=!!state.cosmic;
    const cosmos=state.cosmic&&action.isCosmos();
    $('#cosmos').setAttribute('aria-pressed',String(cosmos));
    $('#cosmos').title=cosmos?'退出宇宙模式 · 返回太阳系全景':'宇宙模式 · 从上海出发';
    $('#focus span').textContent=state.cosmic?(cosmos?'宇宙模式':'银河之旅'):b?b.name:inBelt?'小行星带':state.roaming?'选择天体':state.flightView?'正常视角':state.outer?'柯伊伯带':'全景视角';
    $('#outerInfo').hidden=!state.outer||!!state.flightView;
    $('#fly').setAttribute('aria-pressed',String(state.roaming));
    $('#fly').title=state.roaming?'原地切回正常视角 (V) · 返回全景 (R)':'自由视角 (V) · 左键环顾，右键平移，WASD 移动，Q/E 升降';
    clearTimeout(hintTimer);
    $('#flyHint').hidden=!state.roaming;
    if(state.roaming)hintTimer=setTimeout(()=>{$('#flyHint').hidden=true},4700);
    $('#details').hidden=!b&&!compareRock;
    for(const key of opts)$('#'+key).disabled=inBelt?key==='orbits'||!compareRock:!!b&&!count;
    $('#orbits').setAttribute('aria-pressed',String(b?state.localOrbits:state.orbits));
    $('#orbits').title=count?'显示或隐藏卫星轨道 (O)':'显示或隐藏轨迹 (O)';
    $('#names').title=count?'显示或隐藏卫星名称 (L)':'显示或隐藏标注 (L)';
    $('#satView').hidden=!count&&!lunar&&!satellite;
    $('#satView').setAttribute('aria-pressed',String(state.satelliteView));
    $('#satView span').textContent=state.satelliteView?'行星特写':state.focus===3||lunar?'地月同框':'卫星全景';
    $('#satView').title=satellite?'返回'+bodies[parent].name+'卫星全景 (M)':lunar?'返回地月同框 (M)':state.satelliteView?'返回行星特写 (M)':'查看 '+count+' 颗卫星的轨道 (M)';
    $('#details').classList.toggle('planet',lunar||!!b?.year);
    $('#details').classList.toggle('belt',compareRock);
    if(!b&&!compareRock)return;
    $('.study').hidden=false;
    updateStudy();
    if(compareRock){
      const ratio=state.rockKm/bodies[4].km*100;
      $('#details').style.setProperty('--tint','#efba91');
      $('.heading h2').textContent='小行星带';
      $('.heading span').textContent='Asteroid belt';
      const diameter=(2*state.rockKm).toLocaleString('en-US',{maximumFractionDigits:3});
      $('dl').innerHTML=`<div><dt>所选天体直径</dt><dd>${diameter} km</dd></div>
        <div><dt>火星平均直径</dt><dd>${diameterKm(bodies[4])}</dd></div>
        <div><dt>占火星直径</dt><dd>${ratio.toFixed(2)}%</dd></div>`;
      return;
    }
    $('#details').style.setProperty('--tint',b.tint);
    $('.heading h2').textContent=b.name;
    $('.heading span').textContent=b.en;
    const stats=[['类型',lunar?'地球的天然卫星':b.kind],['平均直径',diameterKm(b)]];
    if(satellite){
      stats[0]=['母行星',bodies[parent].name];
      stats.push(['公转周期',rotationPeriod(b.period)],['轨道半长轴',km(b.axisKm)]);
    }
    else if(lunar){
      stats[0]=['公转周期',rotationPeriod(b.period)];
      stats.push(['地月中心距离',''],['地心月相','']);
    }
    else{
      if(b.year)stats.push(['自转周期',rotationPeriod(b.day)]);
      stats.push(b.year?['公转周期',b.year<=700?+b.year.toFixed(2)+' 天':+(b.year/365.25).toFixed(2)+' 年']:['赤道自转周期','约 25 天']);
    }
    const symbols=['cluster','diameter',lunar?'ruler':'spin','orbit'];
    $('dl').innerHTML=stats.map(([a,c],i)=>`<div><dt>${icon(symbols[i])}${a}</dt><dd>${c}</dd></div>`).join('');
    if(lunar){lastPhase=null;updateDate()}
  }
  window.addEventListener('resize',closeMenu);
  document.addEventListener('pointerdown',ev=>{
    if(openBtn&&!openBtn.contains(ev.target)&&!ev.target.closest('.popup'))closeMenu();
  });
  const flightKey=code=>/^Key[WASDQE]$/.test(code)||code==='ShiftLeft'||code==='ShiftRight';
  document.addEventListener('keyup',ev=>{
    if(ev.key==='Shift')action.key('Shift',ev.shiftKey);
    else if(flightKey(ev.code))action.key(ev.code,false);
  });
  document.addEventListener('keydown',ev=>{
    if(guide.open||$('#savedViews').open||ev.ctrlKey||ev.altKey||ev.metaKey)return;
    if(ev.code==='Escape'){
      if(openBtn){openBtn.focus();closeMenu()}
      else action.escape();
      return;
    }
    if(ev.target.closest('input,form,[contenteditable]'))return;
    if(ev.code==='KeyZ'){
      ev.preventDefault();
      if(!ev.repeat){closeMenu();action.explore('galaxy')}
      return;
    }
    if(state.cosmic&&['ArrowLeft','ArrowRight','Space'].includes(ev.code)&&!ev.target.matches('button:focus-visible')){
      ev.preventDefault();
      if(!ev.repeat)action.tripKey(ev.code);
      return;
    }
    if(ev.code==='BracketLeft'||ev.code==='BracketRight'){
      ev.preventDefault();
      if(!ev.repeat)tools.step(ev.code==='BracketLeft'?-1:1);
      return;
    }
    if(ev.code==='KeyV'){
      if(!ev.repeat)action.roam();
      return;
    }
    if(flightKey(ev.code)){
      if(ev.repeat)return;
      if(!ev.code.startsWith('Shift')){ev.preventDefault();closeMenu()}
      if(ev.code.startsWith('Key'))action.key(ev.code,true);
      action.key('Shift',ev.shiftKey);
      return;
    }
    if(ev.code==='Space'&&ev.target.matches('button:focus-visible'))return;
    const shortcut={Space:'toggle',Minus:'slow',Equal:'fast',NumpadAdd:'fast',NumpadSubtract:'slow',KeyL:'names',KeyO:'orbits',KeyR:'home',KeyF:'full'}[ev.code];
    if(shortcut){
      ev.preventDefault();
      if(!ev.repeat){closeMenu();$('#'+shortcut).click()}
    }
    if(ev.code==='KeyG'&&!ev.repeat)setFrame(!state.galactic);
    if(ev.code==='KeyP'&&!ev.repeat)action.focus(PLUTO);
    if(ev.code==='KeyK'&&!ev.repeat)action.outer();
    if(ev.code==='KeyC'&&!ev.repeat&&state.focus===3){closeMenu();$('#cloudSwitch').click()}
    if(ev.code==='KeyB'&&!ev.repeat&&state.focus>0&&(bodies[state.focus]||state.focus>MOON)){closeMenu();setStudy(false,true)}
    if(ev.code==='KeyH'&&!ev.repeat&&!panel.hidden){closeMenu();panel.click()}
    if(ev.code==='KeyN'&&!ev.repeat){closeMenu();action.focus(MOON)}
    if(ev.code==='KeyM'&&!ev.repeat&&(state.focus>=MOON||moonCount(state.focus))){closeMenu();$('#satView').click()}
    if(/^Digit[0-9]$/.test(ev.code)&&!ev.repeat){closeMenu();action.focus(ev.code==='Digit9'?BELT:Number(ev.code.at(-1)))}
  });
  const reference=$('#marsReference');
  const ruler=$('#distanceGuide'),bar=ruler.querySelector('i'),unit=$('#distanceGuide > div span');
  const inner=$('#inner span');
  let lastMeasure=0;
  $('#inner').onclick=action.inner;
  function distanceGuide(pxPerAU){
    const visible=state.accurate&&state.names&&!state.physical&&state.focus<0;
    if(ruler.hidden===visible)ruler.hidden=!visible;
    if(!visible)return;
    const label=state.inner?'返回全景':'放大内行星';
    if(inner.textContent!==label)inner.textContent=label;
    const measure=innerWidth<600?-pxPerAU:pxPerAU;
    if(measure===lastMeasure)return;
    lastMeasure=measure;
    const km=pxPerAU>8000;
    const px=km?pxPerAU/AU_KM:pxPerAU;
    const limit=(innerWidth<600?88:124)/px;
    const base=10**Math.floor(Math.log10(limit));
    const length=base*(limit>=base*5?5:limit>=base*2?2:1);
    const text=length.toLocaleString('en-US',{maximumFractionDigits:4})+(km?' km':' AU');
    if(unit.textContent!==text)unit.textContent=text;
    const width=(px*length).toFixed(1)+'px';
    if(bar.style.width!==width)bar.style.width=width;
  }
  let lastReference='';
  function marsReference(show,x,y,r,rockRadius){
    if(!show||r<26||r>Math.max(innerWidth,innerHeight)){
      if(!reference.hidden)reference.hidden=true;
      return;
    }
    if(reference.hidden)reference.hidden=false;
    const key=[x,y,r,rockRadius<1.5].join('|');
    if(lastReference===key)return;
    lastReference=key;
    reference.style.width=reference.style.height=(r*2)+'px';
    reference.style.transform=`translate3d(${x-r}px,${y-r}px,0)`;
    reference.classList.toggle('tiny',rockRadius<1.5);
  }
  syncNow();updateDate();
  function restore(view,bookmark){
    closeMenu();
    action.timeline.seek(view.scene.days,!bookmark&&state.playing,rates[savedRate(view)]??rates[defaultRateIndex]);
    renderTimeControls();
    syncFrame();syncScale();
    slider.value=state.compression;
    updateDistance();updateFocus();updateDate();
  }
  return {updateDate,updateFocus,updateStudy,closeMenu,marsReference,distanceGuide,updateEarthZoom,play,setRate,restore,syncScale,syncNow,seek,updateDistance};
}
