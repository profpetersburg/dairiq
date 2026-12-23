// Exact KES minor-unit display, including values greater than JS safe integer range.
export function formatPerformanceKes(value:string):string {
  if (!/^\d+$/.test(value)) return 'Unavailable';
  const digits=value.replace(/^0+(?=\d)/,'').padStart(3,'0');
  const whole=digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,',');
  return 'KSh '+whole+'.'+digits.slice(-2);
}
export function performanceConversion(qualified:number,referred:number):string {
  return referred>0 ? (qualified/referred*100).toFixed(1)+'%' : '—';
}
export function nairobiPerformanceMonth(now=new Date()):string {
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit'}).formatToParts(now);
  return parts.find(p=>p.type==='year')?.value+'-'+parts.find(p=>p.type==='month')?.value;
}
export function validPerformanceMonth(value:string,now=new Date()):boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)&&value>='2000-01'&&value<=nairobiPerformanceMonth(now);
}
