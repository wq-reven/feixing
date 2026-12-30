import {Vector3,Quaternion,Euler,MathUtils} from 'three';
import {AU} from '../astronomy/orbits.mjs';

const finite=Number.isFinite;
const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(finite);
export function validFreeCamera(s){
  return s==null||vector(s.q,4)&&Math.abs(Math.hypot(...s.q)-1)<1e-5&&vector(s.point,3)&&
    [s.x,s.y,s.u,s.v,s.lens,s.sky,s.ratio].every(finite)&&s.lens>0&&s.sky>0&&s.ratio>0&&
    (s.ice===undefined||finite(s.ice)&&s.ice>=0)&&
    (s.outerLevel===undefined||finite(s.outerLevel)&&s.outerLevel>=7&&s.outerLevel<=11.35)&&
    (s.scope===undefined||finite(s.scope)&&s.scope>=1&&s.scope<=64);
}
export const copyFreeCamera=s=>s&&{...s,q:s.q.slice(),point:s.point.slice()};

// A fixed orientation and a point on a pixel ray define the whole dolly.
// Store the point in heliocentric space, never in a giant matrix translation
// on the GPU. The distance changes, including through the old tour stops.
export function freeCamera(){
  const q=new Quaternion(),turn=new Quaternion(),angles=new Euler(0,0,0,'YXZ');
  const ray=new Vector3(),eye=new Vector3(),point=new Vector3(),tmp=new Vector3();

  function offset(s,span,w,h){
    const side=Math.min(w,h);
    return ray.set((s.x-s.u)*w/side,(s.v-s.y)*h/side,s.lens)
      .applyQuaternion(q.fromArray(s.q)).multiplyScalar(span*AU*s.ratio);
  }
  function location(s,span,w,h){
    return eye.fromArray(s.point).add(offset(s,span,w,h));
  }
  function capture(pose,w,h){
    const side=Math.min(w,h);
    return {q:pose.camera.quaternion.toArray(),point:pose.target.toArray(),
      x:pose.x,y:pose.y,u:pose.x,v:pose.y,lens:pose.f/side,sky:pose.skyFocal/side,ratio:pose.dist*side/(pose.f*pose.span*AU)};
  }
  function anchor(s,span,w,h,u,v,hit){
    if(!hit&&s.u===u&&s.v===v)return;
    const current=location(s,span,w,h);
    const side=Math.min(w,h);
    if(hit){
      // A small source or label resolves to the actual centre, at its
      // projected pixel. For a surface keep the precise pixel instead.
      tmp.subVectors(hit.point,current).applyQuaternion(q.invert());
      const depth=-tmp.z;
      if(depth>0){
        s.ratio=depth/(span*AU*s.lens);
        if(hit.centre){
          s.u=s.x+tmp.x*s.lens*side/(depth*w);
          s.v=s.y-tmp.y*s.lens*side/(depth*h);
          s.point=hit.point.toArray();
          return;
        }
      }
    }
    s.u=u;s.v=v;
    s.point=point.copy(current).sub(offset(s,span,w,h)).toArray();
  }
  function adopt(pose,focus,w,h){
    const s=capture(pose,w,h);
    const side=Math.min(w,h);
    tmp.subVectors(focus,pose.camera.position).applyQuaternion(q.fromArray(s.q).invert());
    const depth=-tmp.z;
    if(depth<=0)return s;
    s.point=focus.toArray();
    s.ratio=depth/(pose.span*AU*s.lens);
    s.u=s.x+tmp.x*s.lens*side/(depth*w);
    s.v=s.y-tmp.y*s.lens*side/(depth*h);
    return s;
  }
  function drag(s,span,w,h,dx,dy,pan){
    q.fromArray(s.q);
    if(pan){
      const unit=span*AU*s.ratio/Math.min(w,h);
      tmp.set(-dx*unit,dy*unit,0).applyQuaternion(q);
      s.point=point.fromArray(s.point).add(tmp).toArray();
    }else{
      if(s.look)location(s,span,w,h);
      const speed=3.35/(Math.min(w,h)*(s.scope||1));
      turn.setFromEuler(angles.set(-dy*speed,-dx*speed,0));
      s.q=q.multiply(turn).normalize().toArray();
      if(s.look)s.point=point.copy(eye).sub(offset(s,span,w,h)).toArray();
    }
  }
  function apply(s,span,w,h,target,orientation){
    const current=location(s,span,w,h);
    const dist=s.lens*span*AU*s.ratio;
    orientation.copy(q);
    target.set(0,0,-dist).applyQuaternion(q).add(current);
    return dist;
  }
  return {capture,anchor,drag,apply,adopt};
}
