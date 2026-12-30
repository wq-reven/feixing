import {Vector3,Matrix4,Quaternion} from 'three';
import {virgoCentre} from './galaxy-field.mjs';

export const mpcLy=3261560;
const rad=Math.PI/180;
export function direction(l,b){
  const r=Math.cos(b*rad);
  return new Vector3(-Math.sin(l*rad)*r,Math.sin(b*rad),-Math.cos(l*rad)*r);
}
// The X axis of the supergalactic plane crosses the Galactic equator
// at l = 137.37 degrees. Use the same right-handed basis as the 50MGC.
const X=direction(137.37,0),Z=direction(47.37,6.32);
const Y=new Vector3().crossVectors(Z,X);
export const supergalactic=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(X,Y,Z));
export const inSupergalactic=(x,y,z)=>new Vector3(x,y,z).applyQuaternion(supergalactic).multiplyScalar(mpcLy);

// Centroid of the reconstruction window of Tully et al. (2014). This
// marks a region around the Great Attractor, not a single massive body.
export const attractor=inSupergalactic(-4700/75,1300/75,-500/75);
export const basinFocus=attractor.clone().multiplyScalar(.62).addScaledVector(virgoCentre,.19);
export const webFocus=inSupergalactic(-26,25,0);
// IDs in Tully's 2MRS group catalogue. The builder writes the same group
// centroids it uses for the members; labels never depend on particle LOD.
export const clusterNames=[
  [100003,'半人马座星系团'],[200002,'矩尺座星系团'],[100006,'长蛇座星系团'],
  [200001,'英仙座星系团'],[100001,'后发座星系团'],[100010,'夏普利超星系团'],
  [100007,'武仙座星系团'],[100009,'蛇夫座星系团']
];
