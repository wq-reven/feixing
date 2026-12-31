import {Vector3} from 'three';
import {galacticFrame} from './frames.mjs';
import {equatorialToScene} from './ephemeris.mjs';

// The named records come first in galaxy-field.bin. Positions throughout
// the viewer are heliocentric, in light years in the Galactic frame.
export const landmarks=[
  ['fornax_1','天炉座矮星系'],['sculptor_1','玉夫座矮星系'],['leo_1','狮子座 I'],
  ['ngc_6822','巴纳德星系'],['m_032','M32'],['ngc_0205','M110'],['ngc_0147','NGC 147'],
  ['ngc_0185','NGC 185'],['ic_1613','IC 1613'],['wlm','WLM'],['draco_1','天龙座矮星系'],
  ['NGC3031','M81'],['NGC3034','M82'],['NGC5457','风车星系 M101'],['NGC5194','涡状星系 M51'],
  ['NGC4565','针状星系'],['NGC4501','M88'],['NGC4486','M87'],['NGC4472','M49'],
  ['NGC4406','M86'],['NGC4374','M84'],['NGC4321','M100'],['NGC4649','M60'],['NGC4254','M99'],
  ['NGC5128','半人马座 A'],['NGC0253','玉夫座星系'],['NGC5236','南风车星系'],['NGC4258','M106']
];
export const recordBytes=16;
// Morphology in the bottom three bits. The other bits distinguish nearby
// dwarfs and catalogues with a common distance assigned to the cluster.
export const localDwarf=8,sharedDepth=16;
// The NGC 4565 record in galaxy-field.bin, available to the camera before
// the survey loads. The catalogue test checks the two centres agree.
export const needleCentre=new Vector3(1867630.75,38737576,1525499.875);
// The main Virgo concentration is centred on the M87 sightline. Keep
// the individual galaxy's distance estimate separate from the group mean.
const ra=187.706*Math.PI/180,dec=12.391*Math.PI/180;
export const virgoDistance=16.5*3261560;
export const virgoCentre=equatorialToScene(new Vector3(Math.cos(dec)*Math.cos(ra),Math.cos(dec)*Math.sin(ra),Math.sin(dec)))
  .applyQuaternion(galacticFrame.clone().invert()).multiplyScalar(virgoDistance);
