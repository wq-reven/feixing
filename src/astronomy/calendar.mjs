import {DAY,J2000,AU_KM,elementsAt,pointAt,RAD} from './orbits.mjs';
import {satelliteOrbit,satellites} from './satellites.mjs';
import {galacticCenter} from './frames.mjs';

export function calendarParts(days,offset){
  const ms=Math.round(days*DAY)+J2000+offset*3600000;
  const stamp=new Date(ms).toISOString();
  return {date:stamp.slice(0,10),clock:stamp.slice(11,19)};
}
export function calendarDays(date,clock,offset){
  const stamp=Date.parse(date+'T'+clock+'Z');
  return (stamp-offset*3600000-J2000)/DAY;
}
export function previewDays(input){
  const match=/^(\d{4})-?(\d\d)-?(\d\d)(?:T(\d\d:\d\d(?::\d\d)?)(Z)?)?$/.exec(input);
  if(!match)return null;
  const date=match.slice(1,4).join('-'),zone=match[5]?0:8;
  const days=calendarDays(date,match[4]||'00:00:00',zone);
  if(!Number.isFinite(days)||match[1]<1000||match[1]>2999||calendarParts(days,zone).date!==date)return null;
  return {days,zone};
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const angle=(a,b)=>Math.acos(Math.min(1,Math.max(-1,dot(a,b)/Math.hypot(...a)/Math.hypot(...b))))/RAD;
export function solarSeparation(days,planet=3){
  // Sky directions at the observer's centre, independent of camera orbit,
  // artistic distance compression and the selected field of view.
  const position=pointAt(elementsAt(planet-1,days),1);
  return angle(position.map(v=>-v),galacticCenter.toArray());
}
export function lunarConditions(days){
  const orbit=satelliteOrbit(satellites[0],days),earth=elementsAt(2,days);
  const m=pointAt(orbit,orbit.axisKm??satellites[0].axisKm);
  const e=pointAt(earth,earth.a*AU_KM);
  const sun=e.map(x=>-x),heliocentric=m.map((x,i)=>x+e[i]);
  const distance=Math.hypot(...m);
  const illuminated=(1+dot(m,heliocentric)/(distance*Math.hypot(...heliocentric)))/2;
  const elongation=angle(sun,m);
  const lon=v=>Math.atan2(-v[2],v[0])/RAD;
  const phase=(lon(m)-lon(sun)+360)%360;
  const name=phase<4||phase>356?'新月':phase<86?'蛾眉月':phase<=94?'上弦月':
    phase<176?'盈凸月':phase<=184?'满月':phase<266?'亏凸月':phase<=274?'下弦月':'残月';
  return {name,phase,distance,illuminated,elongation};
}
