import * as T from 'three';

const {clamp,lerp,smoothstep}=T.MathUtils;
const unit=new T.Vector3(0,1,0);
const up=new T.Vector3(),right=new T.Vector3(),back=new T.Vector3();
const delta=new T.Vector3(),point=new T.Vector3(),ray=new T.Raycaster();
const pointer=new T.Vector2(),rotation=new T.Quaternion();
const sphere=new T.Sphere(new T.Vector3(),1);
const localRay=new T.Ray(),inverse=new T.Matrix4();
const closest=.082;

// Work in equatorial radii. A ray may cross the projected disk but hit
// the foreground rings before Saturn, or the globe may hide the far ring.
function ringHit(body,camera,x,y){
  if(!body.group.visible)return null;
  ray.setFromCamera(pointer.set(2*x-1,1-2*y),camera);
  localRay.copy(ray.ray).applyMatrix4(inverse.copy(body.group.matrixWorld).invert());
  const {origin,direction}=localRay;
  if(Math.abs(direction.y)<1e-6)return null;
  const t=-origin.y/direction.y;
  if(t<=0)return null;
  localRay.at(t,point);
  const r=point.length();
  if(r<1.12||r>2.34)return null;
  origin.y/=body.flat;
  direction.y/=body.flat;
  direction.normalize();
  if(localRay.intersectSphere(sphere,delta)&&origin.distanceToSquared(delta)<origin.distanceToSquared(point))return null;
  return point.applyQuaternion(body.group.quaternion);
}

export function validRingZoom(v){
  return v==null||[v.level,v.limit,v.x,v.y,v.turn,v.tilt,v.dx,v.dy,v.scale].every(Number.isFinite)&&
    v.scale>0&&v.level>=0&&v.level<=v.limit&&v.limit<=32&&
    [v.start,v.pivot].every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite));
}

export function ringZoom(body){
  let view=null,goal=0;
  const base=new T.Vector3(),anchor=new T.Vector3(),target=new T.Vector3();
  const eye=new T.Vector3(),start=new T.Vector3(),pivot=new T.Vector3();
  function depthAt(camera,x,y,hit=ringHit(body,camera,x,y)){
    if(!hit)return 0;
    return -delta.copy(hit).multiplyScalar(body.rad).add(body.group.getWorldPosition(base))
      .applyMatrix4(camera.matrixWorldInverse).z;
  }
  function wheel(factor,x,y,camera,focal,w,h){
    const hit=factor<1?ringHit(body,camera,x,y):null;
    if(!view){
      if(!hit)return false;
      // Keep the ordinary camera intact. At level zero its original projection,
      // pivot and framing are recovered exactly, even on a diameter map.
      start.copy(hit);pivot.copy(hit);
      const depth=depthAt(camera,x,y,hit);
      const scale=camera.isOrthographicCamera?1/body.px:depth/(focal*body.rad);
      const limit=Math.log(scale*Math.max(h*.91,w*.59)/closest);
      if(!(limit>0))return false;
      view={level:0,scale,limit,x,y,turn:0,tilt:0,dx:0,dy:0};
      goal=0;
    }
    const next=clamp(goal-Math.log(factor),0,view.limit);
    if(hit&&goal>0&&next>goal&&Math.hypot((x-view.x-view.dx)*w,(y-view.y-view.dy)*h)>3){
      // Re-aim the remaining dolly when the user moves to a neighbouring band.
      pivot.lerp(hit,1-Math.exp(goal-next));
    }
    goal=next;
    return true;
  }
  function drag(mx,my,w,h,pan){
    if(pan){
      view.dx+=mx/w;view.dy+=my/h;
    }else{
      const sensitivity=2.45/Math.min(w,h);
      view.turn-=mx*sensitivity;
      view.tilt=clamp(view.tilt+my*sensitivity,-1.48,1.48);
    }
  }
  function apply(dt,camera,output,pose,focal,offset,w,h){
    if(!view)return null;
    view.level=lerp(view.level,goal,1-Math.exp(-dt*15));
    if(Math.abs(view.level-goal)<.00008)view.level=goal;
    if(!view.level){
      if(!goal)view=null;
      return null;
    }
    const level=view.level,weight=smoothstep(level,0,Math.min(1.4,view.limit));
    const pixels=view.scale*Math.exp(-level);
    const nearFocal=Math.max(h*.91,w*.59);
    const blend=smoothstep(level,0,view.limit*.84);
    const f=1/lerp(camera.isOrthographicCamera?1/(w*60):1/focal,1/nearFocal,blend);
    const sx=view.x+view.dx*weight,sy=view.y+view.dy*weight;
    const cx=lerp(pose.x,sx,blend),cy=lerp(pose.y,sy,blend);
    const depth=Math.max(closest,pixels*f)*body.rad;
    base.copy(body.pos).add(offset);
    anchor.copy(start).lerp(pivot,weight).multiplyScalar(body.rad).add(base);
    up.copy(unit).applyQuaternion(body.group.quaternion);
    rotation.setFromAxisAngle(up,view.turn*weight);
    output.quaternion.copy(camera.quaternion).premultiply(rotation);
    back.set(0,0,1).applyQuaternion(output.quaternion);
    right.crossVectors(up,back).normalize();
    const latitude=Math.asin(clamp(up.dot(back),-1,1));
    const tilt=clamp(latitude+view.tilt*weight,-1.55,1.55)-latitude;
    output.quaternion.premultiply(rotation.setFromAxisAngle(right,-tilt));
    eye.set((cx-sx)*w*pixels*body.rad,(sy-cy)*h*pixels*body.rad,depth)
      .applyQuaternion(output.quaternion).add(anchor);
    delta.subVectors(eye,base);
    if(delta.lengthSq()<(1.045*body.rad)**2)eye.copy(base).add(delta.setLength(1.045*body.rad));
    output.position.copy(eye);
    output.aspect=w/h;
    output.fov=2*Math.atan(.5*h/f)*180/Math.PI;
    output.near=Math.max(body.rad*.0002,depth*.00015);
    output.far=Math.max(camera.far,depth+550);
    output.updateProjectionMatrix();
    output.projectionMatrix.elements[8]=1-2*cx;
    output.projectionMatrix.elements[9]=2*cy-1;
    output.projectionMatrixInverse.copy(output.projectionMatrix).invert();
    output.updateMatrixWorld(true);
    target.set(0,0,-depth).applyQuaternion(output.quaternion).add(eye).sub(offset);
    return {...pose,target,x:cx,y:cy,dist:depth,mapDist:depth,skyFocal:f};
  }
  function reset(){view=null;goal=0}
  function restore(data){
    reset();
    if(!data||!validRingZoom(data))return;
    view={...data};goal=view.level;
    start.fromArray(data.start);pivot.fromArray(data.pivot);
  }
  return {wheel,apply,drag,reset,restore,depthAt,hold(){if(view)goal=view.level},
    snapshot:()=>view&&{...view,start:start.toArray(),pivot:pivot.toArray()},
    get active(){return !!view},get remaining(){return view?goal:0},
    get moving(){return !!view&&goal!==view.level}};
}
