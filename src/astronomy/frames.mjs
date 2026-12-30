import {Vector3,Matrix4,Quaternion} from 'three';
import {RAD,TAU} from './orbits.mjs';
import {equatorialToScene,tdbSeconds} from './ephemeris.mjs';

// Columns of the Galactic -> ICRS transform, mapped into the viewer's
// J2000 ecliptic axes. Galactic north is +Y of the unpacked star sphere.
// https://github.com/liberfa/erfa/blob/master/src/icrs2g.c
const galX=equatorialToScene(new Vector3(-.054875560416,-.873437090235,-.483835015549));
const galY=equatorialToScene(new Vector3(.494109427876,-.444829629960,.746982244497));
const galZ=equatorialToScene(new Vector3(-.867666149019,-.198076373431,.455983776175));
export const galacticFrame=new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(galY.clone().negate(),galZ,galX.clone().negate()));
export const galacticVelocity=galY;
export const galacticCenter=galX;

const basis=new Matrix4(),x=new Vector3(),z=new Vector3(),n=new Vector3();
function pole(ra,dec){
  return equatorialToScene(n.set(Math.cos(ra)*Math.cos(dec),Math.sin(ra)*Math.cos(dec),Math.sin(dec)));
}
// Earth rotation angle (IAU 2000), approximating UT1 by UTC. The pole
// follows the long-term precession in NAIF pck00011, without polar motion.
export const turnsPerDay=1.00273781191135448;
export const earthTurns=days=>(.779057273264+turnsPerDay*days)%1;
export function earthFrame(days,quaternion,axis){
  const t=days/36525;
  pole(-.641*t*RAD,(90-.557*t)*RAD);
  axis.copy(n);
  x.set(1,0,0).addScaledVector(n,-n.x).normalize();
  z.crossVectors(x,n);
  quaternion.setFromRotationMatrix(basis.makeBasis(x,n,z));
}

// NAIF pck00011 BODY999. North is the positive spin pole of the New
// Horizons mosaic, not the projection of the orbital tilt on the ecliptic.
export const plutoDay=360/56.3625225;
export function plutoFrame(quaternion){
  const ra=132.993*RAD;
  pole(ra,-6.163*RAD);
  equatorialToScene(x.set(-Math.sin(ra),Math.cos(ra),0));
  z.crossVectors(x,n);
  quaternion.setFromRotationMatrix(basis.makeBasis(x,n,z));
}
// The map has 180° E at its centre, where SphereGeometry points along +X.
export const plutoTurns=days=>(.5+302.695/360+tdbSeconds(days)/(86400*plutoDay))%1;

// Lunar pole and prime meridian, including the thirteen periodic terms.
// https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc
const terms=[
  [125.045,-1935.5364525,-3.8787,1.5419,3.5610],
  [250.089,-3871.072905,-.1204,.0239,.1208],
  [260.008,475263.3328725,.0700,-.0278,-.0642],
  [176.625,487269.629985,-.0172,.0068,.0158],
  [357.529,35999.0509575,0,0,.0252],
  [311.589,964468.49931,.0072,-.0029,-.0066],
  [134.963,477198.869325,0,.0009,-.0047],
  [276.617,12006.300765,0,0,-.0046],
  [34.226,63863.5132425,0,0,.0028],
  [15.134,-5806.6093575,-.0052,.0008,.0052],
  [119.743,131.84064,0,0,.0040],
  [239.961,6003.1503825,0,0,.0019],
  [25.053,473327.79642,.0043,-.0009,-.0044]
];
export function lunarFrame(days,quaternion){
  const d=tdbSeconds(days)/86400,t=d/36525;
  let ra=269.9949+.0031*t,dec=66.5392+.013*t,w=38.3213+13.17635815*d-1.4e-12*d*d;
  for(const [angle,rate,a,b,c] of terms){
    const arg=(angle+rate*t)*RAD;
    ra+=a*Math.sin(arg);dec+=b*Math.cos(arg);w+=c*Math.sin(arg);
  }
  pole(ra*RAD,dec*RAD);
  equatorialToScene(x.set(-Math.sin(ra*RAD),Math.cos(ra*RAD),0));
  x.applyAxisAngle(n,(w/360%1)*TAU);
  z.crossVectors(x,n);
  quaternion.setFromRotationMatrix(basis.makeBasis(x,n,z));
}
