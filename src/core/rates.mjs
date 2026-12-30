// Keep the simulation clock in days per real second. Persist that value
// rather than a menu position, which can change between releases.
export const realTime=1/86400;
export const rates=[realTime,1/1440,5/1440,10/1440,30/1440,1/24,6/24,12/24,1,3,30,90,365];
export const defaultRateIndex=rates.indexOf(realTime);
export function rateName(days){
  if(days===realTime)return '实时 1 秒 / 秒';
  const unit=days<1/24?Math.round(days*1440)+' 分钟':days<1?Math.round(days*24)+' 小时':days+' 天';
  return unit+' / 秒';
}

const legacyRates=[1/1440,1/24,.25,1,3,7,15,30,90,365,1095];
export function savedRate(view){
  if(view.daysPerSecond!==undefined)return rates.indexOf(view.daysPerSecond);
  if(!Number.isInteger(view.rate))return -1;
  const previous=legacyRates[view.rate];
  // A discontinued speed returns to the next slower available setting.
  return rates.findLastIndex(days=>days<=previous);
}
