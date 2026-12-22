export type StatementEntry = { date:string; recordedAt:string; kind:'earned'|'reversed'|'paid'|'recovered'; earningId:string; transactionId:string;
 acquisitionType:string; amountMinor:string; deltaMinor:string; method:string|null; reference:string|null; batchPeriod:string|null };
export type MonthlyStatement = { period:string; currency:'KES'; generatedAt:string; staffCode:string; staffName:string;
 openingMinor:string; earnedMinor:string; reversedMinor:string; paidMinor:string; recoveredMinor:string; closingMinor:string; entries:StatementEntry[] };

// The RPC returns integer text: never round monetary statement values through JS Number.
export function decimalMinor(value:string):string {
 if(!/^-?\d+$/.test(value))throw new Error('Invalid statement amount');
 const negative=value.startsWith('-'); const digits=(negative?value.slice(1):value).replace(/^0+(?=\d)/,'').padStart(3,'0');
 return (negative&&digits!=='000'?'-':'')+digits.slice(0,-2)+'.'+digits.slice(-2);
}
export function displayMinor(value:string):string {
 const [whole,fraction]=decimalMinor(value).split('.');
 return 'KES '+whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+fraction;
}
function cell(value:string|null|undefined):string {
 let text=value??'';
 // Protect spreadsheets from formula execution, including leading whitespace/control chars.
 if(/^[\s\u0000-\u001f]*[=+\-@]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;
 return '"'+text.replace(/"/g,'""')+'"';
}
export function statementCsv(s:MonthlyStatement):string {
 const header='staff_code,staff_name,month,generated_at,effective_date,recorded_at,event,acquisition_type,earning_id,transaction_id,payout_batch_month,method,reference,currency,amount_kes,balance_change_kes';
 const prefix=[s.staffCode,s.staffName,s.period.slice(0,7),s.generatedAt].map(cell).join(',');
 const row=(fields:(string|null)[],amount:string,delta:string|null)=>prefix+','+fields.map(cell).join(',')+',KES,'+decimalMinor(amount)+','+(delta===null?'':decimalMinor(delta));
 const balance=(kind:string,value:string)=>row([null,null,kind,null,null,null,null,null,null],value,null);
 return [header,balance('opening_balance',s.openingMinor),
  ...s.entries.map(x=>row([x.date,x.recordedAt,x.kind,x.acquisitionType,x.earningId,x.transactionId,x.batchPeriod?.slice(0,7)??null,x.method,x.reference],x.amountMinor,x.deltaMinor)),
  balance('closing_balance',s.closingMinor)].join('\r\n')+'\r\n';
}
