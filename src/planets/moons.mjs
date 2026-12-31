import {lunarVS,lunarFS} from '../shaders/lunar.mjs';
import * as T from 'three';
import {pointAt,AU_KM} from '../astronomy/orbits.mjs';
import {satellites,satelliteOrbit,satelliteDimensions} from '../astronomy/satellites.mjs';
import {MOON} from '../astronomy/bodies.mjs';
import {lunarFrame} from '../astronomy/frames.mjs';
import {uniforms} from './surface.mjs';
import {makePath} from './space.mjs';
import {craterSlopes,satelliteEffects} from './satellite-effects.mjs';

const sphere=new T.SphereGeometry(1,48,32);
const moonSphere=new T.SphereGeometry(1,104,72);
let detailSphere;
function shape(name){
  if(name==='Moon')return moonSphere;
  const ratio={Phobos:[1.21, .84,1.02],Deimos:[1.21,.83,.97],Proteus:[1.055,.97,.995]}[name];
  if(!ratio)return sphere;
  const rock=sphere.clone(),a=rock.getAttribute('position');
  const v=new T.Vector3();
  for(let i=0;i<a.count;i++){
    v.fromBufferAttribute(a,i);
    const {x,y,z}=v;
    let r=1+.05*Math.sin(4*x+3*z)*Math.cos(y*6)+.028*Math.cos(8*z-5*y)+.014*Math.sin(16*(x+y));
    if(name==='Phobos')r-=.17*Math.exp(-18*((x-.58)**2+(y-.2)**2+(z-.79)**2));
    a.setXYZ(i,x*r*ratio[0],y*r*ratio[1],z*r*ratio[2]);
  }
  rock.computeVertexNormals();
  return rock;
}

