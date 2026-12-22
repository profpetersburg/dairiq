'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { nairobiDate } from '@/lib/staff-payouts';
import { displayMinor, statementCsv, type MonthlyStatement } from '@/lib/staff-commission-statements';

export function CommissionStatement({staffId,onUnauthorized}:{staffId?:string;onUnauthorized:()=>Promise<void>}){
 const [month,setMonth]=useState(()=>nairobiDate(new Date()).slice(0,7));
 const [statement,setStatement]=useState<MonthlyStatement|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const seq=useRef(0);
 useEffect(()=>()=>{++seq.current;},[]);
 const generate=async()=>{
  if(!month||busy)return;
  const request=++seq.current;setBusy(true);setStatement(null);setError('');
  try{
   const res=staffId?await supabase.rpc('staff_admin_commission_statement',{p_staff_id:staffId,p_period:month+'-01'}):
      await supabase.rpc('get_my_staff_commission_statement',{p_period:month+'-01'});
   if(request!==seq.current)return;
   if(res.error){
    if(res.error.code==='42501'){await onUnauthorized();return;}
    setError(res.error.code==='54000'?'This month exceeds the 5,000-event export limit. Ask an administrator for a full extract.':'Could not generate monthly statement. Refresh your session or try again.');return;
   }
   if(!Array.isArray(res.data?.entries)||res.data.period!==month+'-01')throw Error('Invalid statement');
   setStatement(res.data as MonthlyStatement);
  }catch{if(request===seq.current)setError('Could not generate monthly statement.');}
  finally{if(request===seq.current)setBusy(false);}
 };
 const download=()=>{
  if(!statement)return;
  const blob=new Blob(['\uFEFF',statementCsv(statement)],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');
  a.href=url;a.download='DairiQ-commission-'+statement.staffCode.replace(/[^a-zA-Z0-9-]/g,'')+'-'+month+'.csv';
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 return <section className="space-y-3 rounded-lg border p-3">
  <h3 className="font-semibold">Monthly commission statements</h3>
  <p className="text-sm text-muted-foreground">Download all posted commission activity for a Nairobi calendar month. Payments and recoveries use actual confirmed dates; late reconciliation can update past statements. The accounting balance is not your currently available payout balance.</p>
  <div className="flex flex-wrap items-end gap-2"><div><Label htmlFor="staff-statement-month">Statement month</Label>
   <Input id="staff-statement-month" type="month" max={nairobiDate(new Date()).slice(0,7)} value={month} disabled={busy} onChange={e=>{++seq.current;setMonth(e.target.value);setStatement(null);setError('');}}/>
  </div><Button size="sm" disabled={busy||!month||month>nairobiDate(new Date()).slice(0,7)} onClick={()=>void generate()}>{busy?'Generating…':'Generate statement'}</Button>
  {statement&&<Button size="sm" variant="outline" onClick={download}>Download CSV</Button>}</div>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {statement&&<>
   <p className="text-xs text-muted-foreground">{statement.staffCode} · Generated {new Date(statement.generatedAt).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'})} (Nairobi)</p>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
    {([['Opening balance',statement.openingMinor],['Earned',statement.earnedMinor],['Reversed',statement.reversedMinor],['Paid out',statement.paidMinor],['Recovered',statement.recoveredMinor],['Closing accounting balance',statement.closingMinor]] as [string,string][]).map(([label,value])=><div key={label} className="rounded border p-2"><p className="text-xs text-muted-foreground">{label}</p><p className="font-semibold tabular-nums">{displayMinor(value)}</p></div>)}
   </div>
   <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b"><th className="p-2">Date</th><th className="p-2">Activity</th><th className="p-2">Acquisition</th><th className="p-2">Change</th></tr></thead>
    <tbody>{statement.entries.slice(0,12).map(x=><tr key={x.kind+x.transactionId+x.earningId} className="border-b"><td className="p-2 whitespace-nowrap">{x.date}</td><td className="p-2 capitalize">{x.kind}</td><td className="p-2 capitalize">{x.acquisitionType}</td><td className="p-2 whitespace-nowrap tabular-nums">{displayMinor(x.deltaMinor)}</td></tr>)}</tbody></table></div>
   <p className="text-xs text-muted-foreground">{statement.entries.length===0?'No posted activity this month.':`Showing ${Math.min(12,statement.entries.length)} of ${statement.entries.length} entries. CSV contains every entry.`}</p>
  </>}
 </section>;
}
