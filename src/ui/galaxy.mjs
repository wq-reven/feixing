import {MathUtils} from 'three';
import {cmbInterface} from './cmb.mjs';
import {LY,R0,solarDiameter,stages,lastStop} from '../core/cosmic-zoom.mjs';
import {milestones,localGroup} from '../astronomy/local-group.mjs';
import {AU,AU_KM} from '../astronomy/orbits.mjs';
import {solarBodies} from '../astronomy/bodies.mjs';
const $=id=>document.getElementById(id);
const {smoothstep}=MathUtils;
// HYG catalogue row and the field width in light years at which the
// moving shot clears enough space to name Sirius, Procyon and Epsilon Eridani.
const featuredStars=new Map([[8,10.2],[20,12.8],[12,16]]);
// Keep the principal galaxies along the flight and the named survey
// clusters visible when the controls disappear.
const majorGalaxies=new Set(['mw',...localGroup.map(g=>g.id),
  'NGC3031','NGC3034','NGC5457','NGC5194','NGC4565','NGC4486',
  'localGroup','virgoCluster','laniakea']);
const ly=d=>d.toFixed(d<10?2:1)+' 光年';
const farDistance=d=>d>=1e8?+(d/1e8).toFixed(2)+' 亿光年':(d/10000).toFixed(d>=1e6?0:1)+' 万光年';
const updateText=(node,s)=>{if(node.textContent!==s)node.textContent=s};
const number=n=>(+n.toPrecision(3)).toLocaleString('en-US',{maximumFractionDigits:5});
const solarCount=n=>n>=1e12?number(n/1e12)+' 万亿':n>=1e8?number(n/1e8)+' 亿':n>=1e4?number(n/1e4)+' 万':number(n);
function directionOf(body,w,h){
  const dx=body.screen.x/w-.5,dy=body.screen.y/h-.5;
  const horizontal=dx<-.10?'左':dx>.10?'右':'';
  const vertical=dy<-.12?'上':dy>.12?'下':'';
  return horizontal||vertical?'画面'+horizontal+vertical+'方':'画面中央';
}
function groupRuler(pins){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.id='groupRuler';svg.setAttribute('aria-hidden','true');
  svg.innerHTML='<path/><path/>';
  pins.append(svg);
  const to=localGroup[0].pos;
  return (project,alpha)=>{
    const start=project(),end=project(to.x,to.y,to.z);
    if(!start||!end||alpha<=0){svg.style.display='none';return}
    const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx,dy);
    if(length<140){svg.style.display='none';return}
    const x=dx/length,y=dy/length;
    svg.style.display='';svg.style.opacity=alpha;
    const gap=Math.max(13,length*.03);
    svg.firstElementChild.setAttribute('d','M'+(start[0]+gap*x)+' '+(start[1]+gap*y)+' L'+(end[0]-gap*x)+' '+(end[1]-gap*y));
    let d='';
    // Place each tick in 3D, at an actual 100,000 ly interval from the Sun.
    for(let i=1;i<=24;i++){
      const t=i*100000/to.length(),pt=project(to.x*t,to.y*t,to.z*t);
      if(!pt)continue;
      const step=i%5===0?6:2.6;
      d+='M'+(pt[0]-y*step)+' '+(pt[1]+x*step)+' l'+2*y*step+' '+(-2*x*step);
    }
    svg.lastElementChild.setAttribute('d',d);
  };
}

