import {hasEphemeris,preciseOrbit} from './ephemeris.mjs';
// JPL Solar System Dynamics, Approximate Positions of the Planets, Tables 2a, 2b.
// Elements [a, e, I, L, longitude of perihelion, ascending node], rates per
// Julian century, and the four supplementary terms for the outer planets.
const elements = [
  [[.38709843,.20563661,7.00559432,252.25166724,77.45771895,48.33961819],
   [0,.00002123,-.00590158,149472.67486623,.15940013,-.12214182]],
  [[.72332102,.00676399,3.39777545,181.97970850,131.76755713,76.67261496],
   [-.00000026,-.00005107,.00043494,58517.81560260,.00268329,-.27274174]],
  [[1.00000018,.01673163,-.00054346,100.46691572,102.93005885,-5.11260389],
   [-.00000003,-.00003661,-.01337178,35999.37306329,.31795260,-.24123856]],
  [[1.52371243,.09336511,1.85181869,-4.56813164,-23.91744784,49.71320984],
   [.00000097,.00009149,-.00724757,19140.29934243,.45223625,-.26852431]],
  [[5.20248019,.04853590,1.29861416,34.33479152,14.27495244,100.29282654],
   [-.00002864,.00018026,-.00322699,3034.90371757,.18199196,.13024619],
   [-.00012452,.06064060,-.35635438,38.35125000]],
  [[9.54149883,.05550825,2.49424102,50.07571329,92.86136063,113.63998702],
   [-.00003065,-.00032044,.00451969,1222.11494724,.54179478,-.25015002],
   [.00025899,-.13434469,.87320147,38.35125000]],
  [[19.18797948,.04685740,.77298127,314.20276625,172.43404441,73.96250215],
   [-.00020455,-.00001550,-.00180155,428.49512595,.09266985,.05739699],
   [.00058331,-.97731848,.17689245,7.67025000]],
  [[30.06952752,.00895439,1.77005520,304.22289287,46.68158724,131.78635853],
   [.00006447,.00000818,.00022400,218.46515314,.01009938,-.00606302],
   [-.00041348,.68346318,-.10162547,7.67025000]],
  // Pluto, Standish & Williams, Explanatory Supplement tables 8.10.3–4.
  [[39.48686035,.24885238,17.14104260,238.96535011,224.09702598,110.30167986],
   [.00449751,.00006016,.00000501,145.18042903,-.00968827,-.00809981],
   [-.01262724,0,0,0]]
];
export const RAD = Math.PI / 180, TAU = 2 * Math.PI;
export const J2000 = Date.UTC(2000,0,1,12), DAY = 86400000;
export const AU_KM = 149597870.7, AU = 100 / 30.06952752;
export const displayAxes = [18.4,25.4,32.2,40.5,55.8,72.8,87,100,39.48686035*AU];
export function elementsAt(index,days) {
  if(hasEphemeris(days)){
    const o=preciseOrbit(index+1,days);
    o.a=o.axisKm/AU_KM;o.distanceAU=o.distanceKm/AU_KM;
    return o;
  }
  const t = days / 36525;
  const [start,rate,extra] = elements[index];
  const [a,e,inc,lon,peri,node] = start.map((v,i)=>v+rate[i]*t);
  let mean = lon-peri;
  if (extra) {
    const [b,c,s,f] = extra;
    mean += b*t*t + c*Math.cos(RAD*f*t) + s*Math.sin(RAD*f*t);
  }
  const M = (mean%360)*RAD;
  let E = M + e*Math.sin(M);
  for(let i=0;i<5;i++) E -= (E-e*Math.sin(E)-M)/(1-e*Math.cos(E));
  const w=(peri-node)*RAD, O=node*RAD, I=inc*RAD;
  const cw=Math.cos(w), sw=Math.sin(w), co=Math.cos(O), so=Math.sin(O), ci=Math.cos(I), si=Math.sin(I);
  // Ecliptic north is +Y in the viewer. p points to perihelion, q completes
  // the right-handed orbital basis. Use the same basis for orbit and planet.
  return {a,e,E, distanceAU:a*(1-e*Math.cos(E)), p:[cw*co-sw*so*ci,sw*si,-cw*so-sw*co*ci],
    q:[-sw*co-cw*so*ci,cw*si,sw*so-cw*co*ci]};
}
export function pointAt(o,axis,E=o.E) {
  const x=axis*(Math.cos(E)-o.e), y=axis*Math.sqrt(1-o.e*o.e)*Math.sin(E);
  return [o.p[0]*x+o.q[0]*y,o.p[1]*x+o.q[1]*y,o.p[2]*x+o.q[2]*y];
}