const Y=new T.Vector3(0,1,0);
const vec=new T.Vector3(),inv=new T.Quaternion(),matrix=new T.Matrix4();
const north=new T.Vector3(),across=new T.Vector3(),face=new T.Vector3();
const radial=new T.Vector3(),sun=new T.Vector3(),offset=new T.Vector3();
const types={Moon:1,Titan:2,Io:3,Proteus:4,Iapetus:5,Triton:6};
const terrain={Tethys:1,Dione:1,Mimas:1,Europa:2,Enceladus:3};
export function makeMoons(system,planets,textures,resolution,visit){
  const root=document.querySelector('#labels');
  const parentLabel=document.createElement('span');
  parentLabel.className='sat-tag';
  parentLabel.hidden=true;
  const solarBearing=document.createElement('div');
  solarBearing.id='solarBearing';
  solarBearing.hidden=true;
  solarBearing.innerHTML='<i></i><span>太阳方向</span>';
  const locator=document.createElement('i');
  locator.hidden=true;locator.className='sat-locator';
  root.append(parentLabel,solarBearing,locator);
  const moons=satellites.map((data,index)=>{
    const u=uniforms({surfaceMap:data.en==='Moon'?textures.lunar:textures.granules,
      relief:textures.lunar_slope,grain:textures.granules,kind:types[data.en]||0,
      sunSize:0,distanceR:0,radiusR:0,pixels:0,eye:new T.Vector3(),sunward:new T.Vector3(),parentDir:new T.Vector3(),
      parentPole:new T.Vector3(),stretch:1/(planets[data.parent].flat||1)-1,
      tint:new T.Color(data.tint).convertLinearToSRGB()});
    const lunar=data.en==='Moon';
    if(!lunar){
      Object.assign(u,uniforms({inspect:false,titanSurface:false,clockSec:0,cells:textures.convection,
        geology:terrain[data.en]||0,planetLight:new T.Vector3(),craters:null}));
      textures.link({cells:u.cells});
    }
    if(data.parent===6)u.parentRings={value:textures.saturn_ring_alpha};
    if(lunar)Object.assign(u,uniforms({craters:null,passLight:0,surfaceEnabled:false,surfaceTable:null,surfaceLayers:null,
      onlineEnabled:false,onlineTable:null}));
    const mesh=new T.Mesh(shape(data.en),new T.ShaderMaterial({uniforms:u,vertexShader:lunarVS,fragmentShader:lunarFS,
      defines:lunar?{LUNAR_GLOBE:1}:data.parent===6?{SATURN_MOON:1}:{}}));
    system.add(mesh);
    const track=makePath(system,data.tint,resolution);
    track.mesh.visible=mesh.visible=false;
    const label=document.createElement('button');
    label.type='button';label.dataset.moon=data.en.toLowerCase();
    label.setAttribute('aria-label','近看'+data.name);
    label.onclick=()=>{label.blur();visit(MOON+index)};
    const leader=document.createElement('i');
    leader.className='sat-line';leader.hidden=true;
    leader.style.setProperty('--moon-color',data.tint);
    label.hidden=true;label.className='sat-tag';
    const period=data.period<1?+(data.period*24).toFixed(2)+' 小时':+data.period.toFixed(2)+' 天';
    label.innerHTML=`<span>${data.name}</span><small>${data.en} · ${period}</small>`;
    label.style.setProperty('--moon-color',data.tint);
    root.append(leader,label);
    // Only the Moon uses the slope map. The other moons have a separate
    // surface binding, so the shared grain map must never overwrite it.
    textures.link(lunar?u:data.parent===6?{grain:u.grain,parentRings:u.parentRings}:{grain:u.grain});
    const textureKey=data.en==='Moon'?'lunar':textures.moon(data.en,u.surfaceMap);
    return {...data,id:MOON+index,equator:data.km,group:mesh,pos:mesh.position,screen:new T.Vector3(),u,track,label,leader,textureKey,
      update(camera,elapsedDays,seconds,photosphere,rate,dpr){
        if(lunar||!['Phobos','Deimos','Proteus'].includes(data.en))
          mesh.geometry=this.px>(lunar&&u.passLight.value?235:680)?(detailSphere??=new T.SphereGeometry(1,320,192)):lunar||this.px>58?moonSphere:sphere;
        mesh.scale.setScalar(this.rad);
        inv.copy(mesh.quaternion).invert();
        if(camera.isOrthographicCamera)u.eye.value.set(0,0,1).applyQuaternion(camera.quaternion).applyQuaternion(inv).multiplyScalar(1e5);
        else u.eye.value.copy(camera.position).sub(system.position).sub(this.pos).applyQuaternion(inv).multiplyScalar(1/this.rad);
        u.pixels.value=this.px;
        if(this.px>(lunar?900:20)&&!u.craters.value)u.craters.value=craterSlopes();
        if(!lunar)satelliteEffects(this,dpr);
      }
    };
  });
  function outerRadius(i,scale){
    let extent=1;
    for(const m of moons)if(m.parent===i){
      const a=satelliteDimensions(m,planets[i],scale);
      extent=Math.max(extent,a.axis*(1+m.e)+a.radius*1.25);
    }
    return extent;
  }
  function vantage(i){
    const b=planets[i];
    north.copy(Y);
    if(i!==3)north.applyQuaternion(b.group.quaternion);
    if(north.y<0)north.negate();
    const day=vec.copy(b.pos).normalize().negate();
    day.addScaledVector(north,-north.dot(day)).normalize().applyAxisAngle(north,.83);
    day.multiplyScalar(.59).addScaledVector(north,.808).normalize();
    return {yaw:Math.atan2(day.x,day.z),pitch:Math.asin(day.y)};
  }
  const earthPair=new T.Vector3();
  function earthPitch(days,yaw,scale){
    const b=planets[3];
    const a=yaw+Math.atan2(-b.pos.x,-b.pos.z);
    const moon=moons[0],orbit=satelliteOrbit(moon,days);
    const r=radial.fromArray(pointAt(orbit,1));
    const axis=satelliteDimensions(moon,b,scale).axis*(orbit.axisKm??moon.axisKm)/moon.axisKm;
    const separation=r.length()*axis;
    r.normalize();
    // Lift a new Earth view above the orbit at conjunction, without moving
    // the Moon or preventing later occultations when the viewer drags.
    for(const e of [.17,.32,.48,.64,.78,.88]){
      vec.set(Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e));
      if(Math.abs(vec.dot(r))<.75||e===.88){
        // Reserve space for both limbs at selection, not on every drag.
        inv.setFromEuler(new T.Euler(-e,a,0,'YXZ')).invert();
        r.applyQuaternion(inv);
        earthPair.set(r.x,-r.y,r.z).multiplyScalar(separation);
        return e;
      }
    }
    return .88;
  }

  function daySide(days,scale,screen,focal,frame){
    // Check the Moon's projected disk against the daylight view and the
    // weather panel. Only the initial camera moves, never the Moon.
    const b=planets[3],az=Math.atan2(-b.pos.x,-b.pos.z);
    const moon=moons[0],dimensions=satelliteDimensions(moon,b,scale);
    const r=radial.fromArray(pointAt(satelliteOrbit(moon,days),dimensions.axis));
    const dist=Math.hypot(1,focal/frame.radius);
    const panelRight=Math.min(screen.x*.05+320,Math.max(screen.x*.26,screen.x*.05+256));
    let best,score=Infinity;
    for(const yaw of [-.29,.29,-.46,.46,-.64,.64,-.82,.82])for(const pitch of [.17,.34,-.22,.57]){
      const a=az+yaw,x=r.x*Math.cos(a)-r.z*Math.sin(a),z=r.x*Math.sin(a)+r.z*Math.cos(a);
      const y=r.y*Math.cos(pitch)-z*Math.sin(pitch),depth=r.y*Math.sin(pitch)+z*Math.cos(pitch);
      const k=focal/(scale===1?dist:dist-depth),radius=dimensions.radius*k;
      const left=screen.x*frame.nx+x*k-radius,top=screen.y*frame.ny-y*k-radius;
      let cost=yaw*yaw+pitch*pitch*1.8;
      if(depth>0&&Math.hypot(x,y)*k<frame.radius+radius+8)cost+=12;
      if(frame.nx>.5&&left<panelRight+12&&left+radius*2>0&&top<screen.y*.8)cost+=3;
      if(left+2*radius>screen.x-12||top<60||top+2*radius>screen.y*.84)cost+=.4;
      if(cost<score){score=cost;best={yaw,pitch}}
    }
    return best;
  }

  let lastLayout=-Infinity;
  // In free flight the camera can approach a moon with its parent behind
  // the lens. Solve positions before navigation, including off-screen moons.
  function locate(m,primary,state){
    const orbit=m.orbit=satelliteOrbit(m,state.days);
    const dimensions=satelliteDimensions(m,primary,state.uniformTrip?2:state.scale);
    const physicalAxis=orbit.axisKm??m.axisKm;
    // A close-up uses physical moon/primary proportions, even if it was
    // entered from the map where satellites are enlarged and pulled in.
    const blend=state.physical||state.accurate||state.uniformTrip?1:
      moons[state.focus-MOON]?.parent===m.parent?state.moonBlend:0;
    m.axis=primary.rad*T.MathUtils.lerp(dimensions.axis*physicalAxis/m.axisKm,physicalAxis/primary.equator,blend);
    m.rad=primary.rad*T.MathUtils.lerp(dimensions.radius,m.km/primary.equator,blend);
    radial.fromArray(pointAt(orbit,1));
    const plane=m.track.mesh;
    plane.position.copy(primary.pos);
    if(m.parent===3)lunarFrame(state.days,m.group.quaternion);
    if(m.parent!==3){
      plane.quaternion.copy(primary.group.quaternion);
      radial.applyQuaternion(plane.quaternion);
    }
    m.pos.copy(primary.pos).addScaledVector(radial,m.axis);
  }
  function locateAll(state){
    for(const m of moons)locate(m,planets[m.parent],state);
  }
  // Lunar libration changes the direction of Earth in the texture frame.
  function orient(m,primary){
    const {orbit,axis}=m;
    radial.subVectors(m.pos,primary.pos).multiplyScalar(1/axis);
    north.fromArray(orbit.p).cross(across.fromArray(orbit.q)).normalize();
    if(m.parent!==3)north.applyQuaternion(m.track.mesh.quaternion);
    face.copy(radial).normalize().negate();
    across.crossVectors(face,north).normalize();
    if(m.parent!==3)m.group.quaternion.setFromRotationMatrix(matrix.makeBasis(face,north,across));
    m.u.parentDir.value.copy(face).applyQuaternion(inv.copy(m.group.quaternion).invert());
    m.u.parentPole.value.copy(Y).applyQuaternion(primary.group.quaternion).applyQuaternion(inv);
    offset.copy(radial).multiplyScalar((orbit.axisKm??m.axisKm)/primary.equator);
    const distance=primary.orbit.distanceAU*AU_KM;
    sun.copy(primary.pos).normalize().negate();
    m.u.sunward.value.copy(sun).multiplyScalar(distance).addScaledVector(offset,-primary.equator)
      .normalize().applyQuaternion(inv);
    return distance;
  }
  function prepareMoon(state,m=moons[0]){
    locate(m,planets[m.parent],state);
    orient(m,planets[m.parent]);
  }
  function pick(parent,x,y,touch=false,node=null){
    let hit=null,best=Infinity;
    const label=node?.closest('button[data-moon]');
    for(const m of moons){
      if((parent!=null?m.parent!==parent:m.px<1)||m.depth<=m.rad)continue;
      // In the true-distance view a visible marker may represent a body
      // smaller than the mesh culling threshold. Its label is still live.
      if(label===m.label&&m.showLabel)return m;
      if(!m.group.visible&&!m.showLabel)continue;
      const d=Math.hypot(m.screen.x-x,m.screen.y-y);
      if(d>Math.max(m.px,touch?14:6))continue;
      const p=planets[m.parent];
      if(m.depth>p.depth&&Math.hypot(x-p.screen.x,y-p.screen.y)<p.px*(p.flat||1))continue;
      const score=d/Math.max(m.px,1);
      if(score<best){hit=m;best=score}
    }
    return hit;
  }
  function update(state,pose,camera,project){
    const current=state.focus;
    const active=pose.isolation>.73;
    const selected=(active||pose.exitZoom&&!pose.planetTransition)&&current>=3&&current<planets.length;
    const subject=moons[current-MOON];
    for(const b of planets){
      b.u.eclipseCount.value=0;
      b.u.moonLight.value.set(0,0,0);
    }
    for(const m of moons){
      const primary=planets[m.parent];
      const inspecting=subject===m;
      const close=subject?.parent===m.parent||(selected&&current===m.parent);
      m.showLine=m.showLabel=false;
      // Approaching a planet in the full scene must not require a UI selection.
      const casting=current<0&&primary.group.visible&&primary.depth>0&&primary.px>24;
      // A moon can still fill the viewport after the primary has left it.
      const nearby=current<0&&(primary.px>30&&!state.cosmic||pose.flyby===primary||
        m.parent===pose.departure&&(m.parent===3||primary.px>.8));
      if(!state.physical&&!close&&!casting&&!nearby&&(active||m.parent!==3)){
        m.track.mesh.visible=m.group.visible=false;continue;
      }
      if(!state.physical&&!inspecting)locate(m,primary,state);
      const {orbit,axis}=m;
      const distance=orient(m,primary);
      const starSize=planets[0].km/distance;
      const projected=offset.dot(sun);
      const radius=m.km/primary.equator;
      // Test possible intersections once per moon. Saturn's ring plane
      // extends beyond the limb and can receive a shadow the globe misses.
      const extent=m.parent===6?2.34:1;
      const u=primary.u;
      u.sunSize.value=starSize;
      u.sunParallax.value=primary.equator/distance;
      // Sum the first directional moment of reflected light. A moon deep
      // inside the parent's shadow cannot illuminate its night hemisphere.
      const d=offset.length(),c=T.MathUtils.clamp(projected/d,-1,1);
      const arc=Math.acos(c),sin=Math.sqrt(Math.max(0,1-c*c));
      const shadow=projected>=0?1:T.MathUtils.smoothstep(d*sin,.94-radius,1+radius);
      const bounce=shadow*Math.sqrt(Math.max(0,(sin-arc*c)/Math.PI))*radius/d;
      vec.copy(offset).applyQuaternion(inv.copy(primary.group.quaternion).invert());
      u.moonLight.value.addScaledVector(vec,Math.min(.058,bounce*6.5)/d);
      if((close||casting||inspecting)&&projected>0&&vec.copy(offset).addScaledVector(sun,-projected).length()<extent+radius+starSize*projected+.005){
        vec.copy(offset).applyQuaternion(inv.copy(primary.group.quaternion).invert());
        u.eclipse.value[u.eclipseCount.value++].set(vec.x,vec.y,vec.z,radius);
      }
      // An unresolved caster still affects the incident sunlight. It needs
      // neither a drawn orbit nor a full satellite texture to cast a shadow.
      if(!state.physical&&!close&&!nearby&&m.parent!==3){
        m.track.mesh.visible=m.group.visible=false;continue;
      }
      m.u.distanceR.value=d;m.u.radiusR.value=radius;m.u.sunSize.value=starSize;
      if(m.u.planetLight){
        // Lambert phase of the parent as seen from this satellite. Use
        // physical separation, including on the compressed display map.
        const phase=(sin+(Math.PI-arc)*c)/Math.PI;
        const strength=Math.min(.36,1.48*Math.sqrt(phase)/d);
        const tint=primary.u.air.value;
        m.u.planetLight.value.set(.42+.58*tint.r,.42+.58*tint.g,.42+.58*tint.b).multiplyScalar(strength);
        m.u.inspect.value=inspecting;
        m.u.clockSec.value=state.seconds;
        m.u.titanSurface.value=inspecting&&!!state.titanSurface;
      }
      const showPath=!pose.hideOrbits&&close&&!subject&&state.localOrbits&&(camera.isOrthographicCamera||axis<pose.dist*.98);
      m.track.update(orbit,axis,showPath?(state.satelliteView?.88:.49)*T.MathUtils.smoothstep(pose.isolation,.73,.99):0,0);
      project(m,m.id);
      // Crossing an orbit in the overview should not upload every satellite
      // of an off-screen planet. A selected system still preloads its moons.
      const passing=nearby&&pose.departure&&m.group.visible&&m.px>1.5;
      if(inspecting||close&&(!subject||m.group.visible&&m.px>2)||passing||pose.isolation<.01&&m.group.visible&&
          (state.physical?m.px>1.5:nearby&&primary.px>72&&m.px>3))textures.want(m.textureKey);
    }
  }
  function layout(state,pose,camera,moving){
    const current=state.focus;
    const target=moons[current-MOON];
    const mark=target&&state.names&&target.onScreen&&target.px<2;
    if(mark){
      locator.style.transform='translate3d('+target.screen.x+'px,'+target.screen.y+'px,0) translate(-50%,-50%)';
      locator.style.opacity=1-T.MathUtils.smoothstep(target.px,1,2);
      locator.style.color=target.tint;
    }
    locator.hidden=!mark;
    let showParent=false;
    const labelSystem=current>=3&&current<planets.length&&state.names&&pose.isolation>.94;
    if(!labelSystem||current!==3||!state.satelliteView)solarBearing.hidden=true;
    if(labelSystem){
      const now=performance.now();
      const reuse=moving&&now-lastLayout<70;
      if(!reuse)lastLayout=now;
      showParent=placeLabels(current,state.satelliteView,reuse,camera,pose.sunDisk);
    }
    if(parentLabel.hidden===showParent)parentLabel.hidden=!showParent;
    for(const m of moons){
      if(m.label.hidden===m.showLabel)m.label.hidden=!m.showLabel;
      if(m.leader.hidden===m.showLine)m.leader.hidden=!m.showLine;
    }
  }

  function sunGuide(b,camera,reserved,top,bottom){
    // Project the physical Earth-to-Sun vector into the current camera plane.
    // A nearly face-on Sun has no useful bearing in that plane.
    vec.copy(b.pos).negate().transformDirection(camera.matrixWorldInverse);
    const length=Math.hypot(vec.x,vec.y);
    if(length<.055||!b.onScreen){solarBearing.hidden=true;return}
    const x=vec.x/length,y=-vec.y/length;
    const start=Math.max(40,b.px+11),end=start+36;
    const cx=b.screen.x+x*(end+28),cy=b.screen.y+y*(end+18);
    const m=moons[0];
    if(cx<30||cx>innerWidth-30||cy<top||cy>bottom||
        (m.onScreen&&Math.hypot(m.screen.x-cx,m.screen.y-cy)<m.px+32)){
      solarBearing.hidden=true;return;
    }
    solarBearing.hidden=false;
    solarBearing.firstElementChild.style.transform='translate('+ (b.screen.x+start*x)+'px,'+(b.screen.y+start*y)+'px) rotate('+Math.atan2(y,x)+'rad)';
    solarBearing.lastElementChild.style.transform='translate('+cx+'px,'+cy+'px) translate(-50%,-50%)';
    reserved.push([cx,cy,29,10],[b.screen.x+(start+18)*x,b.screen.y+(start+18)*y,19,9]);
  }
  function placeLabels(i,fit,reuse,camera,sunDisk){
    const b=planets[i],w=innerWidth,h=innerHeight,compact=w<=700&&h>500;
    const pair=fit&&i===3;
    const extra=pair||fit&&w>950&&h>580;
    const top=h<501?52:77, bottom=h-(compact?258:h<501?55:94);
    const reserved=[];
    if(sunDisk)reserved.push([sunDisk.x,sunDisk.y,sunDisk.z+9,sunDisk.z+9]);
    if(pair)sunGuide(b,camera,reserved,top,bottom);
    if(b.px<28){
      parentLabel.classList.toggle('earthPin',i===3&&b.px<9);
      if(parentLabel.textContent!==b.name)parentLabel.textContent=b.name;
      const y=b.screen.y+Math.max(9,b.px)+14;
      parentLabel.style.transform=`translate(${b.screen.x}px,${y}px) translate(-50%,-50%)`;
      reserved.push([b.screen.x,y,28,12]);
    }
    const group=moons.filter(m=>m.parent===i&&m.onScreen&&m.depth>0);
    for(const m of group){
      const {x,y}=m.screen;
      const X=x-b.screen.x,Y=y-b.screen.y;
      const separation=Math.hypot(X,Y);
      if(separation<b.px*(b.flat||1)-m.px*.25&&m.depth>b.depth)continue;
      const r=Math.max(3,m.px),tiny=m.px<1.55;
      const label=m.label,side=X>=0?1:-1,sign=Y>=0?1:-1;
      if(pair){
        const phase=50*(1+m.u.parentDir.value.dot(m.u.sunward.value));
        const km=Math.round(m.u.distanceR.value*b.equator).toLocaleString('en-US');
        const line=km+' km · '+phase.toFixed(1)+'%';
        if(label.lastElementChild.textContent!==line)label.lastElementChild.textContent=line;
      }
      if(!compact&&x<Math.max(200,w*.27)&&y>h*.23&&y<h*.73)continue;
      let best=reuse&&!label.hidden&&Math.abs(r-m.lastRadius)<2?m.placement:null;
      if(!best)for(const wide of extra?[true,false]:[false]){
        const ww=wide?(pair?57:Math.ceil((m.en.length+10)*2.87)):compact?20:26,hh=wide?18:10;
        const pad=wide?23:8;
        const dx=r+ww+pad,dy=r+hh+pad;
        const options=wide?
          [[dx*side,sign*22],[dx*side,-sign*22],[dx*side,0],[-dx*side,sign*21],[-dx*side,-sign*21]]:
          [[0,r+hh+5],[0,-r-hh-5],[dx*side,0],[-dx*side,0]];
        if(fit)for(const dir of [side,-side]){
          for(const dist of [35,-35,59,-59,0,82,-82]){
            options.push([dir*(dx+30),dist*sign]);
          }
        }
        options.forEach(([a,c],idx)=>{
          const left=x+a-ww,right=x+a+ww,t=y+c-hh,bt=y+c+hh;
          if(left<5||right>w-5||t<top||bt>bottom)return;
          if(!compact&&left<Math.max(211,w*.275)&&bt>h*.17&&t<h*.78)return;
          const touches=(x0,y0,rr)=>Math.hypot(Math.max(0,left-x0,x0-right),Math.max(0,t-y0,y0-bt))<rr;
          if(touches(b.screen.x,b.screen.y,b.px+5))return;
          if(group.some(other=>touches(other.screen.x,other.screen.y,Math.max(3,other.px)+3)))return;
          if(reserved.some(([rx,ry,rw,rh])=>Math.abs(rx-x-a)<rw+ww+4&&Math.abs(ry-y-c)<rh+hh+3))return;
          const score=idx+(idx===m.lastLabel?-1.4:0);
          if(!best||score<best.score)best={a,c,ww,hh,wide,score,idx};
        });
        if(best)break;
      }
      if(!best)continue;
      const {a,c,ww,hh,wide,idx}=best;
      m.placement=best;
      m.lastRadius=r;
      m.lastLabel=idx;
      reserved.push([x+a,y+c,ww,hh]);
      label.style.transform=`translate3d(${Math.round(x+a)}px,${Math.round(y+c)}px,0) translate(-50%,-50%)`;
      label.classList.toggle('wide',wide);
      label.classList.toggle('point',tiny);
      if(tiny){label.style.setProperty('--mx',-a+'px');label.style.setProperty('--my',-c+'px')}
      m.showLabel=true;
      const length=Math.hypot(a,c);
      const width=length*Math.max(0,1-Math.min(ww/Math.abs(a),hh/Math.abs(c)))-r-6;
      if(width>5){
        m.showLine=true;
        m.leader.style.transform=`translate3d(${x}px,${y}px,0) rotate(${Math.atan2(c,a)}rad) translateX(${r+3}px) scaleX(${width})`;
      }
    }
    return b.px<28;
  }
  return {update,layout,locateAll,prepareMoon,pick,list:moons,outerRadius,vantage,earthPitch,earthPair,daySide,moon:moons[0]};
}
