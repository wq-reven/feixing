import {Vector3,Quaternion,PerspectiveCamera} from 'three';
import {localRange,solarRay} from '../core/stellar-flight.mjs';
import {rates,rateName,realTime} from '../core/rates.mjs';
import {calendarParts} from '../astronomy/calendar.mjs';
import css from './interface.css?inline';
import panel from './interface.html?raw';
import {Gravity,EraMonitor,TAU,DT,YEAR,dot,norm,ERA_INTERVALS,ERA_SIZE,ERA_STRIDE,readOrbit,newChaos} from './dynamics.mjs';
import {makeRenderer} from './renderer.mjs';

// Collect the original interaction state in a disposable session. The viewer
// drives its frames, so only one clock ever submits WebGL draws at a time.
export function mount(context,maps){
  const {container,exit,profile}=context;
  const root=container.attachShadow({mode:'open'});
  root.innerHTML='<style>'+css+'</style>'+panel;
  const events=new AbortController();
  const listen=(target,type,fn,options)=>target.addEventListener(type,fn,{...options,signal:events.signal});
  let observer,idle;
  const $=s=>root.querySelector(s);
  const $$=s=>[...root.querySelectorAll(s)];
  const stage=$('#stage'),dialog=$('#note');
  const clip=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const mix=(a,b,t)=>a+(b-a)*t;
  const smooth=(a,b,x)=>{let t=clip((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  const spec=[
   {name:'A',type:'黄巨星',temp:'5,400',tint:'#ffd599',halo:[1,.464,.132],bright:[1,.808,.536],trail:[1,.65,.31]},
   {name:'B',type:'蓝白星',temp:'8,600',tint:'#addaff',halo:[.265,.521,1],bright:[.688,.86,1],trail:[.445,.752,1]},
   {name:'C',type:'红矮星',temp:'3,900',tint:'#ffac90',halo:[1,.232,.091],bright:[1,.593,.32],trail:[1,.404,.234]},
   {name:'三体行星',type:'岩质行星',tint:'#a6e5ef',trail:[.39,.859,.91]}
  ];
  // AU is the unit of position. IAU 2012 B2 and 2015 B3 nominal conversions.
  // The three radii are model choices for the fictional stars, not a mass law.
  const AU_KM=149597870.7,SOLAR_KM=695700,EARTH_KM=6378.1;
  const radiiKm=Object.freeze([4*SOLAR_KM,1.8*SOLAR_KM,.65*SOLAR_KM,EARTH_KM]);
  const radiiAU=Object.freeze(radiiKm.map(km=>km/AU_KM));
  const radii=Object.freeze([.175,.128,.087,.0174]);
  let trueScale=false;
  const boostStars=$('#boostStars');
  // One multiplier for all three stars. The reference size depends only on
  // the viewport and never on the changing distances between the bodies.
  function overviewBoost(){
    return boostStars.checked?clip(800/Math.max(1,base),4,7):1;
  }
  function updateScaleHint(){
    const value=Number(overviewBoost().toFixed(1))+'×';
    $('#boostValue').textContent=value;
    $('#trueScale').title=trueScale?'返回观赏比例 (S)':'等比模式 · 全景恒星 '+value+' (S)';
  }
  const trailLengths=[341,364,341,180];
  const TRACK=Math.max(...trailLengths)+1,SAMPLE=12;
  let initialState;
  const speedText=$('#detail .speed');
  const dayFormat=new Intl.NumberFormat('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
  let sample, displayStamp=0, baseDpr=1, renderScale=1, perfTime=0, perfFrames=0, lightBudget=0, lastLayout=-1, lastInfo=-1;
  const era=new EraMonitor();
  const eraBox=$('#era'),eraButton=$('#eraToggle'),eraBody=$('#eraBody');
  const eraTitle=$('#eraTitle'),eraAge=$('#eraAge'),eraWhy=$('#eraReason');
  const eraHost=$('#eraHost'),eraRatio=$('#eraRatio'),eraCurve=$('#eraCurve'),eraFill=$('#eraFill'),eraEnd=$('#eraEnd');
  let lastObservation=null,eraBounds=null,customEraOpen=null,compactEraOpen=false;
  function compactEpoch(){
    return height<=540||width<=650||(width<=750&&!$('#detail').hidden);
  }
  function fitEra(){
    const open=compactEpoch()?compactEraOpen:(customEraOpen??true);
    eraBox.classList.toggle('alongside',!$('#detail').hidden);
    eraBox.classList.toggle('folded',!open);
    eraBody.hidden=!open;
    eraButton.setAttribute('aria-expanded',String(open));
    eraButton.title=open?'收起纪元说明':'展开纪元说明';
    lastObservation=null;lastLayout=-1;
  }
  function changeText(el,value){
    if(el.textContent!==value)el.textContent=value;
  }
  function drawEra(){
    const e=era.latest;
    if(!e)return;
    const age=Math.floor(Math.max(0,(sample.t-era.since)*YEAR+.00001)*10)/10;
    changeText(eraAge,'持续 '+dayFormat.format(age)+' 天');
    if(e===lastObservation)return;
    lastObservation=e;
    const star='恒星 '+spec[e.host].name;
    changeText(eraTitle,e.stable?'恒纪元':'乱纪元');
    eraBox.classList.toggle('steady',e.stable);
    if(eraBody.hidden)return;
    const reasons={
      steady:'行星持续环绕'+star+' 运行，接收的总光照较稳定。',
      handover:'近 30 天内，主导行星运动的恒星发生了更替。',
      unbound:'行星相对'+star+' 的速度一度达到或超过两体逃逸速度。',
      shared:star+' 的引力占比最低为 '+(100*e.minShare).toFixed(1)+'%，其他恒星也在明显牵引行星。',
      variable:'行星仍受'+star+' 主导，接收的总光照起伏较大。'
    };
    changeText(eraWhy,reasons[e.cause]);
    changeText(eraHost,star+' · '+(e.share*100).toFixed(1)+'%');
    const value=e.ratio<100?e.ratio.toFixed(2):Math.round(e.ratio).toLocaleString('en-US');
    changeText(eraRatio,'峰谷比 '+value);
    const y=v=>(37-33*v/e.high).toFixed(2);
    // Zero-baseline irradiance history. Rightmost point is the latest sample.
    let path='';
    for(let i=0;i<ERA_SIZE;i++){
      const s=era.samples[(era.cursor+i)%ERA_SIZE];
      path+=(i?'L':'M')+(i*208/ERA_INTERVALS).toFixed(1)+' '+y(s.flux);
    }
    eraCurve.setAttribute('d',path);
    eraFill.setAttribute('d',path+'L208 37H0Z');
    eraEnd.setAttribute('cy',y(e.flux));
  }
  function attachEra(){
    eraButton.onclick=e=>{
      if(compactEpoch())compactEraOpen=eraBody.hidden;
      else customEraOpen=eraBody.hidden;
      fitEra();drawEra();needsFrame();
      if(e.detail>0)eraButton.blur();
    };
    const bounds=()=>{
      eraBounds=eraBox.getBoundingClientRect();
      lastLayout=-1;needsFrame();
    };
    if(window.ResizeObserver){observer=new ResizeObserver(bounds);observer.observe(eraBox)}
    listen(window,'resize',bounds);
    bounds();
  }


  const bodies=spec.map((info,i)=>{
    const el=document.createElement('div');
    el.className='tag';
    el.style.setProperty('--tint',info.tint);
    const title=i===3?'三体行星':'恒星 '+info.name;
    el.innerHTML='<svg aria-hidden="true"><path/><circle r="2.1"/></svg><button title="跟随'+title+'"><strong>'+title+'</strong><small class="nums"></small></button>';
    if(i===3)el.querySelector('circle').remove();
    $('#marks').appendChild(el);
    const btn=el.querySelector('button');
    // Pointer taps are resolved by the same gesture as a drag. Keep
    // keyboard and assistive activation available on the native button.
    btn.onclick=e=>{if(e.detail===0)focusOn(i)};
    return {world:new Vector3(),local:new Vector3(),r:0,radius:radii[i],drawRadius:radii[i],history:[],x:0,y:0,depth:0,light:1,
      el,btn,path:el.querySelector('path'),dot:el.querySelector('circle'),text:el.querySelector('small'),dir:-1};
  });
  const {clock}=context;
  let backend,sim,showLabels=true,showTrails=true;
  let epochDay=clock.state.days,playing=clock.state.playing,rate=1;
  let passage=1,travelRange=localRange,homePath=null;
  const sunTarget=$('#sunTarget'),sun=context.sun;
  let steps=0,lag=0,elapsed=0,lastStamp=0,dirty=true,camMoving=true;
  let width=1,height=1,density=1,base=1,currentZoom=1,zoom=1,follow=-1,followMix=0;
  const camera=new PerspectiveCamera(30,1,.04,110);
  const pose=new Quaternion(),goalPose=new Quaternion(),origin=new Vector3();
  const axisX=new Vector3(1,0,0),axisY=new Vector3(0,1,0),axisZ=new Vector3(0,0,1);
  const camDist=localRange,wideLimit=.44;
  let portrait=0,cameraRange=camDist,midY=.5;
  let flight=null;
  // Screen-space offsets, in viewport fractions. The sky and orbit cameras
  // share a pointing direction but have different fields of view.
  const offset={x:0,y:0,skyX:0,skyY:0};
  let zoomAnchor=null;
  const sceneScale=z=>Math.max(wideLimit,currentZoom)/(cameraRange-z);
  const skyScale=()=>Math.pow(clip(currentZoom,wideLimit,8),.235);
  function updateOffset(ease){
    const a=zoomAnchor;
    if(a){
      // Scale each displacement from the cursor by the actual eased
      // magnification. Re-basing on every input also handles wheel reversals.
      const r=sceneScale(a.z)/a.scale,s=skyScale()/a.skyScale;
      offset.x=a.x+(a.before.x-a.x)*r;
      offset.y=a.y+(a.before.y-a.y)*r;
      offset.skyX=a.sx+(a.before.skyX-a.sx)*s;
      offset.skyY=a.sy+(a.before.skyY-a.sy)*s;
      return;
    }
    // Return smoothly to a centred lens on Home or a new follow target.
    for(const k in offset){
      const next=offset[k]*(1-ease);
      offset[k]=Math.abs(next)<1e-6?0:next;
    }
  }
  const needsFrame=()=>{dirty=true};
  function resize(){
    width=stage.clientWidth;height=stage.clientHeight;
    baseDpr=Math.min(devicePixelRatio||1,profile.dpr,2,Math.sqrt(Math.min(2600000,profile.pixels)/(width*height)));
    density=baseDpr*renderScale;
    perfTime=perfFrames=0;
    lastLayout=-1;
    fitEra();
    const old=portrait;
    portrait=smooth(1.09,1.84,height/width);
    if(old!==portrait) {
      goalPose.multiply(new Quaternion().setFromAxisAngle(axisZ,(old-portrait)*1.03));
      pose.copy(goalPose);
    }
    camera.aspect=width/height;
    backend.resize(width,height,density);
    needsFrame();
  }
  function restart(replay=false){
    if(!replay||!initialState)initialState=newChaos();
    const state=initialState;
    sim=new Gravity(state);
    sample=new Gravity(state);
    displayStamp++;lastLayout=lastInfo=-1;
    steps=lag=elapsed=0;
    epochDay=clock.state.days;
    const reverse=new Gravity(state),before=[];
    const traces=[[],[],[],[]];
    const n=TRACK-1;
    for(let j=0;j<n;j++){
      for(let i=0;i<4;i++)if(j<trailLengths[i])traces[i].push(reverse.p[i].slice());
      for(let k=0;k<SAMPLE;k++){
        reverse.step(-DT);
        if(before.length<ERA_INTERVALS&&(j*SAMPLE+k+1)%ERA_STRIDE===0)before.push(readOrbit(reverse));
      }
    }
    bodies.forEach((b,i)=>{
      b.history=[sample.p[i],...traces[i]];b.stamp=displayStamp;
      b.text.innerHTML=i===3?'':sim.m[i].toFixed(2)+' M<span class="solar">☉</span>';
      b.dir=-1;
    });
    era.seed(before,sim);
    home(true);
    lastStamp=0;
    updatePlay();
    needsFrame();
  }
  function advance(){
    // Use the same simulated instant as the main ephemeris. No integration
    // ticks are lost to frame caps, rate changes or pause/resume boundaries.
    const target=Math.max(0,clock.state.days-epochDay)/YEAR;
    // Bound catch-up after a suspended tab, keeping the UI responsive.
    lag=Math.max(0,Math.min(target-sim.t,DT*8192));
    // Continue every orbit outside the viewport. Distance alone cannot
    // distinguish an outbound leg of a bound trajectory from escape.
    while(lag>=DT){
      sim.step();steps++;lag-=DT;
      if(steps%ERA_STRIDE===0)era.observe(sim);
      if(steps%SAMPLE===0){
        ++displayStamp;
        for(let i=0;i<4;i++){
          const b=bodies[i], a=b.history, oldest=a.pop();
          for(let j=0;j<3;j++)oldest[j]=sim.p[i][j];
          a.splice(1,0,oldest);b.stamp=displayStamp;
        }
      }
    }
    // Integrate only the fractional part of the current physics tick on a
    // copy. This eliminates repeated frames without feeding variable steps
    // back into the long-term symplectic solution.
    for(let i=0;i<4;i++)for(let k=0;k<3;k++){
      sample.p[i][k]=sim.p[i][k];
      sample.v[i][k]=sim.v[i][k];
    }
    sample.t=sim.t;
    if(lag>0)sample.step(lag);
    elapsed=sample.t*YEAR/5; // original visual rotation unit was five days
    if(target-sample.t>1e-8)needsFrame();
  }
  // A wheel gesture on the planet travels from the existing view through
  // the full disc to terrain. Model radii and orbital coordinates stay in AU.
  const discStep=7,surfaceLimit=15,nearHeight=.46;
  const spinAxis=axisY.clone().applyAxisAngle(axisX,.13).applyAxisAngle(axisZ,-.31);
  let approach=null;
  function overviewVisible(){
    return follow<0||(approach&&approach.step<discStep-1.25);
  }
  function discRange(){
    const fill=Math.min(width,height)*(width<=650&&height>500?.306:.265);
    return camDist*base/fill; // centre distance in planet radii
  }
  function enterApproach(){
    const b=bodies[3],fromOrbit=follow===3;
    const nominal=discRange(),d0=b.depth/b.radius;
    // Clicking the planet or pressing P already puts the lens at the disc.
    // Wheel input during that flight inherits the distance currently visible.
    const ready=fromOrbit&&!flight&&Math.abs(d0-nominal)<.03;
    const step=ready?discStep:0;
    const ax=b.x/width-.5,ay=b.y/height-midY;
    const dist=Math.max(b.radius*(1+nearHeight),b.depth);
    const frame=fromOrbit?{x:0,y:0,skyX:0,skyY:0}:{...offset};
    const start=fromOrbit?camDist:cameraRange;
    const back=fromOrbit?new Vector3():origin.clone();
    const z=fromOrbit?camDist:dist;
    let progress=step;
    if(fromOrbit&&!ready)progress=discStep*clip(Math.log(z/dist)/Math.log(z/(b.radius*nominal)),0,1);
    const valid=Number.isFinite(ax+ay)&&Math.abs(ax)<=.53&&Math.abs(ay)<=.59&&b.depth>camera.near;
    const x=valid?ax:0,y=valid?ay:0;
    approach={
      step:progress,goal:progress,range:start,depth:z,home:back,backZoom:fromOrbit?1:currentZoom,
      startOffset:frame,anchorX:x,anchorY:y,mouseX:x,mouseY:y,
      startPose:pose.clone(),lastTime:elapsed
    };
    flight=null;zoomAnchor=null;follow=3;followMix=1;zoom=1;
    lastInfo=lastLayout=-1;showFollow(3);
  }
  function zoomPlanet(amount,x,y,onLabel=false){
    if(!amount)return;
    if(!approach)enterApproach();
    const a=approach;
    // The label may be a long way from a subpixel planet. It targets the disc.
    a.mouseX=onLabel?a.anchorX:x/width-.5;
    a.mouseY=onLabel?a.anchorY:y/height-midY;
    a.goal=clip(a.goal+amount,0,surfaceLimit);
    if(a.goal<.0001)a.goal=0;
    aimSky(gaze.x,gaze.y);
    needsFrame();
  }
  // Distance from the centre in radii. Parameterise the close part by height
  // above the surface, so large wheel deltas cannot cross the near plane.
  function groundDistance(step,disc){
    return 1+Math.exp(mix(Math.log(disc-1),Math.log(nearHeight),
      clip((step-discStep)/(surfaceLimit-discStep),0,1)));
  }
  function anchorTerrain(a,oldD,newD,focal){
    // Nearest intersection of the pointer ray with a unit sphere at depth d.
    // Rotate the orbit so that this same patch stays beneath the pointer.
    const dx=(a.mouseX-a.anchorX)*width/focal,dy=(a.anchorY-a.mouseY)*height/focal;
    const r2=dx*dx+dy*dy;
    if(r2<1e-14||Math.max(oldD*oldD-1,newD*newD-1)*r2>=.996)return;
    const hit=d=>{
      const t=(d-Math.sqrt(1-(d*d-1)*r2))/(1+r2);
      return new Vector3(dx*t,dy*t,d-t).normalize();
    };
    const q=new Quaternion().setFromUnitVectors(hit(newD),hit(oldD));
    pose.multiply(q).normalize();goalPose.multiply(q).normalize();
  }
  function updateApproach(dt,snap){
    const a=approach,b=bodies[3];
    const last=a.step;
    const ease=snap?1:1-Math.exp(-dt*11);
    // Bound travel per frame on fast touchpads, even on the true-scale view.
    const limit=dt*(trueScale&&last<discStep?9:15);
    a.step=snap?a.goal:last+clip((a.goal-last)*ease,-limit,limit);
    if(Math.abs(a.goal-a.step)<.0003)a.step=a.goal;
    const u=clip(a.step/discStep,0,1),near=smooth(.1,.95,u);
    const disc=discRange(),focal=camDist*base;
    const heightD=groundDistance(a.step,disc);
    if(last>discStep||a.step>discStep){
      anchorTerrain(a,groundDistance(last,disc),heightD,focal);
    }
    // Co-rotate at low altitude. A rapidly spinning world otherwise slides
    // through the entire window in a fraction of a second.
    const spin=(elapsed-a.lastTime)*.147*smooth(discStep,discStep+3,a.step);
    if(spin){
      const q=new Quaternion().setFromAxisAngle(spinAxis,spin);
      pose.premultiply(q).normalize();goalPose.premultiply(q).normalize();
    }
    a.lastTime=elapsed;
    const retreat=a.goal===0&&a.step<discStep*.52;
    if(retreat){
      const w=(1-smooth(0,.52,u))*(a.step===0?1:ease);
      pose.slerp(a.startPose,w);goalPose.slerp(a.startPose,w);
    }
    camera.quaternion.copy(pose);
    currentZoom=mix(a.backZoom,1,near);
    const d=a.step<discStep?Math.exp(mix(Math.log(a.depth),Math.log(b.radius*disc),u)):b.radius*heightD;
    const k=camDist*base*Math.max(wideLimit,currentZoom);
    offset.x=mix(a.startOffset.x,a.anchorX,near);
    offset.y=mix(a.startOffset.y,a.anchorY,near);
    offset.skyX=a.startOffset.skyX*(1-near);
    offset.skyY=a.startOffset.skyY*(1-near);
    // Travel along the original sight line. Move with the planet, even if
    // the simulation is playing, while conserving its screen coordinates.
    origin.set((offset.x-a.anchorX)*width*d/k,(a.anchorY-offset.y)*height*d/k,0)
          .applyQuaternion(pose).add(b.world);
    cameraRange=d;
    if(retreat){
      const back=1-smooth(0,.24,u);
      const reference=a.home.clone().add(new Vector3(0,0,a.range-a.depth).applyQuaternion(pose));
      origin.lerp(reference,back);
    }
    camera.near=Math.min(.04,cameraRange*.08);
    const wide=overviewVisible();
    if($('#detail').hidden!==wide){$('#detail').hidden=wide;fitEra();lastLayout=-1;}
    camMoving=a.step!==a.goal||pose.angleTo(goalPose)>.00001;
    if(a.step===0&&a.goal===0){
      approach=null;follow=-1;followMix=0;zoom=currentZoom=a.backZoom;
      cameraRange=a.range;origin.copy(a.home);
      Object.assign(offset,a.startOffset);
      zoomAnchor={x:0,y:0,z:0,sx:0,sy:0,before:{...offset},scale:sceneScale(0),skyScale:skyScale()};
      showFollow(-1);lastLayout=-1;camMoving=true;
    }
  }


  function updateCamera(dt,snap){
    const ease=snap?1:1-Math.exp(-dt*(6.5+rate*1.6)),friction=snap?1:1-Math.exp(-dt*12);
    pose.slerp(goalPose,friction);
    camera.quaternion.copy(pose);
    const inverse=pose.clone().invert();
    const slim=width<=650&&height>500;
    const top=slim?87:Math.max(height<501?58:88,height*.121);
    const bottom=slim?149:Math.max(height<501?63:107,height*.161);
    const area=Math.max(.45*height,height-top-bottom);
    const mid=(height-bottom+top)/2;
    midY=mid/height;
    for(let i=0;i<bodies.length;i++){
      const b=bodies[i];
      b.world.fromArray(sample.p[i]);
      b.local.copy(b.world).applyQuaternion(inverse);
      b.fraction=((steps%SAMPLE)+lag/DT)/SAMPLE;
    }
    // Base magnification is set by the viewport, independently of the orbits.
    const newBase=Math.min(width*mix(.236,.30,portrait),height*.314);
    if(base!==newBase){base=newBase;updateScaleHint()}
    if(approach){
      updateApproach(dt,snap);
    }else{
      // Approach the planet in 3-D instead of making its radius larger.
      const planetView=follow===3;
      // Past the wide-angle limit, manual zoom-out moves the camera back
      // so the observer can still see bodies beyond the old field of view.
      const wideRange=follow<0?camDist*Math.max(1,wideLimit/zoom):camDist;
      // The same field of view frames a focused object in either mode. For
      // physical radii move the lens closer instead of enlarging the body.
      const newZoom=follow>=0&&!planetView?zoom*clip(Math.min(width,height)*.235/(base*radii[follow]),1,16):zoom;
      const framing=planetView?Math.max(.108,camDist*base*radii[3]/(Math.min(width,height)*(slim?.306:.265))):wideRange;
      const targetRange=framing*(follow>=0?bodies[follow].radius/radii[follow]:1);
      if(snap)flight=null;
      if(flight){
        // Only an explicit focus command can start a close approach. Move
        // smoothly through several orders of magnitude in camera distance.
        flight.t=Math.min(1,flight.t+dt/flight.duration);
        const u=smooth(0,1,flight.t);
        cameraRange=Math.exp(mix(Math.log(flight.start),Math.log(targetRange),u));
        if(flight.t===1){cameraRange=targetRange;flight=null}
      }else{
        cameraRange=mix(cameraRange,targetRange,snap?1:1-Math.exp(-dt*(planetView?6.5:9.5)));
      }
      camera.near=Math.min(.04,cameraRange*.1);
      currentZoom=mix(currentZoom,newZoom,friction);
      if(Math.abs(currentZoom-newZoom)<1e-6)currentZoom=newZoom;
      if(!flight&&Math.abs(cameraRange-targetRange)<Math.min(1e-5,targetRange*1e-5))cameraRange=targetRange;
      updateOffset(friction);
      // Evaluate automatic framing at the neutral lens. A manual zoom must
      // not introduce an additional pan, especially when crossing 1x.
      function panOffset(axis,span){
        let lo=-Infinity,hi=Infinity;
        for(let i=0;i<bodies.length;i++){
          const b=bodies[i];
          const zSpan=camDist-b.local.z;
          if(zSpan<=camera.near)continue;
          const half=span*zSpan/(2*camDist*base)-radii[i];
          const left=b.local[axis]-half,right=b.local[axis]+half;
          // The planet may nudge the framing, but never push the stars away.
          if(i===3){
            if(lo>hi)break;
            const limit=.12*span/base;
            const offset=clip(0,left,right);
            return clip(clip(offset,-limit,limit),lo,hi);
          }
          lo=Math.max(lo,left);hi=Math.min(hi,right);
        }
        return lo<=hi?clip(0,lo,hi):(lo+hi)*.5;
      }
      const focus=bodies[follow];
      const center=focus?focus.world:new Vector3(
        panOffset('x',width*(slim?.88:.91)), panOffset('y',area*.97),0
      ).applyQuaternion(pose);
      followMix=mix(followMix,focus?1:0,ease);
      const panEase=snap?1:1-Math.exp(-dt*(3.8+rate));
      const tracking=trueScale?smooth(.55,.97,followMix):0;
      let blend=focus?Math.max(tracking,ease,followMix**2):panEase;
      if(flight&&flight.depart>=0){
        // Keep looking at the outgoing target until the camera has pulled back.
        const leave=smooth(.55,.95,flight.t);
        origin.lerp(bodies[flight.depart].world,1-leave);
        blend*=leave;
      }
      origin.lerp(center,blend);
      if(!focus&&followMix<.0001&&!flight){
        // When rotating the view, retain only lateral offsets in the new plane.
        const viewAxis=axisZ.clone().applyQuaternion(pose);
        origin.addScaledVector(viewAxis,-origin.dot(viewAxis));
      }
      camMoving=!!flight||cameraRange!==targetRange||pose.angleTo(goalPose)>.00001||newZoom!==currentZoom||
        (!zoomAnchor&&!!(offset.x||offset.y||offset.skyX||offset.skyY))||
        origin.distanceTo(center)>.00005||Math.abs(followMix-(focus?1:0))>.0001;
    }
    const px=base*Math.max(wideLimit,currentZoom);
    // Move the eye away in AU, keeping the local lens and the simulation
    // untouched. A distant triple fits into the original HYG light point.
    const distance=cameraRange*travelRange/localRange;
    const framing=smooth(.4,.95,passage);
    camera.position.set(0,0,distance).applyQuaternion(pose).add(origin);
    camera.near=Math.max(camera.near,distance*.001);
    camera.far=Math.max(110,distance*2.5);
    camera.fov=2*Math.atan(.5*height/(camDist*px))*360/TAU;
    const pin=context.anchor(width,height);
    const cx=pin?.x??.5,cy=pin?.y??(.5+(midY-.5)*framing);
    camera.setViewOffset(width,height,(.5-cx-offset.x*framing)*width,(.5-cy-offset.y*framing)*height,width,height);
    if(homePath){
      // The wide sky lens and the orbit lens differ. Unproject the actual
      // Sun pixel in the orbit lens so local bodies pass beside the eye.
      const m=camera.projectionMatrix.elements;
      const ray=new Vector3((2*homePath.x-1+m[8])/m[0],(1-2*homePath.y+m[9])/m[5],-1).normalize();
      const t=homePath.t/.23;
      camera.position.addScaledVector(ray.clone().applyQuaternion(pose),distance*2.5*t*t);
      if(!homePath.manual){
        const turn=new Quaternion().setFromUnitVectors(new Vector3(0,0,-1),ray);
        camera.quaternion.multiply(new Quaternion().slerp(turn,smooth(0,1,t)));
      }
    }
    camera.updateMatrixWorld();
    // Magnify the distant stellar discs only. The physical radii still set
    // the focus distance. Blend out the boost on a user-initiated approach.
    const distant=clip((cameraRange/camDist-.125)/.875,0,1);
    const starFactor=trueScale?mix(1,overviewBoost(),distant):1;
    const v=new Vector3();
    for(let i=0;i<4;i++){
      const b=bodies[i];
      b.depth=-v.copy(b.world).applyMatrix4(camera.matrixWorldInverse).z;
      v.copy(b.world).project(camera);
      b.x=(v.x+1)*width/2;b.y=(1-v.y)*height/2;
      b.drawRadius=b.radius*(i===3?1:starFactor);
      b.r=b.depth>0?px*b.drawRadius*camDist/b.depth:0;
    }
    for(let i=0;i<4;i++){
      const b=bodies[i];b.light=1;
      for(let o of bodies)if(o.depth>0&&o.depth<b.depth){
        const d=Math.hypot(o.x-b.x,o.y-b.y);
        b.light*=mix(.04,1,smooth(o.r-b.r,o.r+b.r,d));
      }
    }

  }
  // The sky follows the full camera orientation with a wider field of view
  // than the orbit lens to avoid sweeping an entire screen on a short drag.
  const gaze={x:0,y:0,tx:0,ty:0,moving:false};
  function aimSky(x=0,y=0){
    if(gaze.tx===x&&gaze.ty===y)return;
    gaze.tx=x;gaze.ty=y;gaze.moving=true;
    needsFrame();
  }
  const hoverX=()=>gaze.x*Math.min(26/width,.025);
  const hoverY=()=>gaze.y*Math.min(19/height,.027);
  function skyPosition(dt){
    const ease=1-Math.exp(-dt*9.5);
    gaze.x=mix(gaze.x,gaze.tx,ease);
    gaze.y=mix(gaze.y,gaze.ty,ease);
    gaze.moving=Math.abs(gaze.x-gaze.tx)+Math.abs(gaze.y-gaze.ty)>.0004;
    if(!gaze.moving){gaze.x=gaze.tx;gaze.y=gaze.ty;}
    const factor=1/skyScale();
    const h=clip(.915/camera.aspect,.46,.86)*factor,w=h*camera.aspect;
    const ox=-2*w*offset.skyX,oy=2*h*(midY-.5+offset.skyY);
    return {w,h,ox,oy,x:ox+2*w*hoverX(),y:oy-2*h*hoverY()};
  }
  // Choose an unoccupied quadrant for each label and keep it stable in motion.
  function placeLabels(ms,force){
    // Move the marks every frame with subpixel precision. Reflow the callouts
    // only when their dimensions or suitable quadrants change.
    const layout=force||lastLayout<0||ms-lastLayout>100/(.6+rate*.4);
    if(!layout){
      for(const b of bodies)if(!b.el.hidden)b.el.style.transform='translate3d('+b.x+'px,'+b.y+'px,0)';
      return;
    }
    lastLayout=ms;
    const mobile=width<=650,tiny=height<=500;
    const normalWidth=mobile?65:81,rh=tiny?27:mobile?40:46;
    const rects=[];
    if(!sunTarget.hidden&&sun.visible)rects.push({x:sun.x-(sun.x>width*.62?78:14),y:sun.y-18,rw:92,rh:36});
    // Keep the floating object labels out of the reading area.
    if(eraBounds)rects.push({x:eraBounds.left,y:eraBounds.top,rw:eraBounds.width,rh:eraBounds.height});
    const options=[[-1,-1],[1,-1],[1,1],[-1,1]];
    // Small sources can sit close together on a phone. Try a longer
    // leader in each quadrant before dropping an overlapping label.
    if(trueScale)options.push(...options);
    const compact=mobile&&!tiny;
    const top=tiny?54:mobile?77:Math.min(136,height*.105+18);
    const bottom=height-(compact?147:tiny?54:Math.min(142,height*.114+18));
    const paths=[];
    if(showLabels && showTrails && overviewVisible()){
      const v=new Vector3();
      for(const b of bodies){
        const n=b.history.length;
        for(let j=1;j<n*.85;j+=6){
          v.fromArray(b.history[j]).project(camera);
          paths.push((v.x+1)*width/2,(1-v.y)*height/2,1-j/n);
        }
      }
    }
    (trueScale?[3,2,1,0]:[3,0,1,2]).forEach(i=>{
      const b=bodies[i];
      const rw=i===3?(mobile?79:90):normalWidth;
      let choice=null;
      if(showLabels && overviewVisible() && b.light>.32 && b.depth>camera.near && b.depth<camera.far && b.r>(trueScale||i===3?0:2) && b.x>0 && b.y>0 && b.x<width && b.y<height){
        let best=-1e5;
        for(let k=0;k<options.length;k++){
          let [sx,sy]=options[k];
          const slope=mobile?.696:.685;
          const start=b.r+(trueScale&&b.r<5?4:i===3?13:clip(b.r*.19,7,14));
          const dx=start*sx*.73,dy=start*sy*slope;
          const length=clip(b.r*.43, mobile?13:23,mobile?24:38)+(k>=4?(mobile?41:50):0), end=mobile?12:24;
          const ex=dx+sx*(length+end),ey=dy+sy*length;
          const px=b.x+ex-(sx<0?rw:0),py=b.y+ey-rh/2;
          const pad=mobile?5:17;
          if(px<pad||px+rw>width-pad||py<top||py+rh>bottom)continue;
          let score=(k===b.dir?8:0)-(k>=4?8:0)+(i===0?(sx<0?2:0):(sx>0?2:0))+(i>=2?(sy>0?2:0):(sy<0?2:0));
          let cross=0;
          for(let j=0;j<paths.length;j+=3){
            const tx=paths[j],ty=paths[j+1];
            if(tx<px-8||tx>px+rw+8||ty<py-8||ty>py+rh+8)continue;
            const inset=Math.min(tx-px,ty-py,px+rw-tx,py+rh-ty);
            cross=Math.max(cross,smooth(-7,10,inset)*paths[j+2]);
          }
          score-=14*cross;
          for(const o of bodies)if(o!==b){
            const dist=Math.hypot(o.x-clip(o.x,px,px+rw),o.y-clip(o.y,py,py+rh))-o.r;
            score+=Math.min(1,dist/70);
            if(dist<14)score-=30;
          }
          for(const r of rects)if(r.x<px+rw+8&&px<r.x+rw+8&&r.y<py+rh+6&&py<r.y+rh+6)score-=50;
          if(score>best&&score>(trueScale?-25:i===3?-15:-10)){
            best=score;
            choice={x:px,y:py,dx,dy,ex,ey,sx,sy,length,k};
          }
        }
      }
      if(b.el.hidden===!!choice)b.el.hidden=!choice;
      if(!choice)return;
      rects.push(choice);
      const {dx,dy,ex,ey,sx,sy,length,k}=choice;
      b.dir=k;
      const align=v=>Math.round(v*devicePixelRatio)/devicePixelRatio;
      b.el.style.transform='translate3d('+b.x+'px,'+b.y+'px,0)';
      b.el.classList.toggle('left',sx<0);
      b.btn.style.left=align(ex-(sx<0?rw:0))+'px';
      b.btn.style.top=align(ey-rh/2)+'px';
      b.btn.style.width=rw+'px';
      b.btn.style.height=rh+'px';
      b.path.setAttribute('d','M'+align(dx)+' '+align(dy)+'l'+align(sx*length)+' '+align(sy*length)+'H'+align(ex));
      if(i!==3){
        b.dot.style.display=trueScale&&b.r<5?'none':'';
        b.dot.setAttribute('cx',align(dx));b.dot.setAttribute('cy',align(dy));
      }
    });
  }
  function performanceBudget(dt){
    if(dt<=0||dt>.125)return;
    perfTime+=dt;perfFrames++;
    if(perfTime<1.35)return;
    const frameTime=perfTime/perfFrames;
    let next=renderScale;
    if(frameTime>1/46){
      next=Math.max(.64,renderScale*(frameTime>.032?.78:.88));
      lightBudget=0;
    }else if(frameTime<1/57 && renderScale<1){
      if(++lightBudget>=9){next=Math.min(1,renderScale+.08);lightBudget=0}
    }else lightBudget=0;
    if(Math.abs(next-renderScale)>.005){
      renderScale=next;density=baseDpr*renderScale;
      backend.resize(width,height,density);
    }
    perfTime=perfFrames=0;
  }
  function frame(ms){
    const dt=lastStamp?clip((ms-lastStamp)*.001,0,.115):0;
    const snap=!lastStamp;
    lastStamp=ms;
    if(document.hidden)return;
    if(playing!==clock.state.playing)updatePlay();
    const live=playing&&!dialog.open;
    if(live&&dt>0)performanceBudget(dt);
    if(live||camMoving||gaze.moving||dirty||snap){
      dirty=false;
      advance();
      updateCamera(dt,snap);
      backend.render(camera,bodies,showTrails,elapsed,skyPosition(dt),overviewVisible()?-1:follow,approach,trueScale,passage,homePath?.t??0);
      updateTime();
      positionSun();
      placeLabels(ms,snap||!live||lastLayout<0);
      if(snap||!live||lastInfo<0||ms-lastInfo>=115)drawEra();
      if(snap||lastInfo<0||ms-lastInfo>=115){
        lastInfo=ms;
        const planet=bodies[3];
        const range=i=>planet.world.distanceTo(bodies[i].world).toFixed(2)+' AU';
        if(!planet.el.hidden){
          let closest=0;
          for(let i=1;i<3;i++)if(planet.world.distanceToSquared(bodies[i].world)<planet.world.distanceToSquared(bodies[closest].world))closest=i;
          const text=spec[closest].name+' · '+range(closest);
          if(planet.text.textContent!==text)planet.text.textContent=text;
        }
        if(follow>=0){
          speedText.textContent=(norm(sample.v[follow])*4.74047).toFixed(1)+' km/s';
          if(follow===3){
            for(let i=0;i<3;i++)$('#range'+i).textContent=range(i);
            // The origin is the stellar barycentre. This measures the
            // instantaneous radial motion, not an escape prediction.
            const distance=norm(sample.p[3]);
            const radial=dot(sample.p[3],sample.v[3])/Math.max(distance,1e-12);
            $('#rangeCenter').textContent=distance.toFixed(2)+' AU';
            $('#direction').textContent=Math.abs(radial)<.0001?'距离暂稳':radial>0?'正在远离':'正在靠近';
          }
        }
      }
    }
    if(live||camMoving||gaze.moving)needsFrame();
  }
  let noteTimer;
  function notify(text,time=1300){
    clearTimeout(noteTimer);
    $('#message').textContent=text;
    $('#message').classList.add('visible');
    noteTimer=setTimeout(()=>$('#message').classList.remove('visible'),time);
  }
  const speedButton=$('#speed'),speedMenu=$('#speeds');
  const speedName=value=>value===realTime?'实时 1×':rateName(value);
  function updateTime(){
    const {days,zone,live}=clock.state;
    const stamp=calendarParts(days,zone);
    changeText($('#status span'),(live?'此刻':playing?'推演':'暂停')+' · '+(zone===0?'UTC':'北京')+' '+stamp.clock);
    changeText($('#status time'),stamp.date.replaceAll('-','.'));
  }
  function updatePlay(){
    playing=clock.state.playing;
    const index=rates.indexOf(clock.state.rate);
    rate=clip(clock.state.rate/5,1,5); // camera tracking gain only
    changeText(speedButton.querySelector('span'),speedName(clock.state.rate));
    $('#slower').disabled=index<=0;
    $('#faster').disabled=index===rates.length-1;
    [...speedMenu.children].forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
    updateTime();
    const name=playing?'暂停':'继续';
    container.classList.toggle('paused',!playing);
    $('#play use').setAttribute('href',playing?'#ico-pause':'#ico-play');
    $('#play').title=name+' (空格)';
    $('#play').setAttribute('aria-label',name);
  }
  function togglePlay(){
    clock.play(!clock.state.playing);
    lastStamp=performance.now();
    updatePlay();needsFrame();
  }
  function showSpeeds(open){
    speedMenu.hidden=!open;
    speedButton.setAttribute('aria-expanded',String(open));
    if(open)speedMenu.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  function setSpeed(index){
    clock.setRate(index);
    updatePlay();showSpeeds(false);needsFrame();
  }
  function toggleScale(){
    const previous=follow>=0?bodies[follow].radius:1;
    trueScale=!trueScale;
    for(let i=0;i<bodies.length;i++)bodies[i].radius=(trueScale?radiiAU:radii)[i];
    // Preserve off-centre zoom. The terrain camera already uses radii.
    if(follow>=0&&!approach){
      const factor=bodies[follow].radius/previous;
      if(flight||followMix<.97){
        flight={start:cameraRange,t:0,duration:.82,depart:-1};
      }else{
        cameraRange*=factor;
        if(zoomAnchor)zoomAnchor.scale/=factor;
      }
    }
    $('#trueScale').setAttribute('aria-pressed',String(trueScale));
    updateScaleHint();
    lastLayout=-1;
    const label=boostStars.checked?'等比模式 · 全景恒星 '+$('#boostValue').textContent:'等比模式 · 直径与距离同尺度';
    notify(trueScale?label:'观赏模式 · 天体已放大',1500);
    needsFrame();
  }
  function focusOn(i){
    if(follow===i)i=-1;
    const previous=follow;
    const leavingSurface=!!approach;
    approach=null;
    if((trueScale||leavingSurface)&&(i>=0||previous>=0)){
      const depart=previous===3&&cameraRange<.06?previous:-1;
      // For a direct planet-to-star jump, back out to a wider view before panning.
      flight={start:cameraRange,t:0,duration:i===3?1.06:depart>=0?.86:.72,depart};
    }else flight=null;
    follow=i;zoom=1;zoomAnchor=null;lastInfo=lastLayout=-1;
    showFollow(i);
  }
  function showFollow(i){
    $('#world').setAttribute('aria-pressed',String(i===3));
    $('#world span').textContent=i===3?'行星视角':'聚焦行星';
    const panel=$('#detail');
    panel.hidden=i<0;fitEra();
    if(i>=0){
      const info=spec[i];
      $('#diameter').textContent=Math.round(2*radiiKm[i]).toLocaleString('en-US')+' km';
      panel.style.setProperty('--tint',info.tint);
      panel.classList.toggle('planet',i===3);
      $('#detail h2').textContent=i===3?'三体行星 · 岩质行星':'恒星 '+info.name+'  ·  '+info.type;
      const [mass,temp]=$$('#detail b');
      if(i!==3)mass.textContent=sim.m[i].toFixed(2)+' M☉';
      temp.textContent=info.temp+' K';
    }
    needsFrame();
  }
  function home(now=false){
    aimSky();
    if(now){
      gaze.x=gaze.y=0;gaze.moving=false;
      offset.x=offset.y=offset.skyX=offset.skyY=0;
    }
    focusOn(-1);goalPose.setFromAxisAngle(axisZ,-portrait*1.03);
    if(now){
      flight=null;
      pose.copy(goalPose);origin.set(0,0,0);currentZoom=1;followMix=0;cameraRange=camDist;
    }
    needsFrame();
  }
  function setZoom(v,clientX=width/2,clientY=height*midY){
    if(context.inFlight()){
      context.zoom(Math.log(v/zoom));
      return;
    }
    if(approach||follow===3){
      zoomPlanet(Math.log(v/zoom)/.155,clientX,clientY);
      return;
    }
    if(v<1&&v<zoom){
      if(follow<0){
        context.zoom(Math.log(v));
        if(zoom===1)return;
        v=1;
      }else if(zoom<=.55){
        focusOn(-1);
        return;
      }
    }
    const next=clip(v,follow<0?1:.52,follow<0?4.9:1.88);
    if(next===zoom)return;
    const pin=context.anchor(width,height);
    const x=clientX/width-(pin?.x??.5),y=clientY/height-(pin?.y??midY);
    // A focal-length change scales every depth equally. Past the wide limit
    // the camera retreats, so use the depth of the hit body or the orbit plane.
    const hit=follow<0?pick(clientX,clientY):-1;
    const z=hit<0?0:Math.min(camDist-camera.near,cameraRange-bodies[hit].depth);
    // Cancel any unfinished hover drift at the pixel the user actually saw.
    aimSky(gaze.x,gaze.y);
    zoomAnchor={x,y,z,sx:x+hoverX(),sy:y+hoverY(),before:{...offset},
                scale:sceneScale(z),skyScale:skyScale()};
    zoom=next;
    needsFrame();
  }
  function pick(x,y){
    let hit=-1,best=Infinity;
    bodies.forEach((b,i)=>{
      if(b.depth<=camera.near||b.depth>=camera.far)return;
      const d=Math.hypot(x-b.x,y-b.y);
      if(d>Math.max(18,b.r*1.14))return;
      // Prioritise the nearest visible point when subpixel hit regions overlap.
      const gap=Math.max(0,d-b.r);
      if(gap<best||(gap===best&&b.depth<bodies[hit].depth)){hit=i;best=gap;}
    });
    return hit;
  }
  function positionSun(){
    sunTarget.hidden=!showLabels||!!homePath||passage<.8;
    if(sunTarget.hidden)return;
    const {ray,visible}=sun;
    let x=sun.x,y=sun.y;
    if(!visible){
      const theta=Math.atan2(-ray.y,ray.x);
      const dx=Math.cos(theta),dy=Math.sin(theta);
      const scale=Math.min((width/2-52)/Math.max(.001,Math.abs(dx)),(height/2-107)/Math.max(.001,Math.abs(dy)));
      x=width/2+dx*scale;y=height/2+dy*scale;
      sunTarget.style.setProperty('--angle',theta+'rad');
    }
    sunTarget.classList.toggle('edge',!visible);
    sunTarget.classList.toggle('left',x>width*.62);
    sunTarget.style.transform='translate3d('+x+'px,'+y+'px,0)';
    sunTarget.title=visible?'对准太阳向前滚动，或点击返回太阳系':'转向太阳';
    sunTarget.setAttribute('aria-label',visible?'太阳 · 返回太阳系':'转向太阳');
  }
  function faceSun(){
    aimSky();
    const ray=solarRay(width,height,skyPosition(0));
    goalPose.copy(pose).multiply(new Quaternion().setFromUnitVectors(ray,sun.ray));
    needsFrame();
  }
  function sunAt(x,y,touch){
    if(!sun.visible)return false;
    if(Math.hypot(x-sun.x,y-sun.y)<(touch?27:15))return true;
    if(sunTarget.hidden)return false;
    const r=sunTarget.getBoundingClientRect();
    return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
  }
  function attach(){
    attachEra();
    let quiet=false;
    function wake(){
      clearTimeout(idle);
      if(quiet)return;
      container.classList.remove('quiet');
      if(document.fullscreenElement)idle=setTimeout(()=>{
        if(playing&&!dialog.open&&!$('button:hover')){
          container.classList.add('quiet');
        }
      },3200);
    }
    function toggleUi(){
      quiet=!container.classList.contains('quiet');
      if(quiet)container.classList.add('quiet');else wake();
    }
    root.addEventListener('pointermove',()=>{if(document.fullscreenElement)wake()});
    root.addEventListener('pointerdown',e=>{
      if(container.classList.contains('quiet')){
        e.stopPropagation();quiet=false;wake();
      }else if(document.fullscreenElement)wake();
    },true);
    listen(window,'resize',resize);
    listen(document,'visibilitychange',()=>{lastStamp=0;needsFrame()});
    rates.forEach((value,index)=>{
      const btn=document.createElement('button');
      btn.dataset.rate=value;btn.textContent=speedName(value);
      btn.onclick=()=>setSpeed(index);
      speedMenu.append(btn);
    });
    updatePlay();
    speedButton.onclick=()=>showSpeeds(speedMenu.hidden);
    $('#slower').onclick=()=>setSpeed(clock.state.rateIndex-1);
    $('#faster').onclick=()=>setSpeed(clock.state.rateIndex+1);
    root.addEventListener('pointerdown',e=>{
      if(!speedMenu.hidden&&!e.target.closest('.rates'))showSpeeds(false);
    },true);
    $('#play').onclick=togglePlay;
    $('#restart').onclick=e=>{restart(e.shiftKey);notify(e.shiftKey?'已回到本次起点':'已更换初始条件')};
    boostStars.onchange=()=>{
      updateScaleHint();lastLayout=-1;needsFrame();
    };
    $('#info').onclick=()=>dialog.showModal();
    dialog.addEventListener('close',()=>{lastStamp=performance.now();needsFrame()});
    dialog.onclick=e=>{if(e.target===dialog&&!e.target.closest('dialog > *')){
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
    }};
    $('#closeNote').onclick=()=>dialog.close();
    $('#world').onclick=()=>focusOn(3);
    $('#trueScale').onclick=e=>{
      toggleScale();
      if(e.detail>0)e.currentTarget.blur();
    };
    $('#home').onclick=()=>home();
    $('#unfollow').onclick=()=>focusOn(-1);
    $('#trails').onclick=()=>{$('#trails').setAttribute('aria-pressed',String(showTrails=!showTrails));needsFrame()};
    $('#labels').onclick=()=>{$('#labels').setAttribute('aria-pressed',String(showLabels=!showLabels));lastLayout=-1;needsFrame()};
    if(!document.fullscreenEnabled)$('#full').hidden=true;
    if(document.fullscreenElement){$('#full use').setAttribute('href','#ico-contract');$('#full').title='退出全屏 (F)';$('#full').setAttribute('aria-label','退出全屏');wake()}
    $('#full').onclick=async()=>{
      try{
        if(document.fullscreenElement)await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      }catch{notify('当前浏览器不支持全屏')}
    };
    listen(document,'fullscreenchange',()=>{
      quiet=false;wake();
      const full=!!document.fullscreenElement;
      $('#full use').setAttribute('href',full?'#ico-contract':'#ico-expand');
      const text=full?'退出全屏':'进入全屏';
      $('#full').title=text+' (F)';$('#full').setAttribute('aria-label',text);resize();
    });
    // A toolbar button can blur after a pointer tap. Capture also when
    // focus falls outside the shadow root, keeping the map shortcuts idle.
    listen(window,'keydown',e=>{
      if(dialog.open)return;
      e.stopPropagation();
      if(e.altKey||e.ctrlKey||e.metaKey||e.repeat)return;
      if(e.code==='Escape'&&!speedMenu.hidden){e.preventDefault();showSpeeds(false);return}
      if(e.code==='KeyH'){toggleUi();return}
      if(e.code==='KeyG'&&!context.inFlight()){e.preventDefault();faceSun();return}
      if(e.code==='Escape'&&container.classList.contains('quiet')){e.preventDefault();quiet=false;wake();return}
      if(e.code==='Tab')quiet=false;
      wake();
      if(e.code==='Escape'){
        e.preventDefault();
        if(follow!==-1)focusOn(-1);
        else exit();
        return;
      }
      if(e.code==='KeyR'&&e.shiftKey){e.preventDefault();restart(true);notify('已回到本次起点');return}
      const map={KeyP:'#world',KeyS:'#trueScale',KeyR:'#restart',KeyL:'#labels',KeyT:'#trails',KeyF:'#full',Digit0:'#home',Space:'#play'};
      if(map[e.code]){
        const target=e.composedPath()[0];
        if(e.code==='Space'&&target.matches?.('button:focus-visible')&&target!==$('#play'))return;
        e.preventDefault();$(map[e.code]).click();
      }
      if(['Digit1','Digit2','Digit3','Digit4'].includes(e.code))focusOn(Number(e.code.slice(-1))-1);
      if(['Equal','NumpadAdd'].includes(e.code))setSpeed(clock.state.rateIndex+1);
      if(['Minus','NumpadSubtract'].includes(e.code))setSpeed(clock.state.rateIndex-1);
    },{capture:true});
    const pointers=new Map();
    let originX=0,originY=0,moved=false;
    function pinch(){
      const [a,b]=pointers.values();
      return {distance:Math.hypot(a.x-b.x,a.y-b.y),x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    }
    stage.addEventListener('contextmenu',e=>e.preventDefault());
    listen(document.documentElement,'pointerleave',()=>aimSky());
    listen(window,'blur',()=>aimSky());
    function beginGesture(e,label=-1){
      if(e.button!==0&&e.button!==2&&e.button!==1)return;
      aimSky();
      stage.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,label,pan:e.shiftKey||e.button!==0});
      stage.classList.add('moving');
      originX=e.clientX;originY=e.clientY;
      moved=pointers.size>1;
    }
    stage.addEventListener('pointerdown',e=>beginGesture(e));
    sunTarget.addEventListener('pointerdown',e=>beginGesture(e,4));
    sunTarget.onclick=e=>{if(e.detail===0)skyAction()};
    function skyAction(){if(sun.visible)context.toSun();else faceSun()}
    bodies.forEach((b,i)=>b.btn.addEventListener('pointerdown',e=>beginGesture(e,i)));
    stage.addEventListener('pointermove',e=>{
      let pt=pointers.get(e.pointerId);
      if(!pt){
        if(e.pointerType==='mouse')stage.style.cursor=sunAt(e.clientX,e.clientY,false)||pick(e.clientX,e.clientY)>=0?'pointer':'grab';
        return;
      }
      const old=pointers.size>1?pinch():null;
      let dx=e.clientX-pt.x,dy=e.clientY-pt.y;
      pt.x=e.clientX;pt.y=e.clientY;
      if(pointers.size>1){
        const now=pinch();
        if(old.distance>1&&now.distance>1){
          const ratio=now.distance/old.distance;
          if(context.inFlight())context.zoom(Math.log(ratio));
          else if(ratio>1&&sunAt(old.x,old.y,true))context.toSun(Math.log(ratio));
          else if(approach||follow===3||(follow<0&&ratio>1&&pick(now.x,now.y)===3)){
            zoomPlanet(Math.log(ratio)/.155,now.x,now.y);
          }else setZoom(zoom*ratio,now.x,now.y);
        }
        return;
      }
      if(Math.hypot(pt.x-originX,pt.y-originY)>4)moved=true;
      if(!moved)return;
      stage.style.cursor='grabbing';
      if(pt.pan){
        zoomAnchor=null;
        offset.x+=dx/width;offset.y+=dy/height;
        zoomAnchor={x:0,y:0,z:0,sx:0,sy:0,before:{...offset},scale:sceneScale(0),skyScale:skyScale()};
        needsFrame();return;
      }
      const dragSpeed=3.18/Math.max(360,Math.min(width,height));
      const speed=approach?Math.min(dragSpeed,(cameraRange/bodies[3].radius-1)/(camDist*base*Math.max(.44,currentZoom))):dragSpeed;
      goalPose.multiply(new Quaternion().setFromAxisAngle(axisY,-dx*speed));
      goalPose.multiply(new Quaternion().setFromAxisAngle(axisX,-dy*speed));
      goalPose.normalize();
      needsFrame();
    });
    function release(e){
      if(!pointers.has(e.pointerId))return;
      if(!moved&&e.type==='pointerup'){
        const label=pointers.get(e.pointerId).label;
        const i=label>=0?label:pick(e.clientX,e.clientY);
        if(i===4||i<0&&sunAt(e.clientX,e.clientY,e.pointerType!=='mouse'))skyAction();
        else if(i>=0)focusOn(i);
      }
      pointers.delete(e.pointerId);
      if(!pointers.size){stage.classList.remove('moving');stage.style.cursor=''}
    }
    for(let ev of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(ev,release);
    stage.addEventListener('dblclick',e=>{if(pick(e.clientX,e.clientY)===-1)home()});
    function wheel(e){
      if(dialog.open)return;
      e.preventDefault();
      const delta=clip(e.deltaY*(e.deltaMode===1?19:e.deltaMode===2?height:1),-130,130);
      if(delta<0&&(sunTarget.contains(e.target)||sunAt(e.clientX,e.clientY,false))){
        if(!sun.visible)faceSun();
        else context.toSun(-delta*.00124);
        return;
      }
      const label=bodies[3].btn.contains(e.target);
      const planet=follow<0&&delta<0&&(label||pick(e.clientX,e.clientY)===3);
      if(planet||approach||follow===3){
        zoomPlanet(-delta/100,e.clientX,e.clientY,label);
      }else{
        setZoom(zoom*Math.exp(-delta*(follow<0&&zoom===1&&delta>0?.00124:.00155)),e.clientX,e.clientY);
      }
    }
    for(const layer of [stage,$('#marks')])layer.addEventListener('wheel',wheel,{passive:false});
  }

  $('#returnMap').onclick=exit;
  const dispose=()=>{
    clearTimeout(noteTimer);
    clearTimeout(idle);
    events.abort();
    observer?.disconnect();
    if(dialog.open)dialog.close();
    backend?.dispose();
  };
  try{
    backend=makeRenderer(context,maps,spec,TRACK);
    resize();restart();attach();
    stage.focus({preventScroll:true});
    return {
      frame(now,refresh,progress,range,home){
        homePath=home;
        passage=home?1:progress;
        travelRange=home?localRange:range;
        if(refresh)dirty=true;
        frame(now);
      },
      overview(){if(follow>=0||approach||zoom!==1)home()},
      dispose
    };
  }catch(error){dispose();throw error}
}
