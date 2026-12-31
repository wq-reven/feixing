import {RAD,TAU} from './orbits.mjs';
import {hasEphemeris,preciseOrbit} from './ephemeris.mjs';

// JPL physical parameters / mean elements and NASA satellite fact sheets.
// Columns: name, map, mean radius and semi-major axis in km, sidereal days,
// eccentricity, inclination, node, periapsis argument, J2000 mean anomaly,
// and two illustration dimensions in equatorial radii of the parent.
const tables={
  3:[
    ['月球','Moon',1737.4,384400,27.321661,.0554,5.16,125.08,318.15,135.27,2.32,null,'#ede7d8']
  ],
  4:[
    ['火卫一','Phobos',11.08,9375,.31891,.015,1.1,169.2,216.3,189.7,1.64,.075,'#bb9f8a'],
    ['火卫二','Deimos',6.2,23457,1.26244,.0002,1.8,54.3,0,205,2.46,.048,'#d2bcaa']
  ],
  5:[
    ['木卫一','Io',1821.49,421800,1.769138,.004,.04,0,49.1,330.9,1.55,.085,'#ffd67c'],
    ['木卫二','Europa',1560.8,671100,3.551181,.009,.47,184,45,345.4,2.1,.076,'#f8e1be'],
    ['木卫三','Ganymede',2631.2,1070400,7.154553,.001,.18,58.5,198.3,324.8,2.78,.112,'#bfb6a9'],
    ['木卫四','Callisto',2410.30,1882700,16.689017,.007,.19,309.1,43.8,87.4,3.63,.105,'#a59b91']
  ],
  6:[
    ['土卫一','Mimas',198.2,186000,.9424218,.0202,1.53,66.2,160.4,275.3,2.65,.04,'#dddad5'],
    ['土卫二','Enceladus',252.1,238400,1.370218,.0045,.005,0,119.5,57,2.96,.049,'#ddf1ff'],
    ['土卫三','Tethys',531.1,295000,1.887802,.0001,1.1,273,335.3,0,3.28,.062,'#eeefe9'],
    ['土卫四','Dione',561.4,377700,2.736915,.0022,.02,0,116,212,3.65,.065,'#dce2e6'],
    ['土卫五','Rhea',763.5,527200,4.51750,.001,.35,133.7,44.3,31.5,4.06,.079,'#e4e2de'],
    ['土卫六','Titan',2574.76,1221900,15.945421,.0292,.33,78.6,78.3,11.7,4.75,.146,'#ffc377'],
    ['土卫八','Iapetus',734.3,3561700,79.330183,.0283,14.72,86.5,254.5,74.8,5.63,.075,'#c6bcb2']
  ],
  7:[
    ['天卫五','Miranda',235.8,129846,1.413479,.0013,4.34,100.9,154.8,73,2.34,.058,'#ddd8ce'],
    ['天卫一','Ariel',578.9,190929,2.520379,.0012,.04,0,9.6,193.5,2.76,.082,'#dedee4'],
    ['天卫二','Umbriel',584.7,265986,4.144176,.0039,.13,174.8,183.4,253,3.23,.083,'#938c89'],
    ['天卫三','Titania',788.9,436298,8.705867,.0011,.08,29.5,184,68.1,3.81,.103,'#d3c6bc'],
    ['天卫四','Oberon',761.4,583511,13.463234,.0014,.07,76.8,132.2,143.6,4.57,.098,'#bdb2ab']
  ],
  8:[
    ['海卫八','Proteus',208,117700,1.122315,.0004,.6,355.5,357.2,297.4,1.78,.06,'#948e87'],
    ['海卫一','Triton',1352.6,354800,5.876854,.000016,157.345,177.7,0,63,2.92,.129,'#f3dbce']
  ]
};
export const satellites=Object.entries(tables).flatMap(([parent,rows])=>rows.map(
  ([name,en,km,axisKm,period,e,i,node,arg,M,displayAxis,displayRadius,tint])=>
    ({name,en,parent:Number(parent),km,axisKm,period,e,i,node,arg,M,displayAxis,displayRadius,tint})
));
export const moonCount=parent=>tables[parent]?.length||0;
export function satelliteDimensions(m,b,scale){
  const physicalRadius=m.km/b.equator;
  return {
    // Compare diameters with a slightly wider lunar baseline. True AU
    // views and flights still use the uncompressed ephemeris axis.
    axis:scale===2?m.axisKm/b.equator:scale===1&&m.parent===3?2.75:m.displayAxis,
    radius:scale===0&&m.displayRadius?m.displayRadius:physicalRadius
  };
}

// Relative to the planetary equator, except for Earth's Moon (ecliptic).
// Orbital phase is illustrative; this is not an ephemeris for eclipse timing.
export function satelliteOrbit(m,days){
  const lunar=m.parent===3;
  if(lunar&&hasEphemeris(days))return preciseOrbit(301,days);
  const node=(m.node-(lunar?360*days/(18.6*365.25):0))*RAD;
  const peri=(m.arg+m.node+(lunar?360*days/(8.85*365.25):0))*RAD;
  const w=peri-node;
  const lon=(m.M+m.arg+m.node)*RAD+TAU*((days%m.period)/m.period);
  const mean=(lon-peri)%TAU;
  let E=mean;
  for(let i=0;i<4;i++)E-=(E-m.e*Math.sin(E)-mean)/(1-m.e*Math.cos(E));
  const co=Math.cos(node),so=Math.sin(node),ci=Math.cos(m.i*RAD),si=Math.sin(m.i*RAD),cw=Math.cos(w),sw=Math.sin(w);
  return {E,e:m.e,
    p:[co*cw-so*sw*ci,sw*si,-so*cw-co*sw*ci],
    q:[-co*sw-so*cw*ci,cw*si,so*sw-co*cw*ci]};
}
