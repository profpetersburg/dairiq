export const nairobiDate=(value:Date)=>{
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value);
  const part=(name:string)=>parts.find(p=>p.type===name)?.value||'';
  return part('year')+'-'+part('month')+'-'+part('day');
};



// Parse decimal currency as integer minor units, avoiding floating point rounding.
export function minorUnits(value:string):number|null {
  if(!/^\d{1,10}(\.\d{1,2})?$/.test(value))return null;
  const [whole,fraction='']=value.split('.');
  const amount=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  return Number.isSafeInteger(amount)&&amount>0&&amount<=999999999999?amount:null;
}
export function amountInput(minor:number){return (minor/100).toFixed(2);}


// A reservation request ID remains reusable only until the exact attempt is observed.
export function hasRecordedRequest(requestId:string|null,entries:readonly {id:string}[]):boolean {
  return requestId!==null&&entries.some(entry=>entry.id===requestId);
}
