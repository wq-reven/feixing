import {Vector3,Quaternion,Matrix4} from 'three';
import {RAD} from './orbits.mjs';
import {galacticFrame} from './frames.mjs';
import {equatorialToScene} from './ephemeris.mjs';

// Heliocentric Galactic l,b in degrees, distance in kpc. The coordinates
// of an extended, asymmetric Cloud depend slightly on the choice of centre.
// Distances and orientation references are listed in README.md.
const catalogue=[
  // ID, label, longitude, latitude, distance, luminous radius (ly), PA, inclination
  ['m31','仙女座星系',121.17,-21.57,761,76000,37.5,77.5],
  ['lmc','大麦哲伦星云',280.47,-32.89,49.59,8900,129.5,38.14],
  ['smc','小麦哲伦星云',302.80,-44.30,62.44,5200,48,0],
  ['m33','三角座星系',133.61,-31.33,840,29000,4,52.9]
];
const pole=equatorialToScene(new Vector3(0,0,1)).applyQuaternion(galacticFrame.clone().invert());
export const kpcLy=3261.56;
function direction(l,b){
  const longitude=l*RAD,latitude=b*RAD;
  // In this viewer X points to l=270°, +Y to Galactic north, -Z to the
  // Galactic centre. Never add the Sun's offset a second time.
  return new Vector3(-Math.sin(longitude)*Math.cos(latitude),Math.sin(latitude),
    -Math.cos(longitude)*Math.cos(latitude));
}

// Centroids for scale references between the local HYG sample and the
// spiral arms. Their screen markers do not imply a resolved stellar census.
export const milestones=[
  ['hyades','毕星团',180.1,-22.4,46.3],
  ['pleiades','昴星团',166.57,-23.52,136.2],
  ['onc','猎户座星云星团',209.01,-19.38,388.5],
  ['cyg','天鹅座 OB2',80.2,.8,1760]
].map(([id,name,l,b,pc])=>{
  const distance=pc*kpcLy/1000;
  return {id,name,distance,pos:direction(l,b).multiplyScalar(distance)};
});
export function discRotation(sight,pa,tilt){
  // PA is measured east from celestial north. Tilt the NW edge of M31,
  // W edge of M33 and NE edge of the LMC towards the Sun.
  const east=new Vector3().crossVectors(pole,sight).normalize();
  const north=new Vector3().crossVectors(sight,east);
  const major=north.clone().multiplyScalar(Math.cos(pa*RAD)).addScaledVector(east,Math.sin(pa*RAD));
  const minor=new Vector3().crossVectors(sight,major).multiplyScalar(Math.cos(tilt*RAD))
    .addScaledVector(sight,-Math.sin(tilt*RAD));
  const normal=new Vector3().crossVectors(major,minor);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(major,minor,normal));
}
export const localGroup=catalogue.map(([id,name,l,b,kpc,radius,pa,tilt])=>{
  const distance=kpc*kpcLy;
  const sight=direction(l,b);
  const rotation=discRotation(sight,pa,tilt);
  return {id,name,l,b,distance,radius,rotation,pos:sight.multiplyScalar(distance)};
});
