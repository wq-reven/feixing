// Presets set the maximum output and the budget for optional detail maps.
// The sky and the small overview textures have a separate, fixed footprint.
export const profiles=[
  {id:'low',name:'低',sky:768,detail:768,cache:20,dpr:1,pixels:1500000,motion:950000},
  {id:'medium',name:'中',sky:1280,detail:1536,cache:56,dpr:1.5,pixels:2700000,motion:1350000},
  {id:'high',name:'高',sky:2304,detail:4096,cache:112,dpr:2,pixels:4200000,motion:1700000},
  {id:'ultra',name:'超高清',sky:2304,detail:4096,cache:192,dpr:2.5,pixels:8300000,motion:2400000}
];

const key='solar.viewer.quality';
// Keep the current framing if connection or quality changes during a close-up.
export function earthZoomLimit(profile,zoom,goal){
  const detailed=profile.id==='high'||profile.id==='ultra';
  return detailed&&navigator.onLine?1024:Math.max(64,1/Math.min(zoom,goal));
}
export function preferredQuality(){
  let saved;
  try{saved=localStorage.getItem(key)}catch{}
  return profiles.find(p=>p.id===saved)??profiles.at(-1);
}
export function rememberQuality(profile){
  try{localStorage.setItem(key,profile.id)}catch{}
}
