import * as T from 'three';
import {solarBodies as bodies,diameterScale,flightAU,mapKm,spinPhase,MOON,PLUTO,BELT} from './astronomy/bodies.mjs';
import {regions as solarRegions} from './astronomy/solar-regions.mjs';
import {AU,elementsAt,pointAt,displayAxes,RAD,TAU,DAY,J2000} from './astronomy/orbits.mjs';
import {makeMoons} from './planets/moons.mjs';
import {satelliteCamera,moonAngles,moonFrame,captureApproach,parentApproach,approachBlend} from './core/satellite-view.mjs';
import {openKernel} from './astronomy/ephemeris.mjs';
import {previewDays} from './astronomy/calendar.mjs';
import {createTimeline} from './core/timeline.mjs';
import {earthTurns,earthFrame,plutoTurns} from './astronomy/frames.mjs';
import {buildBody} from './planets/surface.mjs';
import {makePath} from './planets/space.mjs';
import {makeBelt} from './planets/belt.mjs';
import {makeKuiper} from './planets/kuiper.mjs';
import {backdrop,skyFocal,limbView} from './core/sky.mjs';
import {createResources} from './core/resources.mjs';
import {preferredQuality,rememberQuality,earthZoomLimit} from './core/quality.mjs';
import {createLabels} from './ui/labels.mjs';
import {setupUI} from './ui/ui.mjs';
import {buildJourney} from './astronomy/journey.mjs';
import {motionResolution} from './core/motion.mjs';
import {navigation,zoomStep} from './core/navigation.mjs';
import {ringZoom} from './core/ring-zoom.mjs';
import {cosmicZoom,stages,lastStop,LY,R0,sunDeparture} from './core/cosmic-zoom.mjs';
import {shanghai,shanghaiStart,cityDirection} from './core/solar-departure.mjs';
import {localGroup} from './astronomy/local-group.mjs';
import {milkyWay} from './core/milky-way.mjs';
import {nucleus,coreSpan,coreView} from './core/galactic-core.mjs';
import {tripInterface} from './ui/galaxy.mjs';
import {proximaVisit} from './core/proxima.mjs';
import {exploration} from './core/exploration.mjs';
import {viewHistory,sceneSettings} from './core/view-memory.mjs';
import {flightOrigin,projectionFade} from './core/flight.mjs';
import {earthWeather} from './weather/weather.mjs';
import {planetLight} from './planets/planet-light.mjs';
import {tourVisibility} from './ui/tour-visibility.mjs';

const canvas=document.querySelector('#sky');
// The original texture and debris phases have a fixed reference epoch.
// It never determines which date the clock displays.
const modelEpoch=(Date.UTC(2071,0,1)-J2000)/DAY;
const state={zone:8,seconds:0,focus:-1,scale:1,profile:preferredQuality(),names:true,orbits:true,hover:-1,
  compression:10,inner:false,outer:false,storm:false,flightView:null,cosmic:false,uniformTrip:false,
  get accurate(){return this.scale===2},
  // A flight camera can orbit in place without going back to the map.
  get roaming(){return !!this.flightView?.free},
  get physical(){return (this.scale!==0||this.moonFlight)&&!!this.flightView},
  get kmScale(){return this.accurate&&!this.physical?mapKm*this.compression:diameterScale},
  satelliteView:false,moonBlend:1,moonFlight:false,titanSurface:false,localOrbits:false,rockDetail:false,rockKm:0,
  galactic:false,night:false,daySide:false,photosphere:false,backlight:false,manualAim:false};
const clamp=T.MathUtils.clamp,lerp=T.MathUtils.lerp;
const ZERO=new T.Vector3(), homeYaw=45*RAD;
const origin=new T.Vector3(), offset=new T.Vector3(), viewPos=new T.Vector3();

// compileAsync links shaders, but the driver can defer pipeline creation to
// the first real draw. Poll once per refresh without blocking the UI thread.
function afterFirstDraw(gl,ready){
  const sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if(!sync){ready();return}
  gl.flush();
  const deadline=performance.now()+2000;
  function check(){
    if(!gl.isContextLost()&&performance.now()<deadline&&gl.clientWaitSync(sync,0,0)===gl.TIMEOUT_EXPIRED){
      requestAnimationFrame(check);return;
    }
    gl.deleteSync(sync);
    ready();
  }
  requestAnimationFrame(check);
}

