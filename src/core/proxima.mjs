import {MathUtils,Vector3} from 'three';
import {stellarFlight} from './stellar-flight.mjs';

const {smoothstep,clamp}=MathUtils;

export function proximaVisit({renderer,resources,galaxy,size,dpr,clock,drawMap,returnToMap,beginSolar,adopt}){
  const dialog=document.getElementById('proximaView'),flight=document.getElementById('proximaFlight');
  const note=flight.querySelector('span');
  const fingers=new Map();
  let job=null,session=null,ready=null,failed=false,container=null;
  let progress=0,goal=0,automatic=false,overflow=0,dt=0,localSky=null;
  let track,home=null;
  const inFlight=()=>progress<1||goal<1;
  function finish(){
    if(!job)return;
    if(home)home.seek(1);
    if(!failed&&(home?home.manual:track.manual)){
      progress=0;
      drawMap(0);
      adopt(home?new Vector3():track.destination);
    }
    session?.dispose();session=ready=null;
    job.abort();job=null;
    container?.remove();container=null;
    localSky=null;fingers.clear();
    home=null;
    dialog.close();
    document.body.classList.remove('inProxima');
    document.body.style.removeProperty('--map-ui');
    returnToMap(overflow);
  }
  function leave(){
    if(!job)return;
    if(failed){home?.cancel();home=null;finish();return}
    if(!progress&&!home){finish();return}
    if(!home)session?.overview();
    goal=home?1:0;automatic=true;overflow=0;
  }
  function fail(error){
    console.error('三体模拟加载失败',error);
    failed=true;
    flight.hidden=false;
    note.textContent='三体模拟暂时无法载入';
    note.hidden=false;
  }
  function zoom(amount){
    if(!job||failed||!amount)return;
    if(home)home.takeOver();else track.lock(localSky);
    // Map each gesture to a fixed change in log distance. A longer route
    // from an outer vantage point takes more scrolling than a nearby one.
    const gain=home?.28:2.65/track.logSpan;
    if(home)amount=-amount;
    if((automatic||Math.abs(goal-progress)>.035)&&(goal-progress)*amount<0)goal=progress;
    automatic=false;
    const next=goal+(amount-overflow)*gain;
    overflow=home?0:Math.max(0,-next/gain);
    goal=clamp(next,0,1);
    if(goal<1e-5)goal=0;
    if(goal>1-1e-5)goal=1;
  }
  function toSun(amount=0){
    if(!session||inFlight()||!localSky)return;
    const route=beginSolar();
    home=Object.assign(track.homeward(size,route.arrival),route);
    overflow=0;
    if(amount)zoom(amount);
    else{automatic=true;goal=0}
  }
  function composite(eye,bg){
    localSky={eye,bg};
    drawMap(dt);
  }
  function enter(profile,amount=0,contacts){
    if(job)return;
    const controller=job=new AbortController();
    track=stellarFlight();home=null;failed=false;note.hidden=true;
    progress=overflow=0;goal=amount?0:1;automatic=!amount;
    if(amount)zoom(amount);
    flight.hidden=false;
    document.body.style.setProperty('--map-ui','1');
    document.body.classList.add('inProxima');
    dialog.showModal();
    // Keep both fingers when a gesture started on the galaxy canvas.
    if(contacts)for(const [id,p] of [...contacts]){
      if(!renderer.domElement.hasPointerCapture(id))continue;
      fingers.set(id,{...p});
      flight.setPointerCapture(id);
    }
    import('../three-body/index.mjs').then(async module=>{
      if(controller.signal.aborted)return;
      const mount=await module.prepare({resources,profile,signal:controller.signal});
      if(!controller.signal.aborted)ready=()=>{
        container=document.createElement('div');
        container.className='proximaMount';
        dialog.append(container);
        return mount({renderer,sky:composite,skyDirection:track.skyDirection,dpr,profile,container,exit:leave,zoom,inFlight,sun:track.sun,toSun,clock,anchor:track.anchor});
      };
    }).catch(error=>{if(!controller.signal.aborted)fail(error)});
  }
  function aim(pose){
    if(!job)return;
    if(home){home.aim(pose,1-progress);return}
    const star=galaxy.names.get(0);
    if(star)track.aim(pose,star.pos,progress,localSky,size);
  }
  function frame(now,delta,refresh){
    if(failed)return;
    try{
      dt=delta;
      const last=progress;
      const target=ready||session?goal:Math.min(.23,goal);
      const limit=(automatic?(home?.158:.135):.38)*Math.min(delta,.068);
      progress+=clamp((target-progress)*(1-Math.exp(-delta*12)),-limit,limit);
      if(Math.abs(target-progress)<.0005)progress=target;
      if(!progress&&!goal){finish();return}
      if(progress===goal)automatic=false;
      if(home&&progress===1&&goal===1){
        home.cancel();home=null;
      }
      if(progress!==last||refresh)
        document.body.style.setProperty('--map-ui',1-smoothstep(progress,0,.115));
      if(!session&&ready&&progress>.23&&galaxy.names.has(0)){
        session=ready();ready=null;
      }
      if(!session&&progress>.23&&!galaxy.names.has(0))progress=.23;
      flight.hidden=!inFlight()&&!fingers.size;
      if(home){
        const t=1-progress;
        home.t=t;
        // Follow the same solar stops in reverse. Reserve the start for
        // passing the three local stars and the end for the outer planets.
        const u=clamp((t-.17)/.83,0,1);
        home.seek(3-u*(1.18+.82*u));
      }
      if(session){
        const visible=smoothstep(progress,home?.86:.83,.99);
        container.style.opacity=visible;
        container.style.visibility=visible?'visible':'hidden';
        if(home&&progress<.76)drawMap(dt);
        else session.frame(now,refresh||last!==progress,progress,track.distance(progress),home);
      }else if(last!==progress||refresh)drawMap(dt);
    }catch(error){fail(error)}
  }
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('cancel',event=>{event.preventDefault();leave()});
  flight.querySelector('button').onclick=leave;
  flight.addEventListener('contextmenu',e=>e.preventDefault());
  dialog.addEventListener('wheel',e=>{
    if(!inFlight()||failed)return;
    e.stopPropagation();e.preventDefault();
    const unit=e.deltaMode===1?16:e.deltaMode===2?innerHeight:1;
    zoom(clamp(-e.deltaY*unit*.00124,-.42,.42));
  },{passive:false,capture:true});
  flight.addEventListener('pointerdown',e=>{
    if(e.target!==flight)return;
    flight.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,{x:e.clientX,y:e.clientY,pan:e.button===2||e.shiftKey});
  });
  flight.addEventListener('pointermove',e=>{
    const point=fingers.get(e.pointerId);
    if(!point)return;
    if(fingers.size===1&&!home){
      track.steer(e.clientX-point.x,e.clientY-point.y,size,point.pan,localSky);
      automatic=false;goal=progress;
      if(session)session.frame(performance.now(),true,progress,track.distance(progress),home);
      else drawMap(0);
    }else if(fingers.size===2){
      const [a,b]=fingers.values(),other=a===point?b:a;
      const old=Math.hypot(point.x-other.x,point.y-other.y);
      const distance=Math.hypot(e.clientX-other.x,e.clientY-other.y);
      if(old>1&&distance>1)zoom(Math.log(distance/old));
    }
    point.x=e.clientX;point.y=e.clientY;
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])
    flight.addEventListener(type,e=>fingers.delete(e.pointerId));
  return {enter,zoom,frame,aim,get active(){return !!job}};
}
