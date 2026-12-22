// Planning is bounded by the current Nairobi month plus 12 months.
export function targetPlanningHorizon(now=new Date()):string {
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit'}).formatToParts(now);
  const year=Number(parts.find(p=>p.type==='year')?.value);
  const month=parts.find(p=>p.type==='month')?.value;
  return String(year+1)+'-'+month;
}
export function validTargetMonth(value:string,now=new Date()):boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)&&value>='2000-01'&&value<=targetPlanningHorizon(now);
}
export function parseTargetCount(value:string):number|null {
  if (!/^[1-9][0-9]{0,6}$/.test(value)) return null;
  const result=Number(value);
  return result<=1000000?result:null;
}
export function targetAchievement(actual:number,target:number):string {
  return target>0?(actual/target*100).toFixed(1)+'%':'—';
}