async function run(){
  const timeline=createTimeline(state);
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  const scene=new T.Scene(),perspective=new T.PerspectiveCamera(30,1,.01,1000);
  const fade=projectionFade(renderer,scene);
  const comparison=new T.OrthographicCamera();
  let camera=perspective;
  const dpr={value:1},resolution={value:new T.Vector2()};
  const quality=motionResolution(renderer,dpr);
  let firstFrame=true,dirty=true,travelled=0,portrait=false;
  let primingOrion=false,orionReady=false;
  const [resources]=await Promise.all([createResources(renderer,state.profile,()=>{dirty=true}),
    openKernel().catch(e=>console.warn('星历不可用，改用近似轨道',e))]);
  const {textures}=resources;
  const updateSky=backdrop(scene,textures,dpr);
  const system=new T.Group();
  scene.add(system);
  const journey=buildJourney(system,resolution,dpr,modelEpoch);
  const belt=makeBelt(system,dpr,textures);
  const kuiper=makeKuiper(system,dpr);
  let rock=belt.guide;
  const objects=bodies.map(b=>buildBody(b,textures,system));
  const nav=navigation(objects);
  const rings=ringZoom(objects[6]),ringCamera=new T.PerspectiveCamera();
  const trip=cosmicZoom(),galaxy=milkyWay(scene,resolution,dpr,()=>{dirty=true},resources,
    layer=>renderer.compileAsync(layer,perspective,scene),belt.rockGeometry);
  const tourVisibilityAt=tourVisibility();
  const tripUI=tripInterface(trip,galaxy,state,tripStop,playFromHere,()=>visit(-1),factor=>{
    if(!trip.current)return;
    views.record('scale');trip.wheel(factor,true);dirty=true;
  },()=>{dirty=true},()=>openProxima(true),approachCore);
  const proxima=proximaVisit({renderer,resources,galaxy,dpr,size:resolution.value,
    adopt:point=>trip.adopt(point),
    clock:{state,play:go=>ui.play(go),setRate:i=>ui.setRate(i)},
    beginSolar(){
      // Build a normal journey starting at the Sun. Restore the exact
      // incoming trip if the user reverses course before arrival.
      const previous=trip.snapshot(),playing=trip.playing;
      stopTrip();pose=flight=null;
      goTo(0);updateLocations();cameraPose(0);
      beginTrip();trip.seek(1,true);
      const arrival=trip.frame(width,height,objects[3].pos,system.position).camera.quaternion.clone();
      return {arrival,seek:n=>trip.seek(n,true),cancel(){
        trip.restore(previous);
        state.uniformTrip=previous.uniform;
        if(playing)trip.toggle();
        tripUI.show(false);tripUI.show(true);
        updateLocations();
      }};
    },
    drawMap:dt=>draw(dt,true),
    returnToMap(overflow){
      last=0;resize();
      if(overflow>0)trip.wheel(Math.exp(Math.min(overflow,30)));
      // Resizing clears the drawing buffer. Repaint before the browser
      // presents this frame, including when the trip is paused.
      draw(0,false);
    }
  });
  let launch=false,outbound=false;
  for(const b of objects.slice(1))b.path=makePath(system,b.tint,resolution);

  let width,height,focal,mapFocal,homePitch,homeY,compact,flightRock=null;
  const HOME_DISTANCE=380;
  let yaw=homeYaw,pitch=0,manualRoll=0,zoom=1,goalZoom=1,flight=null,pose=null;
  let pendingYaw=0,pendingPitch=0,motionUntil=0;
  let shiftX=0,shiftY=0,zoomX=.5,zoomY=.5;
  let ground=null,freeLens=1,desiredLens=1,lensLimit=1,standOff=0;
  let freeEarthFrame=1;
  const axis=new T.Vector3(0,1,0).applyQuaternion(objects[3].group.quaternion);
  const polarSpin=new T.Quaternion(),followView=new T.Quaternion(),lookAngles=new T.Euler(0,0,0,'YXZ');
  const cameraPole=new T.Vector3();
  let approach=null,moonLock=null;
  // Outward logarithmic wheel travel waiting at a scale boundary.
  let pendingOut=0;
  const moons=makeMoons(system,objects,textures,resolution,visit);
  const worlds=objects.concat(moons.list);
  const updatePlanetLight=planetLight(system,objects,moons.moon,dpr);
  const worldId=b=>!b?null:b.orbitRadius?-1-b.index:worlds.indexOf(b);
  const resolveBody=id=>id===null?null:id<0?belt.at(-id-1):worlds[id];
  const bodyAt=i=>i>=MOON?moons.list[i-MOON]:objects[i];
  const weather=earthWeather(objects[3],moons.moon,()=>{dirty=true},resources.cloudMaps);
  const defaultPitch=()=>state.galactic?(portrait?.69:.515):homePitch;
  const defaultYaw=()=>state.galactic?(portrait?.55:.075):homeYaw;
  const views=viewHistory(captureView,restoreView);
  const labels=createLabels(objects,state,visit);
  function outerView(){
    views.record();
    state.galactic=false;
    goTo(-1);state.outer=true;
    yaw=.63;pitch=compact?.86:.49;
    ui.updateFocus();
  }
  const ui=setupUI(state,{views,timeline,focus:visit,roam:toggleFlight,stop:nav.stop,earth:weather.show,
    isCosmos:()=>trip.current?.departure?.city==='shanghai',
    explore:name=>name==='cosmos'?openCosmos():name==='galaxy'?playTrip():name==='proxima'?openProxima():name==='blackhole'?openCore():director.start(name),outer:outerView,
    galaxy(){
      if(state.cosmic){tripStop(6);return}
      views.record();galaxy.prepare();
      if(state.focus===-1&&!state.flightView&&!rings.active&&!flight&&pose?.dist>220){
        beginTrip();trip.seek(6);
      }else{
        goTo(-1);launch='wide';
      }
    },
    tripKey(code){
      if(code==='Space')playTrip();
      else tripStop(clamp(Math.round(trip.current.level)+(code==='ArrowLeft'?-1:1),0,lastStop));
    },
    async quality(next){
      if(!await resources.change(next))return;
      state.profile=next;
      rememberQuality(next);
      quality.resize(width,height,next);
      dirty=true;
    },
    escape(){
      if(state.focus>MOON)visit(bodyAt(state.focus).parent);
      else if(state.cosmic||state.focus>=0||state.inner||state.outer||nav.view.active||rings.active)visit(-1);
    },
    redraw(){dirty=true},
    earthZoom(factor){
      if(!pose||flight||(state.focus!==3&&state.focus!==MOON)||state.satelliteView)return;
      if(!factor||factor>1&&goalZoom*factor>=1){visit(state.focus,true);return}
      const pin=document.querySelector('#weatherPin');
      const b=bodyAt(state.focus);
      const point=pin.hidden||state.focus===MOON?null:pin.getBoundingClientRect();
      const x=point?point.x+point.width/2:clamp(b.screen.x,width*.3,width*.7);
      const y=point?point.y+point.height/2:clamp(b.screen.y,height*.3,height*.65);
      changeZoom(factor,x,y);
    },
    key(code,down){
      if(state.cosmic){
        if(down&&code!=='Shift'&&!trip.moving)views.record('keys');
        trip.key(code,down);dirty=true;return;
      }
      if(down&&!code.startsWith('Shift')){
        if(!state.roaming)toggleFlight();
        else if(!nav.moving())views.record('keys');
      }
      if(state.roaming)nav.key(code,down);
    },
    inner(){
      views.record();
      const next=!state.inner;
      goTo(-1);state.inner=next;
    },scale(previous){
      if((state.accurate||previous===2)&&pose&&!nav.physical){
        fade.begin(camera);
        pose=flight=null;
      }
      goTo(-1);
    },compression(){
      motionUntil=performance.now()+140;
      dirty=true;
    },frame(){
      travelled=0;goTo(-1);
    },observing(target=state.focus){
      if(target>0)goTo(target,true);
      dirty=true;
    },dateChanged(){
      travelled=0;updateLocations();
      if(state.focus>=0)goTo(state.focus,true);
      dirty=true;
    }
  });
  ui.syncScale();
  const director=exploration(state,ui,{timeline,
    capture:captureView,storm:followStorm,refresh(){dirty=true},
    prepare(){
      stopTrip();
      rings.reset();
      nav.reset();flight=flightRock=ground=pose=null;
      pendingPitch=pendingYaw=shiftX=shiftY=0;
      freeLens=desiredLens=goalZoom=zoom=1;
      pointers.clear();press=null;
      canvas.classList.remove('hover','dragging','panning');
      Object.assign(state,{flightView:null,hover:-1,scale:0,inner:false,outer:false,
        storm:false,night:false,daySide:false,backlight:false,galactic:false,
        satelliteView:false,localOrbits:false,manualAim:false});
    },
    restore(view){pose=null;restoreView(view)}
  });
  function resize(){
    const followDefault=!pose||(Math.abs(pose.pitch-pose.initial)<.001&&Math.abs(yaw-defaultYaw())<.01);
    width=innerWidth;height=innerHeight;
    compact=width<=700&&height>500;
    portrait=width<height*1.07;
    quality.resize(width,height,state.profile);
    const k=Math.min(width/226,height*1.16);
    mapFocal=k*HOME_DISTANCE;
    focal=state.physical?skyFocal(width,height,zoom):mapFocal;
    resolution.value.set(width,height);
    perspective.aspect=width/height;
    const span=compact?.64:height<=500?.68:.735;
    const radius=100*k;
    homePitch=Math.asin(clamp(span*height*.474/radius,.22,compact?.94:.84));
    const z=100*Math.cos(homePitch)/HOME_DISTANCE;
    homeY=(compact?.453:.49)-radius/height*Math.sin(homePitch)*z/(1-z*z);
    if(!state.cosmic&&state.focus===-1&&!nav.view.active&&followDefault){pitch=defaultPitch();yaw=defaultYaw()}
    dirty=true;
  }
  resize();
  window.addEventListener('resize',resize);
  function updateLocations(){
    earthFrame(state.days,objects[3].group.quaternion,axis);
    const sizeScale=state.uniformTrip?mapKm:state.physical?diameterScale:state.scale===0?null:state.kmScale;
    belt.setScale(state.uniformTrip?2:state.scale,state.names,state.physical,sizeScale);
    const leg=trip.current;
    // Reveal the magnified map only after leaving Earth. Remove the
    // magnification as a group before the inner orbits contract around it.
    const reveal=leg?.source===3&&!state.accurate&&!state.uniformTrip?T.MathUtils.smoothstep(leg.level,.29,.645):1;
    const physical=state.uniformTrip?1:leg?T.MathUtils.smoothstep(leg.level,Math.max(1.14,leg.start),Math.max(2.02,leg.start+.31)):0;
    for(const [i,b] of objects.entries()){
      // The spheroid has axes (r, r*flat, r). Keep the volume-equivalent
      // diameter correct even on the markedly oblate gas giants.
      b.rad=sizeScale===null?b.r:b.equator*sizeScale;
      if(leg)b.rad=lerp(b.rad*(i===3?1:Math.max(.0001,reveal)),b.equator*mapKm,physical);
      if(i===0)continue;
      b.orbit=elementsAt(i-1,state.days);
      b.axis=state.physical?b.orbit.a*flightAU:state.accurate?b.orbit.a*AU:displayAxes[i-1];
      if(leg)b.axis=lerp(b.axis,b.orbit.a*AU,physical*physical);
      b.pos.fromArray(pointAt(b.orbit,b.axis));
    }
    if(state.physical)moons.locateAll(state);
    else if(state.focus===MOON)moons.prepareMoon(state);
    else if(nav.tracked?.parent)moons.prepareMoon(state,nav.tracked);
  }
  updateLocations();
  // Arrange visible longitudes of the texture maps without changing the orbits.
  for(const b of objects){
    if(b.en==='Earth'){b.angle=earthTurns(modelEpoch);continue}
    if(b.en==='Pluto'){b.angle=plutoTurns(modelEpoch);continue}
    const i=objects.indexOf(b);
    const reference=i?new T.Vector3(...pointAt(elementsAt(i-1,modelEpoch),displayAxes[i-1])):ZERO;
    const local=new T.Vector3(1,.7,1).normalize().multiplyScalar(HOME_DISTANCE).sub(reference).applyQuaternion(b.group.quaternion.clone().invert());
    const u=(Math.atan2(local.z,-local.x)/TAU+1)%1;
    b.angle=u-({Jupiter:.42,Neptune:.54,Mars:.36,Sun:.511}[b.en]??.5);
  }

  function studyFrame(earth){
    const nx=compact||globalThis.__RECORD_FULL_RES__?.5:.613;
    let ny=compact?.351:.489;
    let radius=compact?Math.min(width*.295,height*.185):Math.min(height*.29,width*.227);
    if(compact&&height<(earth?825:720)){
      const top=earth||state.focus===MOON?119:78;
      const room=Math.max(56,height-top-(earth?327:290));
      ny=Math.min(ny,(top+room*.5)/height);
      radius=Math.min(radius,room*.435);
    }
    return {nx,ny,radius};
  }
  function captureView(){
    if(firstFrame)return null;
    return {scene:sceneSettings(state),daysPerSecond:state.rate,approach:state.focus>=MOON?approach:null,
      rock:rock.index,flightRock:worldId(flightRock),nav:nav.snapshot(worldId),
      yaw,pitch,manualRoll,zoom,shiftX,shiftY,standOff,ground:ground&&{...ground},travelled,
      freeLens,lensLimit,freeEarthFrame,ringZoom:rings.snapshot(),cosmic:trip.snapshot()};
  }
  function restoreView(saved,bookmark){
    outbound=false;
    if(pose)fade.begin(camera);
    stopTrip();
    trip.restore(saved.cosmic);state.cosmic=!!trip.current;
    state.uniformTrip=!!trip.current?.uniform;
    tripUI.show(state.cosmic);
    rings.restore(saved.ringZoom);
    nav.reset();
    flight=null;
    Object.assign(state,sceneSettings(saved.scene));
    approach=saved.approach??null;
    pendingOut=0;moonLock=null;
    state.moonBlend=approachBlend(approach,saved.zoom);
    state.flightView=saved.nav?.base?nav.view:null;
    state.hover=-1;
    rock=belt.at(saved.rock)||belt.guide;
    state.rockKm=rock.km;
    flightRock=resolveBody(saved.flightRock);
    ({yaw,pitch,zoom,shiftX,shiftY,standOff,ground,travelled,freeLens,lensLimit,freeEarthFrame}=saved);
    manualRoll=Number.isFinite(saved.manualRoll)?saved.manualRoll:0;
    goalZoom=zoom;desiredLens=freeLens;
    pendingYaw=pendingPitch=0;
    updateLocations();
    belt.advance(state.days-modelEpoch,flightRock||resolveBody(saved.nav?.tracked??null));
    const localBodies=state.physical?(flightRock?[...worlds,flightRock]:worlds):null;
    nav.restore(saved.nav,resolveBody,localBodies,state.scale!==0&&!state.physical,yaw,pitch);
    canvas.classList.remove('hover');
    ui.restore(saved,bookmark);
    dirty=true;
  }
  function visit(...args){
    views.record();
    goTo(...args);
  }
  function beginTrip(preset=false,playback=false,cosmos=false){
    outbound=false;
    pendingOut=0;moonLock=null;
    // Match the apparent disc at entry while changing the local coordinate
    // unit from the compressed inspection model to a true AU.
    const subject=objects[state.focus];
    const ratio=subject?subject.equator*mapKm/subject.rad:state.physical?AU/flightAU:playback?1:null;
    const entry=state.physical?{...pose,target:pose.target.clone().multiplyScalar(ratio)}:pose;
    const planet=playback&&!cosmos&&state.focus>0&&subject?subject:null;
    const m=moons.moon;
    const lunar=planet&&state.focus===3&&!state.accurate&&!state.satelliteView&&
      !state.flightView&&zoom>=.8&&zoom<=1.25&&m.onScreen&&m.group.visible&&m.px>3&&
      Math.hypot(m.screen.x-planet.screen.x,m.screen.y-planet.screen.y)>planet.px+m.px&&
      m.orbit?.distanceKm>0;
    if(lunar)fade.begin(camera);
    trip.begin(state.focus,entry,camera,focal,width,height,zoom,ratio,planet,lunar?m:null);
    // Presets have no incoming camera to match. A trip launched from the
    // live scene always starts with the user's exact orientation.
    if(preset)trip.current.q=sunDeparture.toArray();
    if(cosmos)shanghaiStart(trip.current,subject,state.days,width,height);
    if(state.flightView){
      trip.current.flight=state.roaming?'look':'orbit';
      state.flightView=null;
      nav.reset();
    }
    state.uniformTrip=!!trip.current.uniform;
    launch=false;
    galaxy.prepare();
    nav.settle();
    goalZoom=zoom;pendingYaw=pendingPitch=0;
    state.cosmic=true;state.focus=state.hover=-1;
    tripUI.show(true);ui.closeMenu();ui.updateFocus();
    canvas.classList.remove('hover');
    dirty=true;
  }
  function stopTrip(){
    launch=false;
    if(!state.cosmic)return;
    state.focus=trip.current.source;
    trip.reset();tripUI.show(false);state.cosmic=state.uniformTrip=false;
    galaxy.update(null);system.visible=true;
    dirty=true;
  }
  function returnFromZoom(){
    const leg=trip.current;
    const remaining=trip.returnFactor;
    if(!leg.free){stopTrip();ui.updateFocus();return}
    // Transfer the last physical camera to the local controls. A drag
    // performed outside the solar system may have changed all three angles.
    const old=trip.frame(width,height,objects[3].pos,system.position,objects[leg.source]?.pos,worlds);
    const angle=new T.Euler().setFromQuaternion(old.camera.quaternion,'YXZ');
    const subject=objects[leg.source];
    const pin=subject&&subject.pos.clone().add(system.position).project(old.camera);
    if(pin&&(!Number.isFinite(pin.x+pin.y)||Math.abs(pin.x)>3||Math.abs(pin.y)>3||pin.z>1))return;
    stopTrip();
    yaw=angle.y;pitch=-angle.x;
    if(subject){
      manualRoll=angle.z;
      updateLocations();
      if(leg.source>0&&!state.satelliteView)yaw-=Math.atan2(-subject.pos.x,-subject.pos.z);
      state.manualAim=true;
      cameraPose(0);
      shiftX+=(1+pin.x)*.5-pose.x;
      shiftY+=(1-pin.y)*.5-pose.y;
      if(leg.free.look){
        // Free look may have been enabled after entering the galaxy.
        // Release the new local frame at the same orientation and pixel.
        cameraPose(0);
        subject.screen.set(pose.x*width,pose.y*height,pin.z);
        enterFlight();
      }else if(remaining<1){
        zoomX=leg.free.u;zoomY=leg.free.v;
        const max=leg.source===0?16:earthZoomLimit(state.profile,zoom,goalZoom);
        goalZoom=Math.max(1/max,zoom*remaining);
      }
    }else if(leg.flight||leg.free.look&&state.scale===0){
      nav.reset();state.flightView=nav.view;
      const scale=state.physical?flightAU/AU:1;
      const local={...old,target:old.target.clone().multiplyScalar(scale),dist:old.dist*scale,roll:angle.z};
      const lens=old.f/(state.physical?skyFocal(width,height,zoom):mapFocal);
      // Rounding a unit lens up by one ulp must not engage telephoto
      // mode while the observer is still outside the planetary orbits.
      freeLens=desiredLens=Math.abs(lens-1)<1e-8?1:lens;
      nav.begin(local,old.camera,true,state.physical?worlds:null);
      if(!leg.free.look)nav.toggleControls();
      yaw=pitch=0;
    }else{
      nav.reset();
      nav.begin({...old,dist:old.dist*mapFocal/old.f,roll:angle.z},
        {isOrthographicCamera:state.scale!==0,quaternion:old.camera.quaternion},false);
    }
    if(nav.view.active&&remaining<1){
      // The final burst can cross both the map boundary and the safe
      // approach distance in one frame. Use local units and fresh depth.
      const body=subject||(leg.free.solar?objects[0]:null);
      updateLocations();
      cameraPose(0);
      if(body)body.depth=-viewPos.copy(body.pos).add(system.position).applyMatrix4(camera.matrixWorldInverse).z;
      zoomLocal(remaining,leg.free.u,leg.free.v,body);
    }
    ui.updateFocus();
  }
  function openCore(){
    views.record();
    goTo(0);pose=flight=null;
    updateLocations();cameraPose(0);beginTrip();
    trip.focusCore(nucleus,coreView,coreSpan);
    dirty=true;
  }
  function approachCore(){
    if(!state.cosmic||proxima.active)return;
    views.record();
    trip.anchor(.5,.5,{point:nucleus,centre:true,core:true});
    trip.flyTo(coreSpan);
    dirty=true;
  }
  function openProxima(fromMap=false){
    if(proxima.active)return;
    ui.closeMenu();
    if(!fromMap){
      views.record();
      goTo(3);pose=flight=null;
      cameraPose(0);beginTrip();trip.seek(4,true);
    }
    proxima.enter(state.profile);
  }
  function openCosmos(play=false,remember=true){
    if(remember)views.record();
    goTo(3);flight=null;
    updateLocations();cameraPose(0);
    beginTrip(false,true,true);
    if(play)trip.toggle();
    dirty=true;
  }
  function playTrip(){
    ui.closeMenu();
    if(outbound){playFromHere();return}
    if(state.cosmic&&(trip.current.level<lastStop||trip.playing)){
      trip.toggle();dirty=true;return;
    }
    if(trip.current?.departure?.city==='shanghai'){openCosmos(true);return}
    views.record();
    galaxy.prepare();
    if(!state.cosmic&&!flight&&!rings.active&&objects[state.focus]&&
      (state.focus>0||zoom>=.92&&zoom<=1.5)){
      beginTrip(false,true);trip.toggle();
    }else{
      const replaySun=state.cosmic&&trip.current.source===0;
      goTo(replaySun?0:3);launch='tour';
    }
  }
  // Let the local cameras finish the same zoom used by a wheel gesture.
  // No need to replace a planet, moon or ring view with an Earth preset.
  function playFromHere(){
    if(state.cosmic){playTrip();return}
    if(!pose||proxima.active||director.space)return;
    ui.closeMenu();
    if(!outbound){views.record();galaxy.prepare()}
    outbound=!outbound;
    goalZoom=zoom;desiredLens=freeLens;pendingOut=0;
    nav.settle();rings.hold();dirty=true;
  }
  function advanceOutbound(dt){
    if(!outbound||flight||!pose||dt<=0||director.space)return;
    // A planet close-up already has the exact incoming view. Hand it
    // directly to the AU camera, before a local zoom can reveal the
    // enlarged comparison planets or their compressed orbital spacing.
    if(state.focus>0&&objects[state.focus]&&!rings.active&&!state.flightView){
      beginTrip(false,true);trip.toggle();return;
    }
    // Hand off at the full Sun, just like Z. Passing through the local map
    // first resets its zoom and abruptly magnifies the sky at the boundary.
    const atSun=state.focus===0&&!state.flightView&&zoom>=1&&zoom<=1.5;
    const atMap=state.focus<0&&!rings.active&&desiredLens<=1&&
      (state.physical?pose.dist>45*flightAU:pose.dist>=HOME_DISTANCE*.87);
    if(atSun||atMap){
      beginTrip(false,true);trip.toggle();
    }else{
      const rate=state.focus>=MOON?.78:state.accurate||rings.active?.86:.54;
      changeZoom(Math.exp(dt*trip.pace*rate),width*.5,height*.48,null,false,true);
      if(state.cosmic)trip.toggle();
    }
    dirty=true;
  }
  function tripStop(n){
    views.record();
    if(!trip.current){
      const source=state.focus===0?0:3;
      goTo(source);
      if(n>0){
        flight=null;updateLocations();cameraPose(0);
        beginTrip(true);trip.seek(n,true);
      }
      return;
    }
    if(n<trip.current.start){
      if(n===2)outerView();
      else goTo(n===0?3:-1);
    }else trip.seek(n);
    dirty=true;
  }
  function goTo(index,keepView=false,selected=belt.guide){
    outbound=false;
    manualRoll=0;
    if(index>=MOON+moons.list.length||index< -1||!Number.isInteger(index))return;
    approach=moonLock=null;pendingOut=0;state.moonBlend=1;
    launch=false;
    if(state.cosmic){
      fade.begin(camera);
      stopTrip();
      pose=flight=null;
    }
    if(rings.active||nav.physical||pose?.lens>1||pose&&(ground||index>=MOON||state.focus>=MOON)){
      fade.begin(camera);
      // Never feed AU-scale coordinates to the compressed map's fly-to.
      pose=flight=flightRock=null;
    }
    rings.reset();
    if(index===BELT&&!keepView){
      rock=selected;
      state.rockKm=rock.km;
      state.rockDetail=false;
    }
    nav.reset();state.flightView=null;state.inner=state.outer=state.storm=state.moonFlight=false;
    ground=null;standOff=0;freeLens=desiredLens=1;
    shiftX=shiftY=0;
    pendingYaw=pendingPitch=0;
    ui.closeMenu();
    const before=state.focus;
    if(pose)flight={from:{...pose,dist:pose.mapDist,target:pose.target.clone()},before,t:0,dur:before===index?.55:.92};
    state.focus=index;state.hover=-1;state.manualAim=false;
    if(!keepView){state.night=state.daySide=state.backlight=state.satelliteView=state.localOrbits=false}
    yaw=index<0?defaultYaw():index===0?homeYaw:index===6?-1.025:index===PLUTO?-.24:index===3?(state.night?2.41:1.51):.88;
    pitch=index<0?defaultPitch():index===6?.32:index===3?(state.night?.40:.17):.19;
    if(index>MOON){
      if(!keepView){state.moonView='sun';state.titanSurface=false}
      state.satelliteView=state.localOrbits=state.storm=state.backlight=false;
      updateLocations();
      const m=bodyAt(index);
      moons.prepareMoon(state,m);
      const mode=state.moonView;
      ({yaw,pitch,roll:manualRoll}=moonAngles(m,mode,moonFrame(m,mode,width,height,studyFrame(false))));
    }
    else if(index===MOON){
      if(!keepView)state.moonView='sun';
      updateLocations();
      const sun=moons.moon.u.sunward.value,earth=moons.moon.u.parentDir.value;
      yaw=state.moonView==='sun'?Math.atan2(sun.x,sun.z)+.54:Math.atan2(earth.x,earth.z)+(state.moonView==='far'?Math.PI:0);
      pitch=state.moonView==='sun'?Math.asin(sun.y)+.12:Math.asin(earth.y)*(state.moonView==='far'?-1:1);
    }
    else if(index===BELT){yaw=-1.07;pitch=.315}
    else if(state.satelliteView)({yaw,pitch}=moons.vantage(index));
    else if(index===3&&state.daySide)({yaw,pitch}=moons.daySide(state.days,state.scale,resolution.value,state.accurate?skyFocal(width,height,1):mapFocal,studyFrame(true)));
    else if(index===3&&!state.night&&!state.backlight)pitch=moons.earthPitch(state.days,yaw,state.scale);
    zoom=goalZoom=1;
    ui.updateFocus();
    canvas.classList.remove('hover');
    dirty=true;
  }
  function unlock(free){
    if(!pose||(nav.view.active&&nav.view.free===free))return;
    flight=null;
    nav.begin(pose,camera,free);
    yaw=free?0:pose.azimuth;pitch=free?0:pose.pitch;
    pendingYaw=pendingPitch=0;
    goalZoom=zoom;
  }
  const spotDirection=new T.Vector3();
  function spotAt(b){
    const centre=b.u.stormCentre.value;
    const angle=TAU*(centre.x+b.angle+spinPhase(b,state.days-modelEpoch));
    return spotDirection.set(-Math.cos(angle),Math.tan((centre.y-.5)*Math.PI)*b.flat,Math.sin(angle))
      .normalize().applyQuaternion(b.group.quaternion);
  }
  function followStorm(){
    const on=state.storm;
    visit(5);
    if(on)return;
    state.storm=true;
    zoom=goalZoom=.405;
    ui.updateStudy();
  }
  function toggleFlight(){
    if(!pose)return;
    outbound=false;
    pendingOut=0;moonLock=null;
    if(state.cosmic){
      views.record();trip.look();dirty=true;return;
    }
    views.record();
    if(rings.active){
      // Transfer the actual ring-relative eye into flight, including the
      // physical scale change of the two comparison maps.
      const saturn=objects[6],oldRadius=saturn.rad;
      const local=pose.target.clone().sub(saturn.pos).divideScalar(oldRadius);
      rings.reset();nav.reset();state.flightView=nav.view;
      flight=flightRock=ground=null;
      state.focus=-1;state.satelliteView=state.backlight=state.manualAim=state.localOrbits=false;
      updateLocations();
      const entry={...pose,body:saturn,target:local.multiplyScalar(saturn.rad).add(saturn.pos),
        dist:pose.dist*saturn.rad/oldRadius};
      nav.begin(entry,camera,true,state.physical?worlds:null);
      yaw=pitch=pendingYaw=pendingPitch=0;
      freeLens=desiredLens=focal/(state.physical?skyFocal(width,height,zoom):mapFocal);
      lensLimit=Math.max(1,freeLens*64);
    }else if(state.flightView){
      nav.toggleControls();
      yaw=pitch=pendingYaw=pendingPitch=0;
      desiredLens=freeLens;
    }else enterFlight();
    state.hover=-1;
    canvas.classList.remove('hover');
    ui.closeMenu();ui.updateFocus();
    dirty=true;
  }
  function enterFlight(){
    if(state.focus>=MOON){
      const m=bodyAt(state.focus),old=m.rad;
      const local=pose.target.clone().sub(m.pos);
      state.flightView=nav.view;state.focus=-1;state.moonFlight=true;approach=null;
      updateLocations();
      const ratio=m.rad/old;
      const entry={...pose,body:m,target:local.multiplyScalar(ratio).add(m.pos),dist:pose.dist*ratio};
      nav.begin(entry,camera,true,worlds);
      freeLens=desiredLens=focal/skyFocal(width,height,zoom);
      lensLimit=Math.max(1,freeLens*8);goalZoom=zoom;
      yaw=pitch=pendingYaw=pendingPitch=0;
      state.satelliteView=state.localOrbits=state.manualAim=state.backlight=false;
      return;
    }
    state.flightView=nav.view;
    freeLens=desiredLens=pose.lens;
    // Carry the surface zoom limit over with a telephoto lens.
    const maxZoom=state.focus===3?earthZoomLimit(state.profile,zoom,goalZoom):64;
    lensLimit=Math.max(freeLens,freeLens*zoom*maxZoom);
    // Retain the 1x reference of the selected Earth preset in free flight.
    freeEarthFrame=state.focus===3&&!state.satelliteView&&!flight?objects[3].px*zoom/studyFrame(true).radius:1;
    ground=null;
    if(state.physical){
      fade.begin(camera);
      const subject=state.focus===BELT?rock:bodyAt(state.focus);
      const entry=flightOrigin(pose,subject,nav.tracked,objects,width,height,mapFocal,skyFocal(width,height,zoom));
      const oldRadius=entry.body.rad;
      flight=null;
      flightRock=entry.body.orbitRadius?entry.body:null;
      updateLocations();
      belt.advance(state.days-modelEpoch,flightRock);
      entry.dist*=entry.body.rad/oldRadius;
      entry.target=entry.body.pos;
      const localBodies=flightRock?[...worlds,flightRock]:worlds;
      nav.begin(entry,camera,true,localBodies);
      yaw=pitch=pendingYaw=pendingPitch=0;
      goalZoom=zoom;
    }else unlock(true);
    state.focus=-1;
    state.storm=false;
    state.backlight=state.manualAim=state.night=state.daySide=state.satelliteView=state.localOrbits=false;
  }
  function satelliteFrame(m,mode){
    const frame=studyFrame(false);
    // Meet the lunar terrain camera at its native 1x focal length.
    if(m.id===MOON)return {x:frame.nx,y:frame.ny,radius:frame.radius,
      f:state.accurate?skyFocal(width,height,1):mapFocal};
    return moonFrame(m,mode,width,height,frame);
  }
  function systemFrame(i){
    const radius=compact?Math.min(width*.418,(height-365)*.417):Math.min(height*.324,width*.294);
    return {x:compact?.5:.637,y:studyFrame(i===3).ny,radius:radius/moons.outerRadius(i,state.scale),
      f:state.accurate?skyFocal(width,height,1):state.scale===1?mapFocal*100:mapFocal};
  }
  function approachMoon(m,factor,x,y){
    const frame=satelliteFrame(m,'sun');
    const lock={x,y};
    if(m.px>=frame.radius*.89||camera.isOrthographicCamera){
      goTo(m.id);moonLock=lock;cameraPose(0);return;
    }
    const start=captureApproach(m,camera,pose,focal,width,height,frame);
    moonLock=lock;
    approach={...start,prior:{yaw,pitch,manualRoll,zoom,shiftX,shiftY,standOff,
      satelliteView:state.satelliteView,localOrbits:state.localOrbits,manualAim:state.manualAim}};
    state.focus=m.id;state.moonView='sun';state.moonBlend=0;state.titanSurface=false;
    state.satelliteView=state.localOrbits=state.storm=state.backlight=false;
    state.manualAim=true;shiftX=shiftY=standOff=pendingYaw=pendingPitch=0;
    yaw=start.yaw;pitch=start.pitch;manualRoll=start.roll;
    zoom=start.start;goalZoom=zoom*factor;zoomX=start.sx;zoomY=start.sy;
    ui.updateFocus();dirty=true;
  }
  function retreatToParent(m){
    const saved=approach.prior;
    ({zoom,yaw,pitch,manualRoll,shiftX,shiftY,standOff}=saved);
    goalZoom=zoom;pendingYaw=pendingPitch=0;
    state.focus=m.parent;state.satelliteView=saved.satelliteView;state.localOrbits=saved.localOrbits;
    state.manualAim=saved.manualAim;approach=moonLock=null;
    ui.updateFocus();dirty=true;
  }
  function zoomSatellite(factor,x,y){
    const m=bodyAt(state.focus);
    if(!approach&&goalZoom*factor>1){
      approach=parentApproach(m,objects[m.parent],camera,state.scale,width,height,
        satelliteFrame(m,state.moonView),systemFrame(m.parent));
      state.manualAim=true;
    }
    // A label or a tiny disk can be several pixels from the pointer.
    // Keep the selected centre until the user aims at a different point.
    if(moonLock&&Math.hypot(x-moonLock.x,y-moonLock.y)>(pointers.size>1?12:3))moonLock=null;
    const frame=satelliteFrame(m,state.moonView);
    const cx=(approach&&!approach.direct?approach.sx:frame.x)+shiftX;
    const cy=(approach&&!approach.direct?approach.sy:frame.y)+shiftY;
    const outside=Math.hypot(x-m.screen.x,y-m.screen.y)>m.px;
    const pin=moonLock||factor<1&&(outside||m.px<8);
    zoomX=pin?cx:x/width;zoomY=pin?cy:y/height;
    const limit=approach?.start??1;
    const wanted=goalZoom*factor;
    if(wanted>limit)pendingOut=Math.log(wanted/limit);
    goalZoom=wanted>=limit*(1-1e-8)?limit:Math.max(wanted,m.id===MOON?1/64:1/8);
    dirty=true;
  }
  function cameraPose(dt){
    const i=state.focus,b=bodyAt(i);
    if(state.cosmic){
      const leg=trip.current;
      // While parked, keep the city under the centre pixel as Earth
      // rotates. A manual camera or a moving tour owns its orientation.
      if(leg.departure?.city==='shanghai'&&!leg.level&&!leg.free)
        shanghaiStart(leg,objects[3],state.days,width,height);
      if(leg.source===3&&leg.departure&&leg.level<1)moons.prepareMoon(state);
      pose=trip.frame(width,height,objects[3].pos,system.position,objects[leg.source]?.pos,worlds);
      proxima.aim(pose);
      camera=pose.camera;focal=pose.f;
      return;
    }
    if(director.space){
      camera=perspective;
      pose=director.camera(camera,b,system.position,width,height);
      focal=pose.skyFocal;
      return;
    }
    const previousZoom=zoom;
    let magnification;
    // A boundary with more travel queued is a waypoint, not a stop.
    zoom=pendingOut>0&&goalZoom>=zoom?Math.min(goalZoom,zoomStep(zoom,goalZoom*Math.exp(Math.min(1,pendingOut)),dt)):
      zoomStep(zoom,goalZoom,dt);
    if(Math.abs(zoom-goalZoom)<Math.min(.00001,goalZoom*.0004))zoom=goalZoom;
    if(i>MOON||i===MOON&&approach&&zoom>=1){
      if(approach&&zoom>=approach.start&&goalZoom===approach.start){
        retreatToParent(b);
        return cameraPose(0);
      }
      state.moonBlend=approachBlend(approach,zoom);
      moons.prepareMoon(state,b);
      const frame=satelliteFrame(b,state.moonView);
      if(!state.manualAim&&(state.moonView==='parent'||state.moonView==='backlit'))
        ({yaw,pitch,roll:manualRoll}=moonAngles(b,state.moonView,frame));
      if(previousZoom!==zoom){
        const scale=previousZoom/zoom-1;
        shiftX+=((approach&&!approach.direct?approach.sx:frame.x)+shiftX-zoomX)*scale;
        shiftY+=((approach&&!approach.direct?approach.sy:frame.y)+shiftY-zoomY)*scale;
      }
      camera=perspective;
      pose=satelliteCamera(camera,b,system.position,width,height,frame,zoom,yaw,pitch,manualRoll,shiftX,shiftY,approach,state.moonBlend);
      focal=pose.skyFocal;
      ui.updateEarthZoom(zoom,goalZoom,null);
      return;
    }
    camera=state.scale!==0&&!state.physical?comparison:perspective;
    focal=state.physical?skyFocal(width,height,zoom):mapFocal;
    // Stop moving towards the ellipsoid at the previous close approach.
    // Beyond that point narrow the field of view, keeping altitude safe
    // and the underlying day/night, cloud and weather coordinates intact.
    const earth=i===3&&!state.satelliteView;
    if(zoom>=1&&goalZoom>=1)standOff=0;
    // Magnify cloud decks and the Sun optically. Rings, prominences and
    // foreground moons must remain under the same pixel as the disk.
    const optical=i===0||!state.satelliteView&&(i===1||i===2||i>=5&&i<=8);
    const stop=optical?1:earth||i===MOON||i===PLUTO||i===4&&!state.satelliteView?
      Math.max(.125,standOff,.4*studyFrame(earth).radius/(state.accurate?skyFocal(width,height,.125):mapFocal)):0;
    const distanceZoom=Math.max(stop,zoom),oldDistanceZoom=Math.max(stop,previousZoom);
    if(nav.view.active&&freeLens!==desiredLens){
      const before=freeLens;
      freeLens=zoomStep(freeLens,desiredLens,dt);
      if(Math.abs(freeLens-desiredLens)<.0001)freeLens=desiredLens;
      // A lens change alone should leave the point under the cursor fixed,
      // including in free look where the eye and orientation stay put.
      nav.view.x=zoomX+(nav.view.x-zoomX)*freeLens/before;
      nav.view.y=zoomY+(nav.view.y-zoomY)*freeLens/before;
    }
    const lens=nav.view.active?freeLens:distanceZoom/zoom;
    const oldLens=oldDistanceZoom/previousZoom;
    const compareRock=i===BELT&&camera===comparison;
    let nx=.5,ny=camera===comparison?(compact?.453:.49):homeY,dist=HOME_DISTANCE*zoom,a=yaw,e=pitch,roll=manualRoll;
    origin.copy(b?b.pos:ZERO);
    if(nav.view.active){
      const v=nav.update(dt,width,height,focal*lens,yaw,pitch,lens);
      nx=v.x;ny=v.y;a=v.azimuth;e=v.pitch;roll=v.roll;
      dist=v.dist;origin.copy(v.target);
    }else if(i===BELT){
      // Stay in the live belt. Orbit this rock with the Sun to one side.
      nx=.5;ny=compact?.435:.478;
      origin.copy(rock.pos);
      a+=Math.atan2(-origin.x,-origin.z);
      const radius=Math.min(width,height)*(compact?.203:.163);
      dist=rock.rad*Math.hypot(1,focal*zoom/radius);
    }else if(!b&&state.outer){
      const span=54*AU;
      dist=focal*zoom*span/Math.min(width*.455,height*(compact?.33:.57));
      ny=compact?.44:.48;
    }else if(!b&&state.accurate&&state.inner){
      const pixelsPerAU=Math.min(width*.25,height*(state.galactic?.23:.31));
      dist=focal*zoom*AU/pixelsPerAU;
      ny=compact?.425:.49;
      roll=state.galactic?(portrait?-.32:.788):0;
    }else if(!b&&state.galactic){
      const k=portrait?Math.min(width/205,height/350):Math.min(width/277,height/166);
      dist=focal*zoom/k;
      const follow=1-Math.exp(-travelled/24);
      nx=portrait?.517:.642+.066*follow;
      ny=portrait?.359-.055*follow:.46-.024*follow;
      roll=portrait?-.32:.788;
    }
    if(b||compareRock){
      const frame=studyFrame(i===3);
      nx=frame.nx;ny=frame.ny;
      let px=frame.radius;
      if(i===6)px*=compact?.617:.665;
      if(i===7)px*=compact?.681:.607;
      if(i===0)px*=.925;
      if(i===3&&!state.accurate&&!state.night&&!state.backlight&&!state.daySide&&!state.satelliteView){
        if(!compact)nx=.647;
        px=Math.min(px,width*(compact?.2:.12),height*.248);
        const {x,y,z}=moons.earthPair,r=moons.moon.km/b.equator;
        // In display mode the nearer lunar limb can project beyond the
        // orthographic bounds. Reserve that space before fitting the pair.
        const k=state.scale===0?1/(1-Math.max(0,z+r)*px/mapFocal):1;
        const left=Math.max(1,(r-x)*k),right=Math.max(1,(r+x)*k);
        const top=Math.max(1,(r-y)*k),bottom=Math.max(1,(r+y)*k);
        // On phones the map controls sit above the globe and the info
        // panel below it. Leave the bottom caption clear of that panel.
        const x0=compact?18:Math.max(260,width*.28)+20,x1=width-(compact?18:width*.044);
        const y0=compact?130:height<=500?60:106;
        const y1=height-(compact?Math.min(354,height-182):height<=500?98:132);
        px=Math.min(px,(x1-x0)/(left+right),(y1-y0)/(top+bottom));
        nx=clamp(nx*width,x0+left*px,x1-right*px)/width;
        ny=clamp(ny*height,y0+top*px,y1-bottom*px)/height;
      }
      if(state.satelliteView){
        const system=systemFrame(i);
        nx=system.x;ny=system.y;px=system.radius;
      }else if(i===MOON&&approach&&!approach.direct){
        nx=approach.sx;ny=approach.sy;
      }
      if(state.backlight&&!state.manualAim&&i>0){
        const view=limbView(b,px/zoom,state.scale===0?mapFocal*lens:skyFocal(width,height,zoom)*lens,resolution.value);
        a=yaw=view.yaw;e=pitch=view.pitch;
      }
      if(i===5&&state.storm){
        const v=spotAt(b);
        a=yaw=Math.atan2(v.x,v.z)-Math.atan2(-b.pos.x,-b.pos.z);
        e=pitch=Math.asin(v.y);
      }
      if((i===3||i===4||i===PLUTO||i===MOON)&&!state.satelliteView&&previousZoom!==zoom){
        // At high magnification the near surface grows faster than the
        // silhouette. Reproject the same point underneath the wheel/pinch.
        if(state.scale===1){
          magnification=lens/oldLens*Math.hypot(1,focal*oldDistanceZoom/px)/Math.hypot(1,focal*distanceZoom/px);
        }else{
          const f0=state.accurate?skyFocal(width,height,previousZoom):focal;
          const f1=state.accurate?skyFocal(width,height,zoom):focal;
          const d0=Math.hypot(1,f0*oldDistanceZoom/px),d1=Math.hypot(1,f1*distanceZoom/px);
          // Solve the viewing ray against the same tilted ellipsoid used
          // for weather selection. A spherical approximation drifts at 64x.
          const dx=(zoomX-nx-shiftX)*width/(f0*oldLens);
          const dy=(ny+shiftY-zoomY)*height/(f0*oldLens);
          cameraPole.copy(axis).transformDirection(camera.matrixWorldInverse);
          const polar=1/(b.flat||1)**2-1;
          const slope=dx*cameraPole.x+dy*cameraPole.y-cameraPole.z;
          const A=1+dx*dx+dy*dy+polar*slope*slope;
          const B=d0*(1-polar*slope*cameraPole.z);
          const C=d0*d0*(1+polar*cameraPole.z**2)-1;
          const disc=B*B-A*C;
          if(disc>0){
            const z=d0-(B-Math.sqrt(disc))/A;
            magnification=lens/oldLens*f1*(d0-z)/(f0*(d1-z));
          }
        }
      }
      if(compareRock){
        // Keep the exact framing of a Mars close-up, including the same
        // compact viewport adjustments. Only the explicit detail view fits
        // the selected rock to the screen. Neither view changes its radius.
        const base=state.rockDetail?rock.rad*focal/(px*.8):objects[4].rad*Math.hypot(1,focal/px);
        dist=base*zoom;
      }else{
        dist=b.rad*(state.accurate?focal*distanceZoom/px:Math.hypot(1,focal*distanceZoom/px));
        if(i>0&&i!==MOON&&!state.satelliteView)a+=Math.atan2(-b.pos.x,-b.pos.z);
      }
    }
    if(b||i===BELT){
      // Retain the selected surface point as the image grows, without
      // changing the orbital direction or abandoning a planet close-up.
      if(previousZoom!==zoom){
        const factor=(magnification??previousZoom/zoom)-1;
        shiftX+=(nx+shiftX-zoomX)*factor;
        shiftY+=(ny+shiftY-zoomY)*factor;
      }
      nx+=shiftX;ny+=shiftY;
    }
    let isolation=b?1:0,solarCloseup=i===0?1:0;
    let exitZoom=0;
    if(i>=0&&i<MOON){
      // A focused camera can back out into the live map in its original
      // projection. Frame the outer orbits even for an edge-on view.
      const span=Math.max(HOME_DISTANCE,226*mapFocal/Math.min(width,height));
      const radius=compareRock?0:b?.rad??rock.rad;
      const base=state.accurate||compareRock?dist:Math.sqrt(Math.max(0,(dist-radius)*(dist+radius)));
      const unit=base/(b?distanceZoom:zoom);
      exitZoom=Math.max(1.35,span/unit);
      if(zoom>1&&!flight){
        const wide=T.MathUtils.smoothstep(zoom,1,exitZoom);
        const reveal=T.MathUtils.smoothstep(Math.log(zoom),0,Math.log(exitZoom));
        nx=lerp(nx,.5,wide);ny=lerp(ny,.5,wide);
        origin.multiplyScalar(1-wide);
        isolation*=1-reveal;
        solarCloseup*=1-reveal;
      }
    }
    if(flight){
      const from=flight.from;
      flight.t=Math.min(1,flight.t+dt/flight.dur);
      const u=flight.t;
      const eased=u*u*(3-2*u);
      const d=Math.exp(lerp(Math.log(from.dist),Math.log(dist),eased));
      const move=Math.abs(from.dist-dist)<.001*from.dist?eased:clamp((d-from.dist)/(dist-from.dist),0,1);
      if(flight.before>=0&&flight.before!==BELT&&b&&flight.before!==i){
        // Move out above the system when changing the observed body.
        const hump=Math.sin(Math.PI*eased);
        dist=d+HOME_DISTANCE*hump*.68;
        origin.lerp(from.target,1-eased);
        isolation=1-hump;
      }else{
        dist=d;origin.lerp(from.target,1-move);
      }
      a=from.azimuth+Math.atan2(Math.sin(a-from.azimuth),Math.cos(a-from.azimuth))*eased;
      e=lerp(from.pitch,pitch,eased);
      nx=lerp(from.x,nx,eased);ny=lerp(from.y,ny,eased);
      roll=lerp(from.roll,roll,eased);
      isolation=lerp(from.isolation,isolation,eased);
      solarCloseup=lerp(from.solarCloseup,solarCloseup,eased);
      if(u===1)flight=null;
    }
    const planetTransition=!!flight&&isolation>0&&i!==BELT&&flight.before!==BELT;
    const mapDist=dist;
    // Bring the inspection lens to the same perspective as free flight
    // once the outer map has faded away. A dolly zoom holds the apparent
    // radius fixed while changing from parallel rays to the sky lens.
    if(state.accurate&&isolation>.73){
      const local=flight&&flight.t<.5?objects[flight.before]:b;
      if(local){
        const blend=T.MathUtils.smoothstep(isolation,.73,1);
        camera=perspective;
        focal=skyFocal(width,height,optical?distanceZoom:zoom)/Math.max(.001,blend);
        dist=Math.hypot(local.rad,mapDist*focal/mapFocal);
      }
    }
    focal*=lens;
    pose={dist,mapDist,lens,azimuth:a,pitch:e,x:nx,y:ny,target:origin,isolation,solarCloseup,initial:defaultPitch(),roll,planetTransition,exitZoom};
    if(state.scale===0&&isolation>0&&i!==0){
      // Match the background and Sun to the close-up's perspective lens.
      // Preserve the panorama while the overview remains on screen.
      pose.skyFocal=lerp(skyFocal(width,height,zoom)*lens,focal,T.MathUtils.smoothstep(isolation,0,.9));
    }
    ui.distanceGuide(focal*AU/mapDist);
    ui.updateEarthZoom(zoom,goalZoom,flight);
    ui.marsReference(compareRock&&!state.rockDetail&&state.names&&!flight,
      nx*width,ny*height,bodies[4].km*state.kmScale*focal/dist,rock.rad*focal/dist);
    // Orthographic overview: a kilometre spans the same number of pixels at
    // every orbital depth. Keep the eye behind the scene when zooming in.
    const eyeDistance=camera===comparison?Math.max(HOME_DISTANCE,dist):dist;
    if(nav.view.active)offset.set(0,0,eyeDistance).applyQuaternion(nav.view.orientation);
    else offset.set(Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)).multiplyScalar(eyeDistance);
    camera.position.copy(origin).add(offset);
    if(nav.view.active)camera.quaternion.copy(nav.view.orientation);
    else{camera.lookAt(origin);camera.rotateZ(roll)}
    if(i===MOON){
      if(!state.manualAim&&state.moonView!=='sun'&&zoom>=1){
        const earth=b.u.parentDir.value,far=state.moonView==='far';
        yaw=Math.atan2(earth.x,earth.z)+(far?Math.PI:0);
        pitch=Math.asin(earth.y)*(far?-1:1);
      }
      // Follow the selected lunar longitude during close inspection.
      camera.quaternion.setFromEuler(lookAngles.set(-pitch,yaw,manualRoll)).premultiply(b.group.quaternion);
      offset.set(0,0,eyeDistance).applyQuaternion(camera.quaternion);
      camera.position.copy(origin).add(offset);
    }
    // Follow the same geographic area through Earth's spin at close range.
    // Roll with the planet, then blend back to the normal inspection frame
    // on zoom-out. Neither simulation time nor the sunlight is frozen.
    if(earth&&!flight&&zoom<.45&&!ground)ground={days:state.days,azimuth:a-yaw};
    if(!earth||zoom>=.85)ground=null;
    if(ground){
      const spin=TAU*((state.days-ground.days)%b.day)/b.day;
      polarSpin.setFromAxisAngle(axis,spin);
      followView.setFromEuler(lookAngles.set(-pitch,yaw+ground.azimuth,0)).premultiply(polarSpin);
      camera.quaternion.slerp(followView,1-T.MathUtils.smoothstep(zoom,.45,.85));
      offset.set(0,0,eyeDistance).applyQuaternion(camera.quaternion);
      camera.position.copy(origin).add(offset);
    }
    camera.near=Math.max(.00000005,eyeDistance*.0015);
    camera.far=Math.max(530,eyeDistance+525,nav.view.active?camera.position.length()+525:0);
    if(state.physical){
      // The pan/zoom pivot may be many AU beyond a nearby surface.
      camera.near=Math.max(1e-9,nav.view.clearance*.12);
      camera.far=camera.position.length()+55*flightAU;
    }
    if(state.flightView&&camera.position.distanceToSquared(objects[6].pos)<9*objects[6].rad**2)
      camera.near=Math.min(camera.near,objects[6].rad*.00028);
    camera.position.add(system.position);
    if(camera===comparison){
      const spanX=width*dist/focal,spanY=height*dist/focal;
      camera.left=-nx*spanX;camera.right=(1-nx)*spanX;
      camera.top=ny*spanY;camera.bottom=-(1-ny)*spanY;
      camera.updateProjectionMatrix();
    }else{
      perspective.fov=2*Math.atan(height/(2*focal))/RAD;
      camera.updateProjectionMatrix();
      camera.projectionMatrix.elements[8]=1-2*nx;
      camera.projectionMatrix.elements[9]=2*ny-1;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    camera.updateMatrixWorld(true);
    if(!flight&&!rings.active&&exitZoom&&zoom>=exitZoom*(1-1e-8)&&goalZoom>=zoom){
      // Same eye, roll and scale on both sides of the handoff. Releasing
      // the selected body also restores planet labels and map navigation.
      state.focus=state.hover=-1;
      state.satelliteView=state.localOrbits=state.storm=state.backlight=state.manualAim=false;
      state.night=state.daySide=state.inner=state.outer=false;
      yaw=a;pitch=e;manualRoll=roll;
      shiftX=shiftY=standOff=0;
      zoom=goalZoom=freeLens=desiredLens=1;
      nav.begin(pose,camera,false);
      ui.updateFocus();dirty=true;
    }
    if(rings.active){
      const close=rings.apply(dt,camera,ringCamera,pose,focal,system.position,width,height);
      if(close){camera=ringCamera;pose=close;focal=close.skyFocal}
    }
  }
  function updateBody(b,i){
    // Hide the dwarf planet only on the initial eight-planet map. Magnifying
    // a visible world must never turn off its mesh, label or hit target.
    if(i===PLUTO&&!state.cosmic&&state.focus!==PLUTO&&!state.outer&&!nav.view.active&&flight?.before!==PLUTO){
      b.group.visible=b.path.mesh.visible=b.onScreen=false;
      return;
    }
    const proj=b.screen;
    viewPos.copy(b.pos).add(system.position).applyMatrix4(camera.matrixWorldInverse);
    b.depth=-viewPos.z;
    b.px=focal*b.rad/(camera===comparison?pose.dist:Math.max(.00000001,b.depth));
    if(camera!==comparison&&b.depth>b.rad)b.px/=Math.sqrt(1-(b.rad/b.depth)**2);
    proj.copy(viewPos).applyMatrix4(camera.projectionMatrix);
    proj.set((proj.x+1)*width*.5,(1-proj.y)*height*.5,proj.z);
    b.onScreen=b.depth>0&&proj.x>=0&&proj.x<=width&&proj.y>=0&&proj.y<=height;
    const solo=state.cosmic?trip.current.source:state.focus>=0?state.focus:flight?.before;
    const host=solo>=MOON?bodyAt(solo).parent:solo;
    const shown=state.uniformTrip||pose.isolation<.73||i===solo||i===host||b.parent===host||state.cosmic&&pose.level>.29;
    const margin=b.px*(i===0?6.7:i===6||i===7?2.45:1.35);
    const resolved=i===state.focus||camera===comparison||b.px>.23||(state.physical&&(i>=0||b.px*dpr.value>.12));
    const inRings=i===6&&camera.isPerspectiveCamera&&viewPos.lengthSq()<9*b.rad*b.rad;
    b.group.visible=shown&&(inRings||resolved&&b.depth>0&&proj.x+margin>=0&&proj.x-margin<=width&&proj.y+margin>=0&&proj.y-margin<=height);
    if(b.group.visible){
      if(b.u.passLight)b.u.passLight.value=pose.passLight?1:0;
      b.update(camera,state.days-modelEpoch,state.seconds,state.photosphere,state.playing?state.rate:0,dpr.value);
    }
    if(b.path){
      const paths=!pose.hideOrbits&&state.focus!==BELT&&state.orbits&&(!state.galactic||state.outer||state.physical||state.cosmic);
      const opacity=state.physical?clamp(1-focal*b.rad/(12*viewPos.length()),0,1)*.36:Math.max(0,1-pose.isolation*1.6)*(pose.paths??1);
      b.path.update(b.orbit,b.axis,paths?opacity:0,state.hover===i?1:0);
    }
  }
  function draw(dt,moving,preparing=false){
    const beyond=state.cosmic&&(trip.current.level>2.52||trip.current.free?.deep);
    system.visible=!beyond;
    if(!beyond)drawSolar(dt,moving);
    else{
      system.position.set(0,0,0);
      cameraPose(dt);
      updateSky(camera,pose,null,zoom,resolution.value,null,objects);
    }
    galaxy.update(state.cosmic?pose:null,state,system.position,moving,beyond?0:objects[0].px,dt);
    if(preparing){
      // Compile and bind the overview's draw calls while the loader covers
      // the canvas. Scissoring avoids shading an extra full-size frame.
      renderer.setScissor(0,0,2,2);
      renderer.setScissorTest(true);
      try{renderer.render(scene,camera)}finally{renderer.setScissorTest(false)}
      return;
    }
    if(!director.space){
      if(!beyond&&!pose.solarOverview)labels.layout(width,height,moving,pose.level);
      ui.updateDate();
    }
    fade.update(dt,!!(press?.drag||pointers.size>1||nav.moving()));
    if(state.cosmic)galaxy.renderArms(renderer,camera);
    renderer.render(scene,camera);
    if(state.cosmic){
      if(!(pose.proximaProgress>.13))tripUI.update(pose,width,height,moons.moon);
    }else{
      tripUI.local(outbound,!!director.space);
      if(!director.space)weather.draw(camera,width,height);
    }
    if(firstFrame){
      if(state.cosmic&&params.get('view')==='oort'&&pose.level===3&&!trip.current.free){
        const sample=galaxy.iceSample();
        if(!sample&&!galaxy.unavailable)return;
        if(sample&&params.get('detail')==='ice'){
          trip.focusIce(sample);dirty=true;return;
        }
      }
      if(state.cosmic&&((pose.mapLevel>=4.6||trip.current.free?.core)&&!galaxy.ready&&!galaxy.unavailable||
          pose.mapLevel>=7&&!galaxy.fieldReady||pose.mapLevel>=9&&!galaxy.webReady||pose.mapLevel>=11&&!galaxy.horizon.ready)){
        document.querySelector('#loading span').textContent=pose.mapLevel>=11?'正在载入宇宙网与微波背景':pose.mapLevel>=7?'正在载入星系群':'正在载入银河系';
        return;
      }
      if(state.cosmic&&params.get('view')==='needle'&&pose.level===8&&!trip.current.free){
        const needle=galaxy.landmarks.find(g=>g.id==='NGC4565');
        if(needle){trip.focusGalaxy(needle);dirty=true;return}
      }
      if(orionPreview&&state.cosmic&&pose.level===5&&galaxy.ready&&!orionReady){
        if(!primingOrion){
          primingOrion=true;
          afterFirstDraw(renderer.getContext(),()=>{orionReady=true;dirty=true;last=0});
        }
        return;
      }
      firstFrame=false;
      document.querySelector('#loading').classList.add('done');
      const preview=params.get('explore');
      if(params.get('view')==='cmb'&&!preview)queueMicrotask(tripUI.openCmb);
      else if(preview==='proxima'||params.get('view')==='proxima')queueMicrotask(()=>openProxima(true));
      else if(preview==='lunar'&&state.focus===3)queueMicrotask(playFromHere);
      // Let the first frame finish loading before starting a distant leg.
      else if(Object.hasOwn(tripPreviews,preview)){
        if(state.cosmic&&pose.level===tripPreviews[preview]&&!trip.playing)trip.toggle();
      }
      else if(preview&&!['galaxy','sun','stars','blackhole','cosmos'].includes(preview))queueMicrotask(()=>{
        if(preview==='saturn'||preview==='rings')visit(6);
        else if(preview==='pluto')visit(PLUTO);
        else if(preview==='kuiper')outerView();
        else director.start(preview);
      });
    }
    if(launch&&!flight){
      const wide=launch==='wide';
      beginTrip(!wide&&state.focus===0,!wide);
      if(wide)trip.seek(6);else trip.toggle();
    }
  }
  function drawSolar(dt,moving){
    updateLocations();
    const beltTarget=state.focus===BELT?rock:flightRock||nav.tracked;
    if(state.focus<0||state.focus===BELT||flight)belt.advance(state.days-modelEpoch,beltTarget);
    // Waking playback controls must never bring the orbit lines back.
    const hideOrbits=outbound||launch==='tour'||trip.touring;
    journey.update(state.days,state.galactic&&!state.outer&&!state.cosmic,!hideOrbits&&state.orbits,state.hover,
      state.physical?0:flight?Math.max(0,1-pose.isolation*1.6):state.focus===-1?1:0,state.accurate);
    cameraPose(dt);
    pose.hideOrbits=hideOrbits||pose.solarOverview;
    objects[5].u.stormStudy.value=state.storm;
    kuiper(state.days,state.cosmic?pose.belt*.88:state.outer?(1-pose.isolation)*.88:0,state.profile,state.physical?flightAU:AU);
    objects.forEach(updateBody);
    if(state.storm)objects[5].u.spinStep.value=0;
    const earth=objects[3];
    if(state.focus===3&&!state.satelliteView)weather.cloudZoom(1/zoom);
    else if(earth.group.visible){
      // Use distance instead of camera depth so looking to the side in
      // free flight cannot make clouds disappear near the horizon.
      const radius=camera===comparison?earth.px:focal/Math.sqrt(Math.max(1e-9,earth.u.eye.value.lengthSq()-1));
      weather.cloudZoom(radius/(studyFrame(true).radius*(state.flightView?freeEarthFrame:1)));
    }
    moons.update(state,pose,camera,updateBody);
    if(pose.departure)trip.observe(objects,moons.moon,width,height);
    updatePlanetLight(pose,camera);
    const target=state.cosmic?trip.current.source:flight&&flight.t<.5?flight.before:state.focus;
    const observed=target>0?bodyAt(target):null;
    objects[0].u.solarCloseup.value=pose.solarCloseup*pose.isolation;
    const solarLight=state.physical||!!pose.departure;
    objects[0].u.flightLight.value=solarLight?1-T.MathUtils.smoothstep(objects[0].px,6,24):0;
    if(state.focus>=0&&state.focus!==BELT&&!flight&&!state.cosmic&&!director.space&&!rings.active){
      // Off-axis projection keeps the target on the optical axis. Use an
      // inscribed sphere for flattened planets before omitting the star field.
      const body=bodyAt(state.focus),x=body.screen.x,y=body.screen.y;
      const flat=body.flat||1;
      const r=camera===comparison?body.px*flat:focal*flat/Math.sqrt(Math.max(1e-9,(body.depth/body.rad)**2-flat*flat));
      if(body.group.visible&&body.depth>body.rad&&Math.hypot(Math.max(x,width-x),Math.max(y,height-y))<r*.997)pose.skyWeight=0;
    }
    const scattering=updateSky(camera,pose,observed,zoom,resolution.value,solarLight?system.position:null,worlds);
    moons.layout(state,pose,camera,moving);
    if(observed?.u.backscatter)observed.u.backscatter.value=scattering;
    const beltFade=state.cosmic?1-T.MathUtils.smoothstep(pose.level,1.16,1.84):1;
    belt.render(camera,pose,width,height,focal,Math.max(0,1-pose.isolation*1.48)*(state.galactic?.55:.79)*beltFade,beltTarget);
    resources.update(objects,state.focus,belt,flight,camera,resolution.value,dpr.value,moving,moons.moon,pose);
  }
  const pointers=new Map();
  let press=null,pinch=0;
  // Prefer the disk under the pointer, then a prominent nearby world.
  // A drag across the distant star field must not lock onto a tiny marker.
  function nearbyWorld(x,y,underPointer=false){
    let best=null,score=Infinity;
    for(const b of worlds){
      if(!b.group.visible||b.px<12||b.depth<=b.rad)continue;
      const d=Math.hypot(b.screen.x-x,b.screen.y-y)/b.px;
      const centre=Math.hypot(b.screen.x-width/2,b.screen.y-height/2)/b.px;
      const hit=d<=1;
      if(!hit&&(underPointer||b.px<Math.min(width,height)*.1||centre>1.7))continue;
      const cost=hit?d:1+centre;
      if(cost<score){best=b;score=cost}
    }
    return best;
  }
  function releasePreset(){
    if(state.storm){state.storm=false;ui.updateStudy()}
    if(state.focus>0&&state.focus!==BELT&&!state.manualAim){
      // Preserve the lens and target of the backlight view when releasing
      // its automatic aim. In particular, the Earth must not jump in size.
      state.manualAim=true;
      ui.updateStudy();
    }
  }
  function cosmicHit(x,y,touch=false){
    if(!state.cosmic||!pose)return null;
    if(pose.coreRadii<600)return {point:nucleus,centre:false,core:true};
    const tag=tripUI.pick(x,y);
    // The Sun has a visible locator long before its mesh is large enough
    // to pick. Use its exact heliocentric position, even on the caption.
    const sun=objects[0];
    if(tag?.id==='sun')return {point:sun.pos,centre:true,solar:true};
    if(pose.level<=2.52&&!trip.current.free?.deep){
      let picked=null;
      for(const b of worlds){
        if(!b.group.visible||!b.onScreen||b.depth<0||!b.px)continue;
        if(Math.hypot(x-b.screen.x,y-b.screen.y)>Math.max(touch?10:4,b.px))continue;
        if(!picked||b.depth<picked.depth)picked=b;
      }
      if(picked)return {point:picked.pos,centre:picked.px<3,solar:picked===sun};
    }
    if(!tag&&!pose.sunCovered&&pose.sunMarkerWeight>0){
      const p=galaxy.project(0,0,0,camera);
      if(p&&Math.hypot(x-p[0],y-p[1])<=(touch?12:7))return {point:sun.pos,centre:true,solar:true};
    }
    if(pose.coreDistance<3500||pose.environmentSpan>9000*LY&&pose.coreDistance<20000000){
      const p=galaxy.project(0,0,-R0,camera);
      if(p&&(Math.hypot(x-p[0],y-p[1])<(touch?22:12)||tag?.id==='core'))
        return {point:nucleus,centre:true,core:true};
    }
    return galaxy.pick(x,y,pose,tag,touch);
  }
  function zoomLocal(factor,u,v,body){
    const extra=nav.zoomAt(factor,u,v,body,focal/freeLens,Math.min(width,height));
    if(extra>1){
      zoomX=u;zoomY=v;
      lensLimit=body===objects[3]?20:body===objects[0]||body===objects[4]?6:3;
      desiredLens=Math.min(lensLimit,extra);
    }
  }
  function changeZoom(factor,x,y,node,fromTripControls=false,automatic=false){
    if(!pose||factor===1)return;
    if(!automatic){
      outbound=false;
      if(pointers.size<2)views.record('zoom');
    }
    if(state.backlight)releasePreset();
    motionUntil=performance.now()+160;
    if(state.cosmic){
      if(proxima.active){proxima.zoom(-Math.log(factor));return}
      // The transport is outside the canvas. After a pause the visible
      // target is the natural pivot, never the pixel under the play icon.
      const free=trip.current.free;
      const sameRay=free&&(free.ice||free.skyOnly)&&Math.hypot(free.lockU*width-x,free.lockV*height-y)<1.25;
      if(sameRay||fromTripControls&&free){
        trip.wheel(factor);
        dirty=true;return;
      }
      if(fromTripControls){
        x=pose.x*width;y=pose.y*height;
      }
      const target=node?.closest('[data-pin=star0] button:enabled');
      const hit=fromTripControls&&pose.target.lengthSq()===0?
        {point:objects[0].pos,centre:true,solar:true}:cosmicHit(x,y,pointers.size>1);
      if(!fromTripControls&&factor<1&&(target||!hit?.solar&&tripUI.hitProxima(x,y,pointers.size>1))){
        ui.closeMenu();
        trip.hold();
        proxima.enter(state.profile,-Math.log(factor),pointers);
        pointers.clear();press=null;pinch=0;canvas.classList.remove('dragging','panning','hover');
      }else{
        if(factor<1&&hit?.solar&&trip.current.source===3){
          // A journey opened at Earth can come back to the Sun instead.
          // Match its projected size at the normal solar inspection frame.
          const radius=studyFrame(false).radius*.925;
          hit.sunSpan=objects[0].equator*mapKm/AU*Math.min(width,height)*Math.hypot(1/focal,zoom/radius);
        }
        const empty=!hit&&!fromTripControls&&pose.stage===3&&(factor<1||free?.scope>1);
        trip.wheel(factor,false,x/width,y/height,empty?{skyOnly:true}:hit);
      }
      dirty=true;return;
    }
    if(pendingOut){
      factor*=Math.exp(pendingOut);
      pendingOut=0;
    }
    if(factor>1&&!flight&&!rings.active&&desiredLens<=1){
      const range=nav.view.active?nav.desiredDistance:pose.dist;
      const edge=state.physical?180*flightAU:state.outer?focal*54*AU/Math.min(width*.455,height*(compact?.33:.57)):
        Math.max(HOME_DISTANCE*2.36,242*mapFocal/Math.min(width,height));
      if(state.focus<0&&range*factor>edge){
        const remaining=Math.max(1,range/pose.dist);
        zoomOutToSpace(factor*remaining,x/width,y/height);
        return;
      }
    }
    if(!flight&&!rings.active&&factor<1&&state.focus>=3&&state.focus<=8&&!state.storm&&!state.backlight){
      const moon=moons.pick(state.focus,x,y,pointers.size>1,node);
      if(moon){
        approachMoon(moon,factor,x,y);
        return;
      }
    }
    if(state.focus>=MOON){
      const m=bodyAt(state.focus);
      if(state.focus===MOON&&factor<1&&zoom<=1)protectLimb(m,x,y);
      zoomSatellite(factor,x,y);
      return;
    }
    const ringTravel=rings.remaining;
    if(!flight&&!state.roaming&&(state.focus===6||state.focus<0)&&
       (rings.active||!node?.closest('.name'))&&rings.wheel(factor,x/width,y/height,camera,focal,width,height)){
      if(factor>1){
        pendingOut=Math.max(0,Math.log(factor)-ringTravel);
        zoomX=x/width;zoomY=y/height;
      }
      nav.settle();
      pendingYaw=pendingPitch=0;goalZoom=zoom;
      dirty=true;return;
    }
    if(state.focus<0){
      unlock(state.roaming);
      if(desiredLens>1){
        zoomX=x/width;zoomY=y/height;
        const previous=desiredLens;
        desiredLens=clamp(desiredLens/factor,1,lensLimit);
        dirty=true;
        if(desiredLens>1||factor<=previous)return;
        factor/=previous;
      }
      const label=node?.closest('.name');
      if(state.roaming&&!label){
        const depth=rings.depthAt(camera,x/width,y/height);
        if(depth>0){
          nav.zoomAt(factor,x/width,y/height,objects[6],focal,Math.min(width,height),depth);
          dirty=true;return;
        }
      }
      const satellite=!label&&moons.pick(null,x,y,pointers.size>1);
      const planet=label?objects.find(b=>b.label===label):satellite||(state.flightView&&nearbyWorld(x,y,true))||objects[labels.pick(x,y)]||
        (nav.tracked&&Math.hypot(x-nav.tracked.screen.x,y-nav.tracked.screen.y)<nav.tracked.px?nav.tracked:null);
      const body=planet||belt.pick(x,y,factor<1?9:3,nav.tracked);
      // Use the actual depth of the selected asteroid. Snap a tiny marker
      // to its centre so repeated wheel ticks cannot drift between rocks.
      if(body&&(label||((!planet||satellite)&&body.px<9)||(state.accurate&&body.px<3))){x=body.screen.x;y=body.screen.y}
      const side=Math.min(width,height);
      if(state.flightView&&planet&&planet.px>side*.45){
        factor=Math.pow(factor,clamp(side*.45/planet.px,.32,1));
      }
      zoomLocal(factor,x/width,y/height,body);
    }else{
      const range=state.focus>=3?moons.outerRadius(state.focus,state.scale):1;
      const compareRock=state.focus===BELT&&state.scale!==0;
      const surface=state.focus===3||state.focus===4||state.focus===PLUTO;
      const limit=state.focus===0||state.focus===4?1/16:
        state.focus===3?1/earthZoomLimit(state.profile,zoom,goalZoom):state.focus===BELT?.36:1/8;
      const minZoom=compareRock&&!state.rockDetail?.36*rock.km/bodies[4].km:state.satelliteView?.38/range:limit;
      const maxZoom=pose.exitZoom||Math.max(4,range*1.55);
      if(state.focus!==BELT&&!state.satelliteView&&factor<1){
        const b=bodyAt(state.focus);
        const ratio=Math.hypot(x-b.screen.x,y-b.screen.y)/b.px;
        if(ratio>1){
          x=b.screen.x;y=b.screen.y;
        }else if(surface)protectLimb(b,x,y);
      }
      zoomX=x/width;zoomY=y/height;
      if(goalZoom*factor>maxZoom)pendingOut=Math.log(goalZoom*factor/maxZoom);
      goalZoom=clamp(goalZoom*factor,minZoom,maxZoom);
    }
    dirty=true;
  }
  function protectLimb(b,x,y){
    // Switch to an optical lens before the chosen terrain goes over the horizon.
    const ratio=Math.hypot(x-b.screen.x,y-b.screen.y)/b.px;
    if(!camera.isPerspectiveCamera||pose.lens!==1||ratio<=.35||ratio>1)return;
    const d=b.depth/b.rad,s=Math.max(.00001,d*d-1),q=ratio*ratio/s;
    const z=Math.max(.01,(q*d+Math.sqrt(1-ratio*ratio))/(1+q)-.02);
    standOff=Math.max(standOff,Math.min(zoom,zoom*Math.sqrt((1/(z*z)-1)/s)));
  }
  function zoomOutToSpace(factor,u,v){
    beginTrip();
    updateLocations();cameraPose(0);
    trip.wheel(factor,false,u,v);
    if(trip.current.flight)trip.current.free.look=trip.current.flight==='look';
  }
  function pan(dx,dy){
    if(!pose)return;
    if(state.cosmic){trip.drag(dx,dy,width,height,true);dirty=true;return}
    if(rings.active){rings.drag(dx,dy,width,height,true);dirty=true;return}
    if(state.focus<0){
      unlock(state.roaming);
      nav.pan(dx,dy,focal);
    }else{
      releasePreset();
      shiftX+=dx/width;shiftY+=dy/height;
    }
    motionUntil=performance.now()+150;
    dirty=true;
  }
  function separation(){
    const [a,b]=pointers.values();
    return Math.hypot(a.x-b.x,a.y-b.y);
  }
  const stage=document.querySelector('#stage');
  stage.addEventListener('contextmenu',ev=>ev.preventDefault());
  stage.addEventListener('pointerdown',ev=>{
    const panning=ev.button===2||ev.button===1||ev.shiftKey;
    const starTouch=state.cosmic&&ev.pointerType==='touch'&&ev.target.closest('[data-pin=star0] button:enabled');
    if((ev.button!==0&&!panning)||(ev.target!==canvas&&!panning&&!starTouch))return;
    if(panning)ev.preventDefault();
    const {pointerId:id,clientX:x,clientY:y}=ev;
    pointers.set(id,{x,y});
    canvas.setPointerCapture(id);
    if(pointers.size===1)press={x,y,drag:false,panning,starTouch:!!starTouch};
    else{if(pointers.size===2)views.record('touch');press=null;pinch=separation()}
    state.hover=-1;
    canvas.classList.remove('hover');
  },true);
  canvas.addEventListener('pointermove',ev=>{
    const {pointerId:id,clientX:x,clientY:y}=ev;
    const p=pointers.get(id);
    if(!p){
      if(state.cosmic&&ev.pointerType!=='touch')canvas.classList.toggle('hover',!!tripUI.hitProxima(x,y,false));
      if(!state.cosmic&&ev.pointerType!=='touch'){
        state.hover=labels.pick(x,y);
        canvas.classList.toggle('hover',state.hover>=0);
      }
      return;
    }
    const dx=x-p.x,dy=y-p.y;
    p.x=x;p.y=y;
    if(pointers.size>=2){
      const [a,b]=pointers.values(),dist=separation();
      if(pointers.size===2&&pinch>0&&dist>0){
        const x=(a.x+b.x)*.5,y=(a.y+b.y)*.5;
        // Pointer events arrive one finger at a time. Pick the band under
        // the previous midpoint before that first half-pan moves the globe.
        if(state.cosmic){
          changeZoom(pinch/dist,x-dx*.5,y-dy*.5);
          if(!proxima.active)trip.drag(dx*.5,dy*.5,width,height,true);
        }else if(!state.cosmic&&!flight&&!state.roaming&&(state.focus===6||state.focus<0)&&
           (rings.active||pinch<dist&&rings.depthAt(camera,(x-dx*.5)/width,(y-dy*.5)/height)>0)){
          changeZoom(pinch/dist,x-dx*.5,y-dy*.5);
          pan(dx*.5,dy*.5);
        }else{
          pan(dx*.5,dy*.5);
          changeZoom(pinch/dist,x,y);
        }
      }
      pinch=dist;return;
    }
    if(!press)return;
    if(!press.drag&&Math.hypot(x-press.x,y-press.y)<4)return;
    const first=!press.drag;
    if(first){
      press.drag=true;
      outbound=false;
      views.record('drag');
      if(!state.cosmic)releasePreset();
      if(!rings.active&&state.flightView&&!state.roaming&&!press.panning){
        press.body=nearbyWorld(press.x,press.y);
        nav.orbitAround(press.body);
      }
      canvas.classList.add(press.panning?'panning':'dragging');
    }
    const mx=first?x-press.x:dx,my=first?y-press.y:dy;
    if(state.cosmic){trip.drag(mx,my,width,height,press.panning);dirty=true;return}
    if(rings.active){rings.drag(mx,my,width,height,press.panning);dirty=true;return}
    if(press.panning){pan(mx,my);return}
    let speed=(state.roaming?1.24:3.9)/Math.max(320,Math.min(width,height));
    if(state.flightView)speed/=freeLens;
    if(press.body||(state.focus>=0&&state.focus!==BELT&&!state.satelliteView&&zoom<.85)){
      const b=press.body||bodyAt(state.focus);
      const screenScale=camera===comparison?b.px:focal*b.rad/Math.max(.00000001,b.depth-b.rad);
      speed=Math.min(speed,1.25/screenScale);
    }
    pendingYaw-=mx*speed;
    pendingPitch=clamp(pitch+pendingPitch+my*speed*(state.roaming?-1:1),-1.55,1.55)-pitch;
    dirty=true;
  });
  function release(ev){
    const id=ev.pointerId;
    if(!pointers.has(id))return;
    if(press?.drag||pointers.size>1)motionUntil=performance.now()+150;
    pointers.delete(id);
    const clicked=!state.cosmic&&press&&!press.drag&&!press.panning&&ev.type==='pointerup';
    if(state.cosmic&&press&&!press.drag&&!press.panning&&ev.type==='pointerup'&&
        (press.starTouch||tripUI.hitProxima(ev.clientX,ev.clientY,ev.pointerType!=='mouse')))openProxima(true);
    if(clicked&&state.focus>=3&&state.focus<=8&&!flight&&!rings.active){
      const x=ev.clientX,y=ev.clientY,m=moons.pick(state.focus,x,y,ev.pointerType==='touch');
      if(m)visit(m.id);
      else if(state.focus===3)weather.select(x,y,camera,width,height);
    }
    if(clicked&&(state.focus<0||state.focus===BELT)){
      const touch=ev.pointerType!=='mouse';
      const i=labels.pick(ev.clientX,ev.clientY,touch);
      if(i>=0)visit(i);
      else{
        const picked=belt.pick(ev.clientX,ev.clientY,touch?8:4);
        if(picked)visit(BELT,false,picked);
      }
    }
    press=null;
    if(pointers.size>=2)pinch=separation();
    if(!pointers.size)canvas.classList.remove('dragging','panning');
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,release);
  canvas.addEventListener('pointerleave',()=>{state.hover=-1});
  window.addEventListener('blur',()=>{
    pointers.clear();press=null;nav.stop();trip.stop();
    canvas.classList.remove('dragging','panning');
  });
  const tripControls=document.querySelector('#tripControls');
  function handleWheel(ev){
    const fromTripControls=ev.currentTarget===tripControls;
    if(fromTripControls&&proxima.active)return;
    ev.preventDefault();
    const unit=ev.deltaMode===1?16:ev.deltaMode===2?height:1;
    const local=fromTripControls&&!state.cosmic;
    changeZoom(Math.exp(clamp(ev.deltaY*unit*.00124,-.42,.42)),local?width*.5:ev.clientX,local?height*.48:ev.clientY,ev.target,fromTripControls);
  }
  for(const region of [stage,tripControls])region.addEventListener('wheel',handleWheel,{passive:false,capture:true});
  canvas.addEventListener('dblclick',ev=>{
    if(!state.cosmic||proxima.active)return;
    const {clientX:x,clientY:y}=ev;
    views.record();
    trip.hold();
    trip.anchor(x/width,y/height,cosmicHit(x,y));
    dirty=true;
  });
  canvas.addEventListener('webglcontextrestored',()=>{dirty=true});
  let last=0,previous='',wasMoving=false;
  let manualStep=false;
  document.addEventListener('visibilitychange',()=>{last=0;dirty=true});
  function frame(now){
    if(manualStep)return;
    const dt=last?Math.min(.12,(now-last)/1000):0;
    last=now;
    tourVisibilityAt(state.cosmic&&trip.touring&&!proxima.active,now);
    if(proxima.active){
      if(state.playing){
        timeline.advance();
        if(!state.playing)ui.play(false);
        state.seconds+=dt;
      }
      const refresh=dirty;dirty=false;
      proxima.frame(now,dt,refresh);
      requestAnimationFrame(frame);
      return;
    }
    // Merge input deltas once per animation frame. A short, time-based
    // response smooths uneven pointer delivery without losing any travel.
    if(pendingYaw||pendingPitch){
      const remaining=Math.max(Math.abs(pendingYaw),Math.abs(pendingPitch));
      const gain=remaining<.00008?1:1-Math.exp(-70*(dt||1/60));
      yaw+=pendingYaw*gain;pitch+=pendingPitch*gain;
      pendingYaw*=1-gain;pendingPitch*=1-gain;
      dirty=true;
    }
    director.tick(dt);
    advanceOutbound(dt);
    // Consume the remainder only after the previous scale has been drawn.
    if(pendingOut>0&&!state.cosmic&&!flight&&!rings.active&&!director.space&&pose&&zoom===goalZoom){
      const factor=Math.exp(pendingOut);
      pendingOut=0;
      if(factor>1+1e-8)changeZoom(factor,zoomX*width,zoomY*height,null,false,true);
    }
    if(trip.moving){
      dirty=true;
      if(trip.advance(dt))returnFromZoom();
    }
    const navigating=trip.moving||rings.moving||nav.moving()||freeLens!==desiredLens;
    if(navigating)dirty=true;
    // Set up the first visible frame of the Orion short link at the actual
    // playback resolution, before the loader uncovers the WebGL canvas.
    const enteringArms=firstFrame&&state.cosmic&&orionPreview;
    const moving=!!(enteringArms||press?.drag||pointers.size>1||now<motionUntil||pendingYaw||pendingPitch||zoom!==goalZoom||flight||fade.active||navigating||
      state.cosmic&&state.playing&&pose?.coreRadii<3400);
    const activeSun=objects[0].group.visible&&!state.photosphere?objects[0].px:0;
    const localPlayback=!state.cosmic&&!director.space;
    const betweenPasses=trip.touring&&pose?.passLight&&pose.level<1&&!pose.flyby&&
      (!objects[3].group.visible||objects[3].px<210);
    if(quality.update(enteringArms?0:dt,moving,state.playing,activeSun,localPlayback,!!flight,betweenPasses)||wasMoving!==moving)dirty=true;
    wasMoving=moving;
    // The galactic year cannot be resolved at the simulation's time steps.
    // Keep the clock live without redrawing a stationary volume every tick.
    const deep=state.cosmic&&(trip.current.level>2.52||trip.current.free?.deep);
    if(state.playing){
      const previousDay=state.days;
      timeline.advance();
      if(state.galactic&&state.focus===-1)travelled+=(state.days-previousDay)*journey.speed;
      if(!state.playing)ui.play(false);
      state.seconds+=dt;
      if(deep&&pose?.coreRadii>=3400)ui.updateDate();else dirty=true;
    }
    const signature=[deep?'deep':state.days,state.hover,state.names,state.orbits,state.localOrbits,state.focus,state.scale,state.rate,state.playing].join('|');
    if(dirty||flight||fade.active||zoom!==goalZoom||signature!==previous){
      dirty=false;draw(dt,moving);previous=signature;
    }
    requestAnimationFrame(frame);
  }
  // Optional deep links frame the same active region from above or at
  // the limb. Resolve the longitude once, then leave the camera free.
  function showSun(detail){
    const rim=detail==='prominence';
    state.photosphere=detail==='spots'||(!rim&&params.get('layer')==='photosphere');
    goTo(0);
    if(!rim&&detail!=='spots')return;
    const sun=objects[0],[u,v]=solarRegions[0];
    const lon=TAU*(u+sun.angle+spinPhase(sun,state.days-modelEpoch)),lat=(v-.5)*Math.PI;
    const radial=(a,h)=>new T.Vector3(-Math.cos(a),Math.tan(h),Math.sin(a)).normalize().applyQuaternion(sun.group.quaternion);
    const eye=rim?radial(lon-1.07,.102):radial(lon+.024,lat);
    yaw=Math.atan2(eye.x,eye.z);pitch=Math.asin(eye.y);
    zoom=goalZoom=rim?1/5.5:1/10;
    if(rim){
      cameraPose(0);
      const point=radial(lon,lat).multiplyScalar(1.105*sun.rad).add(sun.pos).project(camera);
      shiftX=pose.x-(1+point.x)*.5;
      shiftY=pose.y-(1-point.y)*.5;
    }
  }
  // Compile the close-up materials with the overview, before the first flight.
  renderer.compile(scene,camera);
  // Optional, repeatable city previews. Keep the root URL heliocentric.
  const params=new URLSearchParams(location.search),city=params.get('earth');
  const orionPreview=params.get('explore')==='orion';
  const tripPreviews={orion:5,group:7,virgo:8,needle:8.425,laniakea:9,web:10,universe:11};
  if(params.get('sky')==='center'){yaw=compact?-2.97:-2.79;pitch=compact?.49:.29}
  const instant=previewDays(params.get('at')||'');
  if(!city&&!params.has('moon')){
    if(instant){state.zone=instant.zone;ui.seek(instant.days)}
    else ui.syncNow();
    const view=params.get('view');
    if(view==='pair'||view==='planets'){
      state.scale=2;state.compression=1;
      document.querySelector('#compression').value='1';
      ui.syncScale();ui.updateDistance();
    }
    updateLocations();
    const tour=params.get('explore'),starVisit=tour==='proxima'||view==='proxima';
    const stop=starVisit?4:view==='cmb'?lastStop:view==='needle'?8:stages.findIndex(([key])=>key===view);
    const companion=localGroup.find(g=>g.id===view);
    const startTrip=!starVisit&&(['sun','stars'].includes(tour)||Object.hasOwn(tripPreviews,tour));
    if(view==='blackhole'||tour==='blackhole')openCore();
    else if(view==='cosmos'||tour==='cosmos')openCosmos(tour==='cosmos',false);
    else if(tour==='galaxy'){goTo(3);launch='tour'}
    else if(startTrip||stop>=1||companion){
      goTo(tour==='sun'||tour==='stars'?0:3);
      cameraPose(0);
      beginTrip(tour==='sun'||tour==='stars'||stop>=1);
      if(startTrip){
        trip.current.x=.5;trip.current.y=.47;
        if(Object.hasOwn(tripPreviews,tour)){
          trip.seek(tripPreviews[tour],true);
          if(tour==='needle')trip.current.needlePass=true;
        }
        else{
          if(tour==='stars')trip.seek(2.92,true);
          trip.toggle();
        }
      }
      else if(companion)trip.focusGalaxy(companion);
      else trip.seek(stop,true);
    }
    else if(view==='sun')showSun(params.get('detail'));
    else if(view==='earth')goTo(3);
    else if(bodies.some(b=>b.en.toLowerCase()===view)){
      const i=bodies.findIndex(b=>b.en.toLowerCase()===view);
      goTo(i);
      if(i===5&&params.get('detail')==='shadows'){
        zoom=goalZoom=1/2.45;
        shiftY=compact?-.04:-.074;
      }
      if(params.get('detail')==='clouds')zoom=goalZoom=.51;
    }
    else if(view==='pair'){
      state.satelliteView=state.localOrbits=true;
      goTo(3,true);
    }else if(view==='moon'){
      state.moonView='near';goTo(MOON,true);
    }
    ui.updateDate();
  }
  const locationPreset=new Map([['shanghai',shanghai],['beijing',[116.39,39.91]],['guangzhou',[113.32,23.11]]]).get(city);
  const lunarPreset=params.get('moon');
  const satellite=moons.list.find(m=>m.en.toLowerCase()===lunarPreset?.toLowerCase()&&m.id>MOON);
  const previewDay=Math.floor(state.days+.5)-.5;
  if(!locationPreset&&satellite){
    if(instant){state.zone=instant.zone;ui.seek(instant.days)}else ui.syncNow();
    state.moonView=['parent','far','backlit'].includes(params.get('look'))?params.get('look'):'sun';
    state.titanSurface=satellite.en==='Titan'&&params.get('layer')==='surface';
    goTo(satellite.id,true);ui.updateDate();
  }
  else if(!locationPreset&&lunarPreset){
    draw(0,false,true);pose=null;
    goTo(MOON);ui.seek(state.days);
    if(lunarPreset==='copernicus'){
      const a=Math.PI/2-20.08*RAD,e=9.62*RAD;
      const point=new T.Vector3(Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e));
      // Select a lit date for this optional bookmark only.
      for(let k=0;k<120;k++){
        timeline.seek(previewDay+k*.25);updateLocations();
        const light=moons.moon.u.sunward.value;
        if(light.dot(point)>.62&&light.dot(point)<.84)break;
      }
      yaw=a;pitch=e;zoom=goalZoom=1/48;state.manualAim=true;ui.updateStudy();
    }
  }
  if(locationPreset){
    draw(0,false,true);pose=null;
    const b=objects[3],u=locationPreset[0]/360+.5;
    const sun=b.pos.clone().negate().applyQuaternion(b.group.quaternion.clone().invert());
    const noon=Math.atan2(sun.z,-sun.x)/TAU;
    const night=params.get('night')==='1';
    const atMidnight=b.angle+spinPhase(b,previewDay-modelEpoch);
    ui.seek(previewDay+T.MathUtils.euclideanModulo(noon+(night?.5:0)-u-atMidnight,1)*b.day);
    updateLocations();
    state.daySide=!night;state.night=night;
    goTo(3,true);
    const dir=cityDirection(b,state.days,locationPreset);
    yaw=Math.atan2(dir.x,dir.z)-Math.atan2(-b.pos.x,-b.pos.z);
    pitch=Math.asin(dir.y);
    zoom=goalZoom=night?1/16:1/Math.min(768,earthZoomLimit(state.profile,zoom,goalZoom));
  }
  // Open the regular ring zoom at a resolvable point of the B ring.
  // Reverse scrolling follows exactly the same path as a manual approach.
  if(state.focus===6&&['rings','ice'].includes(params.get('detail'))){
    draw(0,false,true);
    const saturn=objects[6],eye=saturn.u.eye.value.clone().setY(0).normalize();
    const point=new T.Vector3(eye.z,0,-eye.x).multiplyScalar(1.74).addScaledVector(eye,.34);
    saturn.group.localToWorld(point).project(camera);
    if(rings.wheel(.001,(1+point.x)/2,(1-point.y)/2,camera,focal,width,height)){
      const snap=rings.snapshot();
      snap.level=params.get('detail')==='ice'?snap.limit:Math.min(1.58,snap.limit);
      rings.restore(snap);
    }
  }
  if(params.get('record')==='1'){
    const gl=renderer.getContext();
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const raf=()=>new Promise(r=>requestAnimationFrame(r));
    window.__record={
      stages:stages.map(([key,name])=>({key,name})),
      info:()=>({
        renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),
        bufW:gl.drawingBufferWidth,bufH:gl.drawingBufferHeight,
        cssW:width,cssH:height,dpr:dpr.value,quality:state.profile.id
      }),
      async prepare({from=0,cosmos=true,pace=1,quiet=true}={}){
        // Wait for initial render and loader dismissal before taking control.
        for(let i=0;i<240&&firstFrame;i++)await wait(50);
        quality.resize(width,height,state.profile);
        if(!state.cosmic){
          pose=flight=null;
          if(cosmos&&from===0){
            openCosmos(false,false);
          }else{
            goTo(3,true);
            flight=null;
            updateLocations();cameraPose(0);
            draw(0,false);
            beginTrip(from>0,from===0);
          }
        }
        // Prime every cosmic layer (Milky Way, optical galaxy atlas, cosmic
        // web, WMAP CMB, and solar-system detail textures) before frame 0.
        const savedTrip=trip.snapshot();
        for(const stop of [0,.35,.9,2.2,4.5,6,8,9.5,11.8]){
          trip.seek(Math.max(stop,trip.current.start),true);
          draw(0,false);
          await raf();
        }
        for(let i=0;i<400;i++){
          trip.seek(11.8,true);
          draw(0,false);
          const ready=galaxy.ready&&(galaxy.fieldReady||galaxy.fieldMissing)&&
            (galaxy.webReady||galaxy.webMissing)&&(galaxy.horizon.ready||galaxy.horizon.failed);
          if(ready&&i>15)break;
          await wait(50);
        }
        // Restore exact initial departure geometry (Shanghai Cosmos start or Earth).
        trip.restore(savedTrip);
        if(from>0)trip.seek(from,true);
        // Settle high-res local surface tiles (Shanghai Yangtze estuary / Earth)
        // so all 44 ultra tiles finish decoding, uploading and fading in.
        const settleCount=cosmos&&from===0?45:18;
        for(let i=0;i<settleCount;i++){draw(.05,false);await wait(60)}
        manualStep=true;
        last=0;
        while(trip.pace!==pace)trip.cyclePace();
        if(!trip.playing)trip.toggle();
        document.body.classList.toggle('tripQuiet',!!quiet);
        quality.update(0,false,false,0,false,false,false);
        draw(0,false);
        gl.finish();
        return this.status();
      },
      status(){
        return {
          playing:trip.playing,moving:trip.moving,
          level:trip.current?.level??0,stage:pose?.stage??0,
          title:document.querySelector('#tripTitle strong')?.textContent||'',
          width:document.querySelector('#tripWidth')?.textContent||'',
          bufW:gl.drawingBufferWidth,bufH:gl.drawingBufferHeight,dpr:dpr.value
        };
      },
      step(dt,{hold=false,quiet=true}={}){
        document.body.classList.toggle('tripQuiet',!!quiet);
        state.days+=dt/86400;
        state.seconds+=dt;
        if(!hold&&trip.moving&&trip.advance(dt))returnFromZoom();
        quality.update(0,false,false,0,false,false,false);
        draw(hold?0:dt,!hold);
        gl.finish();
        return this.status();
      }
    };
  }
  requestAnimationFrame(frame);
}

run().catch(error=>{
  console.error(error);
  document.querySelector('#loading span').textContent='无法载入三维场景，请在支持 WebGL 2 的浏览器中开启硬件加速后重新打开。';
});