export function tripInterface(zoom,model,state,select,play,exit,scaleBy,redraw,visitProxima,visitCore){
  const title=$('tripTitle'),dock=$('tripControls'),pins=$('galaxyPins'),rail=$('tripStops');
  const playButton=$('tripPlay'),icon=playButton.querySelector('use'),startButton=$('cosmosStart');
  const measure=document.createElement('section');
  const rulerButton=$('tripMeasure');
  rulerButton.onclick=()=>{
    if(!zoom.current)return;
    zoom.current.measuring=!zoom.current.measuring;
    rulerButton.setAttribute('aria-pressed',String(zoom.current.measuring));
    redraw();
  };
  const drawRuler=groupRuler(pins);
  const cmb=cmbInterface(model.horizon,zoom,redraw);
  measure.className='tripScale';
  measure.innerHTML='<b></b><em></em><span></span><i></i><section><button>拉近 10 倍</button><button>拉远 10 倍</button></section>';
  const [closer,wider]=measure.querySelectorAll('button');
  closer.onclick=()=>scaleBy(.1);
  wider.onclick=()=>scaleBy(10);
  pins.append(measure);
  const markers=new Map();
  const hitAreas=[];
  function pick(x,y){
    return hitAreas.find(a=>x>=a.left&&x<=a.right&&y>=a.top&&y<=a.bottom);
  }
  let proximaPoint=null;
  function hitProxima(x,y,touch){
    if(!proximaPoint)return false;
    if(Math.hypot(x-proximaPoint[0],y-proximaPoint[1])<(touch?26:14))return true;
    const pin=markers.get('star0');
    if(!touch||!pin||pin.hidden)return false;
    const box=pin.lastElementChild.getBoundingClientRect();
    return x>=box.left&&x<=box.right&&y>=box.top-8&&y<=box.bottom+8;
  }
  const buttons=stages.map(([key,label],i)=>{
    const button=document.createElement('button');
    button.dataset.stop=key;
    button.innerHTML='<span>'+label+'</span>';
    button.setAttribute('aria-label',label);
    button.onclick=()=>select(i);
    rail.append(button);
    return button;
  });
  rail.style.setProperty('--stops',stages.length);
  startButton.onclick=playButton.onclick=play;
  const pace=$('tripPace');
  pace.onclick=()=>{
    const speed=zoom.cyclePace();
    pace.textContent=speed+'×';
    pace.title='镜头速度 · 点击切换到'+(speed===1?'半速':speed===.5?'两倍速':'正常速度');
    pace.setAttribute('aria-label','镜头速度 '+speed+' 倍，点击切换');
  };
  const closeButton=$('tripExit');
  closeButton.onclick=exit;
  let last=-1,status='',visible=false,localKey='';
  function local(playing,hidden=false){
    const key=state.focus+'-'+playing+'-'+hidden;
    if(key===localKey)return;
    localKey=key;
    dock.hidden=hidden;
    closeButton.hidden=!playing;
    dock.dataset.stage=state.focus<0?'solarMap':state.focus===0?'solarClose':'localView';
    const verb=playing?'暂停镜头':'从当前视角播放';
    playButton.title=verb;
    playButton.setAttribute('aria-label',verb);
    icon.setAttribute('href',playing?'#pause':'#play');
    playButton.lastElementChild.textContent=playing?'暂停':'穿行';
    const start=state.focus<0?1:0;
    rail.style.setProperty('--step',start*100/lastStop+'%');
    const name=state.focus===0?'太阳':'地球';
    buttons[0].setAttribute('aria-label',name);
    buttons[0].firstElementChild.textContent=name;
    for(const [i,b] of buttons.entries())b.setAttribute('aria-current',String(i===start));
  }
  function show(on){
    if(visible===on)return;
    visible=on;
    startButton.hidden=true;
    title.hidden=pins.hidden=rulerButton.hidden=!on;
    dock.hidden=false;closeButton.hidden=!on;
    status=localKey='';
    rulerButton.setAttribute('aria-pressed',String(on&&zoom.current.measuring===true));
    document.body.classList.toggle('cosmic',on);
    $('labels').style.opacity='';
    $('labels').hidden=false;
    last=-1;
  }
  function update(pose,w,h,moon){
    const {mapLevel:level,camera}=pose;
    const span=pose.flybyTime!==undefined&&level<1?pose.dist*Math.min(w,h)/(pose.f*AU):
      pose.span*(zoom.current.free?.ratio??1);
    const nearCore=pose.coreDistance<3200||zoom.current.free?.core&&pose.coreDistance<38000,close=pose.coreRadii<3200;
    const stage=nearCore?6:pose.stage===3&&!zoom.current.free&&level>3.02?4:pose.stage;
    const target=pose.galaxyTarget&&[...model.companions,...model.landmarks].find(item=>item.id===pose.galaxyTarget);
    const detail=target&&span/LY<target.radius*8?target:null;
    const distance=pose.environmentSpan/LY;
    const passage=stage===4&&distance>=30;
    const triplePos=distance>.28&&distance<183&&model.names.get(0)?.pos;
    const triplePoint=triplePos&&model.project(triplePos.x,triplePos.y,triplePos.z,camera);
    const inFrame=triplePoint&&triplePoint[0]>=0&&triplePoint[0]<=w&&triplePoint[1]>=0&&triplePoint[1]<=h;
    const stellarTitle=stage===4&&!zoom.current.free&&distance<10&&inFrame?'三体':
      zoom.touring&&level>=2.86&&distance<10?'太阳':null;
    const between=level>8.12&&stage===8;
    const remoteWeb=stage===11&&pose.fieldMpc>850;
    const sunlight=pose.flybyChapter==='sun';
    const passing=pose.flyby?.group.visible&&pose.flyby.depth>pose.flyby.rad?pose.flyby:null;
    const landmark=passing??pose.landmark;
    const start=zoom.current.departure;
    const ready=start?.city==='shanghai'&&pose.level===0&&!zoom.current.free&&!zoom.playing;
    if(startButton.hidden===ready)startButton.hidden=!ready;
    const launchName=start?.city==='shanghai'?'上海':start?.polar?'南极大陆':null;
    const aboveStart=launchName&&stage===0&&span<.0001&&(pose.flybyTime??0)<(start.polar?8:3.1)&&!zoom.current.free;
    const lunar=pose.flybyChapter?pose.flybyChapter==='pair':
      pose.departure===3&&stage===0&&(pose.lunarDeparture?pose.dist>pose.lunarDeparture:span>.0013);
    const titleKey=stellarTitle??(landmark?'pass-'+landmark.en:aboveStart?launchName:sunlight?'sunlight':lunar?'earthMoon':remoteWeb?'remoteWeb':detail?detail.id:close?'blackhole':nearCore?'nucleus':pose.iceDetail?'ice':passage?'passage':between?'between':stage);
    const immersive=document.body.classList.contains('immersive');
    const measuring=zoom.current.measuring===true&&!immersive;
    cmb.update(pose.fieldMpc,measuring);
    proximaPoint=null;
    hitAreas.length=0;
    const tiny=w<700||h<=500;
    const solarFade=1-smoothstep(span,119,260);
    const entry=state.uniformTrip?smoothstep(level,.09,.18):state.accurate?smoothstep(level,.26,.39):smoothstep(level,.73,.92);
    const names=$('labels');
    names.style.opacity=String(solarFade*entry);
    names.hidden=pose.solarOverview||solarFade*entry<.01||!!zoom.current.free?.deep;
    if(titleKey!==last){
      last=titleKey;
      const solar=zoom.current.source===0;
      const origin=zoom.current.departure&&solarBodies[zoom.current.source];
      const [,name,description]=detail?[detail.id,detail.name,'距太阳约 '+farDistance(detail.distance)+' · 三维重建示意']:
        close?['blackhole','人马座 A*','银心黑洞 · 吸积盘艺术模拟']:
        nearCore?['nucleus','银河系中心','核星团 · 恒星分布示意']:
        pose.iceDetail?['oort','奥尔特云 · 冰质天体','冰岩近景为放大示意，尺寸和亮度经过调整']:
        passage?['nearby','星际空间','远处恒星的位置和亮度为模拟示意']:
        remoteWeb?['web','宇宙网','远方的丝状结构为模拟']:
        between?['between','星系际空间','穿过邻近星系群 · 距离从太阳量起']:
        stage===0&&solar?['sun','太阳','直径约 139 万公里 · 日心距离与天体同一比例']:
        stage===0&&origin?[origin.en.toLowerCase(),origin.name,'天体直径与轨道使用同一比例']:stages[stage];
      title.firstElementChild.textContent=stellarTitle??(landmark?landmark.name:aboveStart?launchName:sunlight?'太阳':lunar?'地月系':name);
      title.lastElementChild.textContent=description;
      dock.dataset.stage=detail||nearCore?titleKey:stage===0&&solar?'sun':stages[stage][0];
      const startName=solar?'太阳':launchName??origin?.name??'地球';
      buttons[0].setAttribute('aria-label',startName);
      buttons[0].firstElementChild.textContent=startName;
      for(const [i,button] of buttons.entries())button.setAttribute('aria-current',String(i===stage));
    }
    const unavailable=stage===lastStop?model.horizon.failed:stage>=5&&model.unavailable||stage>=7&&model.fieldMissing||stage>=10&&model.webMissing;
    title.lastElementChild.hidden=!!passing||!landmark&&stage!==lastStop&&!remoteWeb&&!measuring&&!unavailable;
    if(landmark)updateText(title.lastElementChild,directionOf(landmark,w,h));
    if(unavailable)updateText(title.lastElementChild,model.horizon.failed&&stage===lastStop?'微波背景观测图暂时不可用':model.webMissing?'宇宙网数据暂时不可用，请刷新页面':model.fieldMissing?'河外星系数据暂时不可用':'银河分布图加载失败，请刷新页面');
    rail.style.setProperty('--step',Math.min(100,(nearCore?6:pose.level)*100/lastStop)+'%');
    const verb=zoom.playing?'暂停镜头':pose.level>=lastStop?'重新播放':nearCore?'返回银河系':'继续拉远';
    if(status!==verb){
      status=verb;
      playButton.title=verb+' (Z)';
      playButton.setAttribute('aria-label',verb);
      icon.setAttribute('href',zoom.playing?'#pause':pose.level>=lastStop?'#reset':'#play');
    }
    measure.hidden=!measuring||pose.iceDetail||!nearCore&&!state.uniformTrip&&level<1.94;
    if(!measure.hidden){
      const km=span<.1;
      const limit=(tiny?79:111)/Math.min(w,h)*(span/LY>.8?span/LY:km?span*AU_KM:span);
      const base=10**Math.floor(Math.log10(limit)),length=base*(limit>=5*base?5:limit>=2*base?2:1);
      const text=number(length)+(span/LY>.8?' 光年':km?' 公里':' AU');
      const viewWidth=span*w/Math.min(w,h);
      const across=viewWidth<.1?number(viewWidth*AU_KM/1e4)+' 万公里':viewWidth<.8*LY?number(viewWidth)+' AU':
        viewWidth/LY<1e4?number(viewWidth/LY)+' 光年':farDistance(viewWidth/LY);
      updateText(measure.firstElementChild,'视野宽约 '+across);
      updateText(measure.children[1],viewWidth<solarDiameter?'地球直径 × '+number(viewWidth*AU_KM/12742):
        level>7.4?'银盘直径 × '+number(viewWidth/LY/100000):'太阳直径 × '+solarCount(viewWidth/solarDiameter));
      updateText(measure.children[2],text);
      measure.children[3].style.width=((tiny?79:111)*length/limit).toFixed(2)+'px';
      closer.disabled=pose.level<=(zoom.current.free?.deep?0:zoom.current.start)+.0001;
      wider.disabled=pose.level>=lastStop+.349;
    }
    const occupied=[],seen=new Set();
    const narrowMap=stage===7&&h<=670&&h>500&&w<=700;
    measure.classList.toggle('right',narrowMap);
    if(!measure.hidden)occupied.push([narrowMap?w-154:0,narrowMap?w:tiny?150:186,h-(h<=500?139:w<=700?h<670?215:258:212),h]);
    const project=(x=0,y=0,z=0)=>model.project(x,y,z,camera);
    if(close||detail){
      drawRuler(project,0);
      for(const pin of markers.values())pin.hidden=true;
      return;
    }
    const core=project(0,0,-R0),sunPoint=project();
    // Keep the two leaders apart as Centauri passes close to the Sun.
    const pair=sunPoint&&triplePoint&&Math.hypot(sunPoint[0]-triplePoint[0],sunPoint[1]-triplePoint[1])<(tiny?38:72);
    const group=smoothstep(level,7.44,7.82);
    const home=1-smoothstep(level,8.02,8.17);
    drawRuler(project,measuring&&state.orbits?group*(1-smoothstep(level,8,8.09)):0);
    if(core&&distance>27000)occupied.push([core[0]-14,core[0]+14,core[1]-14,core[1]+14]);
    function label(id,pos,caption,sub,alpha,kind='',side=1,radius=0){
      if(!state.names||!pos||alpha<.01)return;
      const major=majorGalaxies.has(id)||id.startsWith('cluster');
      if(immersive&&!major)return;
      if(!measuring)sub='';
      const [x,y]=pos;
      const top=h<=500?55:w<=700?137:93,bottom=h-(h<=500?56:w<=700?145:107);
      if(x<0||x>w||y<0||y>h||id!=='star0'&&(y<top-10||y>bottom+10))return;
      const sun=kind==='solarMark',arm=kind==='armLabel';
      const width=arm?90:kind==='external'||kind==='milestone'?tiny?84:110:sub&&sun?tiny?104:138:tiny?75:91;
      const height=sub.includes('\n')?52:sub?tiny?33:37:21;
      let reach=kind==='external'?Math.max(tiny?17:28,radius*.86+9):sun?tiny?22:35:arm?0:kind==='nucleus'?tiny?26:52:(tiny?14:26)+radius;
      if(id==='star0')reach=Math.max(reach,(top-y+1)/.63,(y-bottom+1)/.63);
      let drop=id==='lmc'&&w<h?-1:sun&&core&&distance>27000?y<core[1]?-1:1:y<h*.5?-1:1;
      if(pair&&(sun||id==='star0'))drop=(sun?1:-1)*(sunPoint[1]<triplePoint[1]?-1:1);
      const choices=arm?[[0,0]]:[[side,drop],[-side,drop],[side,-drop],[-side,-drop],[side,0],[-side,0]];
      if(kind==='external'||id==='star0')choices.push([0,drop],[0,-drop]);
      for(const [sign,direction] of choices){
        const dx=sign*reach-(sign<0?width:sign?0:width*.5);
        const dy=direction*(reach*.63+height*.5)-height*.5;
        const left=x+dx,right=left+width,t=y+dy,b=t+height;
        if(left<6||right>w-6||t<top||b>bottom)continue;
        if(occupied.some(([a,c,d,e])=>a<right&&c>left&&d<b&&e>t))continue;
        occupied.push([left-4,right+4,t-4,b+4]);
        if(pos[2]&&alpha>.24)hitAreas.push({id,x,y,depth:pos[2],left,right,top:t,bottom:b,
          galaxy:kind==='external'&&id!=='mw'?id:undefined});
        if(!arm)occupied.push([x-10,x+10,y-10,y+10]);
        let pin=markers.get(id);
        if(!pin){
          pin=document.createElement('div');
          pin.className=kind;pin.dataset.pin=id;
          if(major)pin.classList.add('majorGalaxy');
          pin.innerHTML='<i class="leaderLine"></i><span class="caption"><span></span><small></small></span>';
          if(id==='star0'||id==='core'){
            const button=document.createElement('button');
            button.className='caption';
            button.setAttribute('aria-label',id==='core'?'银心 · 靠近黑洞':'三体 · 进入模拟');
            button.title=id==='core'?'靠近人马座 A*':'靠近三体，查看三颗恒星';
            button.innerHTML='<span></span><small></small>';
            button.onclick=id==='core'?visitCore:visitProxima;
            pin.lastElementChild.replaceWith(button);
          }
          pins.append(pin);markers.set(id,pin);
        }
        seen.add(id);
        pin.hidden=false;
        pin.style.transform='translate3d('+x+'px,'+y+'px,0)';
        pin.style.opacity=alpha;
        const cap=pin.lastElementChild,line=pin.firstElementChild;
        if(id==='star0'||id==='core')cap.disabled=alpha<.2;
        cap.style.textAlign=sign<0?'right':arm?'center':'left';
        cap.style.width=width+'px';
        cap.style.transform='translate('+dx+'px,'+dy+'px)';
        updateText(cap.firstElementChild,caption);updateText(cap.lastElementChild,sub);
        line.hidden=arm;
        if(!arm){
          const angle=Math.atan2(direction*.63,sign);
          const end=reach*Math.hypot(sign,direction*.63);
          const start=sun?9:id==='mw'?Math.max(4,end-25):Math.max(4,radius*.50);
          line.style.width=Math.max(0,end-start-3)+'px';
          line.style.transform='rotate('+angle+'rad) translateX('+start+'px)';
        }
        break;
      }
    }
    const full=smoothstep(distance,26500,67400);
    const local=smoothstep(level,6.21,6.66);
    const location=measuring&&full>.46?(tiny&&local<.55?'猎户座旋臂\n':'')+'距银心约 2.66 万光年':'';
    const left=core&&sunPoint&&sunPoint[0]<core[0]&&distance>27000&&!(w<h&&local>.3);
    if(!pose.solarOverview&&zoom.current.source===3&&state.uniformTrip&&moon.onScreen&&span<.055)
      label('moon',[moon.screen.x,moon.screen.y],'月球','',smoothstep(span,.00038,.0016)*(1-smoothstep(span,.019,.055)),'milestone');
    const sunOpacity=pose.solarOverview?1:smoothstep(span,213,620);
    label('sun',pose.sunCovered?null:sunPoint,'太阳',location,sunOpacity*pose.sunMarkerWeight,'solarMark',left?-1:1);
    const milkyLabel=immersive?smoothstep(level,5.85,6):pose.galaxyLabelWeight;
    if(core&&milkyLabel>0){
      // Keep the caption and its short leader outside the resolved disc.
      const radius=50000*pose.f/core[2];
      label('mw',core,'银河系','约 10 万光年宽',milkyLabel*home,'external',1,radius);
    }
    label('core',core,nearCore?'人马座 A*':'银心','',Math.max(nearCore?1:0,smoothstep(distance,17000,44000))*(1-local)*smoothstep(pose.coreRadii,680,2800),'nucleus',left?1:-1);
    if(distance>18000)for(const member of model.companions){
      const {id,pos,name,distance:range,alpha,radius}=member;
      const centre=project(pos.x,pos.y,pos.z);
      if(!centre||alpha<.19)continue;
      const size=(member.displayRadius??radius)*pose.f/centre[2];
      const brightness=smoothstep(distance,18000,56000)*smoothstep(alpha,.19,.74)*
        (id==='lmc'||id==='smc'?1-group:home);
      const away=centre[0]<w*.5&&!(id==='smc'&&w<h&&!narrowMap||id==='m31'&&w<h&&group>.5)?-1:1;
      label(id,centre,name,'约 '+farDistance(range),brightness,'external',away,size);
    }
    // Name a small selection, leaving the other members unobstructed. The
    // ruler shows heliocentric distances even as the eye crosses the cluster.
    if(level>7){
      // Reserve the bright centres before placing any captions. A more
      // distant neighbour's label can otherwise cross a passing nucleus.
      if(level>8)for(const item of model.landmarks){
        if(item.local||item.alpha<.2||item.size<14)continue;
        const p=project(item.pos.x,item.pos.y,item.pos.z);
        if(!p)continue;
        const r=Math.min(w*.38,h*.38,item.size*.63);
        occupied.push([p[0]-r,p[0]+r,p[1]-r,p[1]+r]);
      }
      let count=0;
      for(const item of model.landmarks){
        const {id,name,alpha,local:small,pos,size,distance:range}=item;
        const region=range>42000000?smoothstep(level,8.54,8.64):1-smoothstep(level,8.57,8.73);
        const opacity=alpha*(small?smoothstep(level,7.18,7.56)*home:smoothstep(level,8.01,8.13)*region)*
          (small?1:tiny?smoothstep(size,3,10):smoothstep(size,10,23))*(1-smoothstep(size,180,385));
        if(opacity<.06)continue;
        const pt=project(pos.x,pos.y,pos.z);
        if(!pt)continue;
        if(small&&model.companions.some(m=>{
          const p=project(m.pos.x,m.pos.y,m.pos.z);
          return p&&Math.hypot(p[0]-pt[0],p[1]-pt[1])<.9*m.displayRadius*pose.f/p[2]+6;
        }))continue;
        label(id,pt,name,'约 '+farDistance(range),opacity*(small?.79:.94),'external',pt[0]<w*.5?-1:1,size);
        if(seen.has(id)&&++count>=(tiny?3:small?5:6))break;
      }
    }
    const nearby=smoothstep(distance,9.6,14);
    const fadeNames=1-smoothstep(distance,26,30);
    if(state.names&&(pose.fieldMpc>8||immersive&&level>8.8)){
      const mpc=pose.fieldMpc;
      const far=smoothstep(mpc,190,310);
      let count=0;
      for(const area of model.regions){
        const {id,name,pos}=area;
        const close=id==='virgoCluster'||id==='localGroup';
        const core=id==='greatAttractor'||id==='laniakea';
        const weight=id==='laniakea'?smoothstep(far,.46,1):id==='greatAttractor'?1-smoothstep(far,0,.46):
          close||id==='cluster100003'||id==='cluster200002'||id==='cluster100006'?1-far:1;
        const onset=immersive&&id==='virgoCluster'?smoothstep(level,8.8,9):smoothstep(mpc,close?8:27,close?23:80);
        const alpha=weight*onset*(1-smoothstep(mpc,470,850));
        if(alpha<.05)continue;
        const pt=project(pos.x,pos.y,pos.z);
        if(!pt||pt[2]<.07*pose.dist/(LY*AU))continue;
        const sub=core?(id==='laniakea'?'约 5.2 亿光年宽':'引力汇聚区'):area.distance?'约 '+farDistance(area.distance):'银河系所在星系群';
        label(id,pt,name,sub,alpha*(core?1:.88),'milestone',pt[0]<w*.5?-1:1,core?12:5);
        if(seen.has(id)&&++count>=(tiny?4:8))break;
      }
    }
    // Match the catalogue shader's depth fade, including an off-axis
    // manual pullback where the Sun may already be behind the observer.
    const z=triplePoint?triplePoint[2]/distance:0;
    const triple=smoothstep(distance,.28,3)*smoothstep(z,.001,.032)*
      (1-smoothstep(z,1.75,6))*(1-smoothstep(distance,8,10.2));
    for(const {id,name,distance:range,pos} of milestones){
      const ratio=distance/range;
      const opacity=smoothstep(ratio,.55,1.6)*(1-smoothstep(ratio,4.8,8.6));
      if(opacity<.01)continue;
      label(id,project(pos.x,pos.y,pos.z),name,'约 '+Math.round(range).toLocaleString('en-US')+' 光年',
        opacity,'milestone',pos.x<0?-1:1);
    }
    if(fadeNames>0&&(nearby>0||triple>0))for(const [i,name] of model.names){
      const cue=featuredStars.get(i);
      if(i!==0&&(!nearby||!sunPoint||zoom.touring&&!cue))continue;
      const {x,y,z}=name.pos;
      const pt=i===0&&triplePos?triplePoint:project(x,y,z);
      if(!pt)continue;
      // Let a foreground star clear the edge before identifying it.
      // The optional distance is always relative to the Sun.
      const range=name.pos.length(),depth=sunPoint?pt[2]/sunPoint[2]:1;
      const pass=smoothstep(pt[2]/range,tiny?.34:.18,tiny?.62:.42)*(1-smoothstep(depth,.55,.77));
      // Reveal one name at a time in the slow pan. Outside playback
      // the map retains all selectable nearby stars, including Proxima.
      const alpha=fadeNames*(zoom.touring?
        (i===0?triple:smoothstep(distance,cue,cue*1.15)):
        Math.max(i===0?triple:0,.9*pass,nearby*smoothstep(distance,range*.7,range*1.8)));
      const clearance=i===0&&pair&&tiny?22:(tiny?12:18)*(1-smoothstep(depth,.23,.68));
      if(i===0&&alpha>.2)proximaPoint=pt;
      const distanceLabel=i===0?'比邻星 '+ly(range):ly(range);
      label('star'+i,pt,name.name,distanceLabel,alpha,'neighbour',x<0||i===0&&triple>0?-1:1,clearance);
    }
    const angle=smoothstep(Math.abs(pose.pitch),.14,.38)*(1-local);
    const arm=smoothstep(distance,9200,20100)*.96*angle;
    if(!tiny||!location)label('orion',project(-4400-full*4400,0,1780-full*2800),'猎户座旋臂','',arm,'armLabel');
    if(!tiny){
      label('perseus',project(-22900,0,-8580),'英仙臂','',full*.82*angle,'armLabel');
      label('sagittarius',project(17400,0,-7790),'人马臂','',full*.82*angle,'armLabel');
    }
    for(const [id,pin] of markers)if(!seen.has(id))pin.hidden=true;
  }
  return {show,local,update,hitProxima,pick,openCmb:cmb.open};
}
