import * as T from 'three';
import {flightAU} from '../astronomy/bodies.mjs';

const clamp=T.MathUtils.clamp;
const flyKeys=['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE'];

// A burst of wheel events can span orders of magnitude. Ease the ratio,
// not the absolute range, and cap the change after a delayed frame.
export function zoomStep(value,goal,dt,rate=14){
  if(value===goal||dt<=0)return value;
  const gap=Math.log(goal/value);
  if(Math.abs(gap)<.00004)return goal;
  const limit=Math.min(.23,8*dt);
  return value*Math.exp(clamp(gap*(1-Math.exp(-dt*rate)),-limit,limit));
}

// Camera positions are relative to the moving solar system. Keep the galaxy
// translation out of all pick rays and keyboard deltas, even at remote dates.
export function navigation(bodies){
  const target=new T.Vector3(),eye=new T.Vector3(),delta=new T.Vector3();
  const right=new T.Vector3(),up=new T.Vector3(),back=new T.Vector3();
  const orientation=new T.Quaternion();
  let base=null;
  const angles=new T.Euler(0,0,0,'YXZ');
  const keys=new Set(),motion=new T.Vector3(),velocity=new T.Vector3();
  const lastPosition=new T.Vector3(),lastOrigin=new T.Vector3();
  const orbitOffset=new T.Vector3(),pivot=new T.Vector3();
  let physical=false,reference=null,obstacles=bodies,maxRange=1600;
  let tracked=null,desired=0,orthographic=false;
  let anchorX=.5,anchorY=.5;
  const view={active:false,free:false,target,dist:1,x:.5,y:.5,roll:0,orientation};

  function basis(){
    right.set(1,0,0).applyQuaternion(orientation);
    up.set(0,1,0).applyQuaternion(orientation);
    back.set(0,0,1).applyQuaternion(orientation);
  }
  function begin(pose,camera,free,localBodies=null){
    if(view.active&&view.free===free)return;
    view.active=true;view.free=free;
    target.copy(pose.target);
    view.x=pose.x;view.y=pose.y;
    view.clearance=view.dist=desired=pose.dist;
    view.roll=pose.roll;
    physical=!!localBodies;
    orthographic=!physical&&!!camera.isOrthographicCamera;
    obstacles=localBodies||bodies;
    maxRange=localBodies?flightAU*300:1600;
    reference=localBodies?pose.body:null;
    if(reference)lastOrigin.copy(reference.pos);
    base=free?camera.quaternion.clone():null;
    orientation.copy(camera.quaternion);basis();
    orbitOffset.set(0,0,0);
    tracked=null;
  }
  function stop(){
    keys.clear();
    velocity.set(0,0,0);
  }
  function settle(){
    desired=view.dist;
    stop();
  }
  function toggleControls(){
    // Keep the eye, pivot and projection. Zero the input deltas against
    // the actual orientation, including roll and views across a pole.
    stop();
    desired=view.dist;
    tracked=null;
    base.copy(orientation);
    orbitOffset.set(0,0,0);
    view.free=!view.free;
  }
  function reset(){
    view.active=view.free=physical=false;
    base=tracked=reference=null;obstacles=bodies;
    stop();
  }
  // Serialize values and stable body IDs, never WebGL objects or input velocity.
  function snapshot(id){
    if(!view.active)return null;
    return {free:view.free,target:target.toArray(),dist:view.dist,x:view.x,y:view.y,roll:view.roll,
      base:base?.toArray()??null,tracked:id(tracked),reference:id(reference)};
  }
  function restore(saved,resolve,localBodies,ortho,yaw,pitch){
    reset();
    if(!saved)return;
    physical=!!localBodies;
    orthographic=ortho;
    obstacles=localBodies||bodies;
    maxRange=physical?flightAU*300:1600;
    view.active=true;view.free=saved.free;
    view.dist=desired=view.clearance=saved.dist;
    view.x=saved.x;view.y=saved.y;view.roll=saved.roll;
    target.fromArray(saved.target);
    base=saved.base?new T.Quaternion().fromArray(saved.base):null;
    orbitOffset.set(0,0,0);
    reference=resolve(saved.reference);tracked=resolve(saved.tracked);
    if(reference)lastOrigin.copy(reference.pos);
    if(tracked)lastPosition.copy(tracked.pos);
    orient(yaw,pitch);
  }
  function orient(yaw,pitch){
    orientation.setFromEuler(angles.set(-pitch,yaw,base?0:view.roll));
    if(base)orientation.premultiply(base);
    basis();
  }
  function orbitAround(body){
    orbitOffset.set(0,0,0);
    if(!body||view.free||orthographic||body.depth<=body.rad)return;
    // Offset the pivot in camera coordinates. Rotating around the actual
    // disk then keeps even an off-centre planet fixed without a camera cut.
    desired=view.dist;
    rebase(body.depth);
    orbitOffset.subVectors(body.pos,target);
    orbitOffset.set(orbitOffset.dot(right),orbitOffset.dot(up),orbitOffset.dot(back));
    if(!physical&&!body.parent){tracked=body;lastPosition.copy(body.pos)}
  }
  // Move the orbit plane to the selected body's depth without moving the eye.
  // Orthographic magnification is independent of depth.
  function rebase(depth){
    if(orthographic)return;
    target.addScaledVector(back,view.dist-depth);
    desired*=depth/view.dist;
    view.dist=depth;
  }
  function zoomAt(factor,x,y,body,focal,shortSide,ringDepth=0){
    orbitOffset.set(0,0,0);
    if(ringDepth>0&&view.free){
      tracked=null;
      rebase(ringDepth);
      anchorX=x;anchorY=y;
      desired=clamp(desired*factor,Math.min(view.dist,.082*body.rad),maxRange);
      return;
    }
    // Near the surface, clearance is measured to the limb, while zoom
    // depth is measured to the centre. Keep the local world's real depth.
    const atBody=body&&(!physical||body===reference||body.depth<=view.clearance*1.8);
    if(body&&body.depth>body.rad){
      // A wheel tick on a distant label must not leap through the nearby
      // world. Expand the travel per tick as the observer leaves its surface.
      if(body!==tracked)rebase(atBody?body.depth:view.clearance*1.8);
      // Physical space already follows a nearby body through reference.
      tracked=view.free||physical?null:body;
      if(tracked)lastPosition.copy(body.pos);
    }else{
      tracked=null;
      if(physical&&desired===view.dist)rebase(view.clearance);
    }
    anchorX=x;anchorY=y;
    // At the closest normal zoom the object can fill the short edge.
    const limit=atBody?body.rad*Math.hypot(orthographic?0:1,focal/(.86*shortSide)):.00001;
    const requested=desired*factor;
    desired=clamp(requested,Math.min(view.dist,limit),maxRange);
    // Pass the unused part of the gesture to the lens in both orbit and
    // free look. The eye itself must stay outside the surface.
    if(atBody&&!body.orbitRadius&&requested<desired)return desired/requested;
  }
  function pan(dx,dy,focal){
    orbitOffset.set(0,0,0);
    const scale=view.dist/focal;
    target.addScaledVector(right,-dx*scale).addScaledVector(up,dy*scale);
    tracked=null;
  }
  function key(code,down){
    if(down)keys.add(code);else keys.delete(code);
  }
  function moving(){
    return view.active&&(desired!==view.dist||velocity.lengthSq()>0||flyKeys.some(k=>keys.has(k)));
  }
  function fly(dt,w,h,focal,lens){
    const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b));
    motion.set(axis('KeyD','KeyA'),axis('KeyE','KeyQ'),axis('KeyS','KeyW')).normalize();
    if(keys.has('Shift'))motion.multiplyScalar(3);
    velocity.lerp(motion,1-Math.exp(-dt*16));
    if(velocity.lengthSq()<.00001)velocity.set(0,0,0);
    if(!velocity.lengthSq())return;
    // Slow down towards the nearest surface. W goes through the actual
    // screen centre, including the off-axis galaxy and inspection lenses.
    eye.copy(target).addScaledVector(back,view.dist);
    let clearance=Infinity;
    for(const b of obstacles)clearance=Math.min(clearance,eye.distanceTo(b.pos)-b.rad);
    if(!physical){
      // The compressed main belt is a few scene units wide. Ease the
      // throttle there so a single W tap does not traverse the entire band.
      const fromBelt=Math.hypot(eye.y,Math.hypot(eye.x,eye.z)-48);
      clearance=Math.min(clearance,3.2+.24*fromBelt*fromBelt);
    }
    clearance=clamp(clearance,.000001,maxRange);
    if(desired===view.dist)rebase(clearance);
    const amount=clearance*Math.min(dt,.05)/Math.sqrt(lens);
    const dz=velocity.z*amount*.94;
    target.addScaledVector(right,velocity.x*amount*.46+dz*(view.x-.5)*w/focal)
          .addScaledVector(up,velocity.y*amount*.46+dz*(.5-view.y)*h/focal)
          .addScaledVector(back,dz);
  }
  function update(dt,w,h,focal,yaw,pitch,lens=1){
    // Keep the local inertial frame translating with its planet, without
    // locking the look direction or rotating with the surface.
    if(reference){
      target.add(delta.subVectors(reference.pos,lastOrigin));
      lastOrigin.copy(reference.pos);
    }
    if(tracked){
      target.add(delta.subVectors(tracked.pos,lastPosition));
      lastPosition.copy(tracked.pos);
    }
    // In free look rotate about the eye. In orbit mode the pivot stays put.
    if(view.free&&!orthographic)target.addScaledVector(back,view.dist);
    const orbiting=orbitOffset.lengthSq()>0;
    if(orbiting)target.add(pivot.copy(orbitOffset).applyQuaternion(orientation));
    orient(yaw,pitch);
    if(orbiting)target.sub(pivot.copy(orbitOffset).applyQuaternion(orientation));
    if(view.free&&!orthographic)target.addScaledVector(back,-view.dist);
    if(view.free)fly(dt,w,h,focal,lens);

    if(desired!==view.dist){
      const before=view.dist;
      view.dist=zoomStep(before,desired,dt,16);
      if(Math.abs(view.dist-desired)<desired*.00001)view.dist=desired;
      // The same displacement keeps the cursor ray fixed for both projection
      // types. Use the camera basis so a rolled galaxy view pans correctly.
      const scale=(before-view.dist)/focal;
      target.addScaledVector(right,(anchorX-view.x)*w*scale)
            .addScaledVector(up,(view.y-anchorY)*h*scale);
    }
    if(!orthographic){
      eye.copy(target).addScaledVector(back,view.dist);
      let nearest=null;
      view.clearance=maxRange;
      for(const b of obstacles){
        const min=b.rad*(b.orbitRadius?1.7:1.075);
        delta.subVectors(eye,b.pos);
        const distance=delta.length();
        const gap=Math.max(distance,min)-b.rad;
        if(gap<view.clearance){view.clearance=gap;nearest=b}
        if(distance>=min)continue;
        if(distance<1e-10)delta.copy(back);else delta.divideScalar(distance);
        target.addScaledVector(delta,min-distance);
        eye.addScaledVector(delta,min-distance);
      }
      if(physical){
        if(reference&&eye.distanceTo(reference.pos)>Math.max(reference.rad*120,.015*flightAU))reference=null;
        if(nearest!==reference&&nearest&&view.clearance<nearest.rad*12){
          reference=nearest;
          lastOrigin.copy(reference.pos);
        }
      }
    }
    angles.setFromQuaternion(orientation,'YXZ');
    view.azimuth=angles.y;view.pitch=-angles.x;view.roll=angles.z;
    return view;
  }
  return {view,begin,toggleControls,reset,snapshot,restore,orbitAround,pan,zoomAt,update,key,stop,settle,moving,get tracked(){return tracked},
    get desiredDistance(){return desired},get physical(){return physical}};
}
