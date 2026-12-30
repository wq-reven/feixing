import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Vector3,Quaternion} from 'three';
import {loadKernel,hasEphemeris} from '../src/astronomy/ephemeris.mjs';
import {elementsAt,DAY,J2000,AU_KM,pointAt,RAD} from '../src/astronomy/orbits.mjs';
import {satelliteOrbit,satellites} from '../src/astronomy/satellites.mjs';
import {calendarDays,calendarParts,previewDays,lunarConditions,solarSeparation} from '../src/astronomy/calendar.mjs';
import {earthFrame,earthTurns,lunarFrame,galacticFrame} from '../src/astronomy/frames.mjs';
import {rates,rateName,defaultRateIndex,realTime} from '../src/core/rates.mjs';

// Independent NASA/JPL Horizons API samples. UT, geometric positions in km,
// J2000 ecliptic. Center 500@10 for all except Moon (500@399).
const fixtures=JSON.parse(readFileSync('tests/horizons.json'));
loadKernel(readFileSync('assets/data/de440s.bin').buffer);
const ids=[199,299,399,4,5,6,7,8,9,301];
for(const [instant,expected] of Object.entries(fixtures)){
  const days=(Date.parse(instant)-J2000)/DAY;
  assert.ok(hasEphemeris(days));
  const errors=[];
  for(const [i,id] of ids.entries()){
    const o=id===301?satelliteOrbit(satellites[0],days):elementsAt(i,days);
    const [x,z,ny]=pointAt(o,id===301?o.axisKm:o.a*AU_KM);
    const e=expected[id],error=Math.hypot(e[0]-x,e[1]+ny,e[2]-z);
    assert.ok(error<.05,instant+' target '+id+' error km '+error);
    errors.push(error);
    if(id===301){
      const dir=new Vector3(x,z,ny).normalize().negate();
      const front=new Vector3(1,0,0),moon=new Quaternion();
      lunarFrame(days,moon);
      assert.ok(dir.angleTo(front.applyQuaternion(moon))<12*RAD);
    }
  }
  console.log(instant,'max (m)',(Math.max(...errors)*1000).toFixed(3),'Moon (m)',(errors.at(-1)*1000).toFixed(3));
}
const start=previewDays('20270101').days;
assert.deepEqual(calendarParts(start,0),{date:'2026-12-31',clock:'16:00:00'});
assert.deepEqual(calendarParts(start,8),{date:'2027-01-01',clock:'00:00:00'});
assert.equal(start,calendarDays('2026-12-31','16:00',0));
assert.equal(previewDays('2027-02-29'),null);
const lunar=lunarConditions(start);
assert.equal(lunar.name,'残月');
assert.equal(Math.round(lunar.distance),389795);
assert.ok(Math.abs(lunar.illuminated-.41135014)<.000001);
assert.ok(Math.abs(lunar.elongation-79.63807)<.0001);
const noon=previewDays('2027-01-01T12:00:00Z').days;
const earth=elementsAt(2,noon),eq=new Quaternion(),axis=new Vector3();
earthFrame(noon,eq,axis);
const sun=new Vector3(...pointAt(earth,1)).negate().normalize().applyQuaternion(eq.invert());
const lon=(Math.atan2(-sun.z,sun.x)/RAD-360*earthTurns(noon)+540)%360-180;
assert.ok(Math.abs(lon)<1.5&&Math.abs(Math.asin(sun.y)/RAD+23)<.2,'Wrong subsolar longitude or latitude');
for(const [lat,lon,ra,dec] of [[-8.89,132.78,101.287,-16.716],[19.24,-67.45,279.235,38.784],[26.46,-123.28,37.95,89.264]]){
  const d=new Vector3(Math.sin(lon*RAD)*Math.cos(lat*RAD),Math.sin(lat*RAD),-Math.cos(lon*RAD)*Math.cos(lat*RAD));
  d.applyQuaternion(galacticFrame).applyAxisAngle(new Vector3(1,0,0),23.439291111111*RAD);
  const expected=new Vector3(Math.cos(ra*RAD)*Math.cos(dec*RAD),Math.sin(dec*RAD),-Math.sin(ra*RAD)*Math.cos(dec*RAD));
  assert.ok(d.angleTo(expected)<.07*RAD,'Galactic catalogue alignment failed');
}
assert.equal(rates[defaultRateIndex],realTime);
const solstice=previewDays('2026-12-29T12:02:00Z').days;
assert.ok(Math.abs(solarSeparation(solstice)-11.91046)<.001);
assert.ok(Math.abs(lunarConditions(solstice).elongation-105.8334)<.001);
for(const i of [1,2,3,4,5,6,7,8,9]){
  const pos=fixtures['2026-12-31T16:00:00Z'][ids[i-1]];
  const gal=galacticFrame.clone();
  const expected=new Vector3(0,0,-1).applyQuaternion(gal).angleTo(new Vector3(-pos[0],-pos[2],pos[1]))/RAD;
  assert.ok(Math.abs(expected-solarSeparation(start,i))<.00001);
}
assert.equal(realTime,1/86400);assert.equal(rateName(realTime),'实时 1 秒 / 秒');
assert.ok(!hasEphemeris(previewDays('1700-01-01').days));
console.log('Time conversions, lunar geometry, rotation, and star positions OK');
