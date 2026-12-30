import {AU,AU_KM} from './orbits.mjs';
import {turnsPerDay,plutoDay} from './frames.mjs';

// Mean radii in km and sidereal periods in Earth days. Obliquity includes
// the direction of rotation, so Venus and Uranus use positive spin here.
// Only the display radii use this factor. Keep the Sun as a fixed
// reference and use km for both physical size modes.
const planetScale=.90;
export const bodies = [
  {name:"太阳",en:"Sun",kind:"恒星",km:695700,r:11.4,day:25.38,tilt:7.25,tint:"#ffbb5f",map:"sun"},
  {name:"水星",en:"Mercury",kind:"类地行星",km:2439.4,r:0.92*planetScale,day:58.6462,year:87.97,tilt:.034,tint:"#d0c6b9",tone:[1.23,1.16,1.10],contrast:1.38},
  {name:"金星",en:"Venus",kind:"类地行星",km:6051.8,r:1.64*planetScale,day:243.018,year:224.70,tilt:177.4,tint:"#ffd49c",tone:[1.05,.995,.96],contrast:1.34,map:"venus_atmosphere",haze:.17},
  {name:"地球",en:"Earth",kind:"类地行星",km:6371.0084,r:1.73*planetScale,day:1/turnsPerDay,year:365.256,tilt:23.44,tint:"#74bdff",tone:[.94,1.1,1.24],contrast:1.07,map:"earth_daymap",haze:.68,flat:.99665},
  {name:"火星",en:"Mars",kind:"类地行星",km:3389.5,r:1.18*planetScale,day:1.02595676,year:686.98,tilt:25.19,tint:"#ffad81",tone:[1.12,1.14,1.12],contrast:1.04,haze:.16},
  {name:"木星",en:"Jupiter",kind:"气态巨行星",km:69911,r:5.34*planetScale,day:.41354,year:4332.59,tilt:3.13,tint:"#eec59e",tone:[1.16,1.03,.92],contrast:1.42,flat:.93513,haze:.07},
  {name:"土星",en:"Saturn",kind:"气态巨行星",km:58232,r:4.47*planetScale,day:.44401,year:10759.22,tilt:26.73,tint:"#efd6a6",tone:[1.065,1.02,.95],contrast:1.23,flat:.902,haze:.08},
  {name:"天王星",en:"Uranus",kind:"冰巨行星",km:25362,r:2.83*planetScale,day:.71833,year:30685.4,tilt:97.77,tint:"#8ededf",tone:[.91,1.1,1.16],contrast:1.17,flat:.977,haze:.19},
  {name:"海王星",en:"Neptune",kind:"冰巨行星",km:24622,r:2.75*planetScale,day:.67125,year:60189,tilt:28.32,tint:"#739bff",tone:[1.01,1.32,1.24],contrast:1.04,flat:.983,haze:.22},
];
// The classical overview still ends at Neptune. The dwarf planet shares
// the render and navigation pipeline but is not a ninth major planet.
export const PLUTO=bodies.length;
export const solarBodies=[...bodies,
  {name:'冥王星',en:'Pluto',kind:'矮行星',km:1188.5,r:0.85*planetScale,day:plutoDay,year:90560,tilt:122.5,
    tint:'#d9bca4',tone:[1.08,1.055,1.035],contrast:1.08,haze:.055}
];
export const BELT=solarBodies.length,MOON=BELT+1;
// Keep diameter comparison independent of the stylized overview radii.
export const diameterScale = 9.5 / bodies[0].km;
// The AU map fits Neptune at 100 scene units. Keep its orbit positions
// fixed as the slider changes the common scale of bodies and local systems.
export const mapKm=AU/AU_KM;
export const flightAU = AU_KM * diameterScale;
export const diameterKm = body => Math.round(2*body.km).toLocaleString('en-US')+' km';

export function spinPhase(body,elapsedDays) {
  // Use the same elapsed simulated days as the orbits. Strip whole turns
  // before uploading to the GPU to keep the texture stable at distant dates.
  return (elapsedDays%body.day)/body.day;
}
