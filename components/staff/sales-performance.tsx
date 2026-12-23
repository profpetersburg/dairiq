'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { formatPerformanceKes, performanceConversion, nairobiPerformanceMonth, validPerformanceMonth } from '@/lib/staff-sales-performance';

type Metrics = {
  referred: number; qualified: number; unconfigured: number;
  firstSubscriptionMinor: string; firstSalesCount:number; firstSalesMinor:string; earnedMinor: string; reversedMinor: string; paidMinor: string; recoveredMinor: string;
};
type Category = Metrics & { acquisitionType: 'farmer'|'driver'|'vet'|'supplier'; threshold: number|null };
type StaffRow = Metrics & { id:string; staffCode:string; displayName:string; territory:string|null; status:string };
type Report = { period:string; asOf:string; currency:'KES'; summary:Metrics; categories:Category[]; totalStaff:number; staff:StaffRow[] };
const labels = { farmer:'Farmers', driver:'Drivers', vet:'Veterinarians', supplier:'Suppliers' };
const activity = { farmer:'verified first subscription', driver:'verified completed deliveries', vet:'paid completed consultations', supplier:'paid completed orders' };
const pageSize=25;

function Metric({label,value,detail}:{label:string;value:string|number;detail?:string}){
  return <div data-staff-metric className="min-w-0 space-y-1 rounded-tile border bg-background p-3">
    <p className="text-xs font-medium text-muted-foreground">{label}</p>
    <p className="break-words font-display text-2xl font-bold tracking-tight tabular-nums">{value}</p>
    {detail&&<p className="text-xs text-muted-foreground">{detail}</p>}
  </div>;
}

export function StaffSalesPerformance({admin=false,onUnauthorized}:{admin?:boolean;onUnauthorized:()=>Promise<void>}){
  const [month,setMonth]=useState(nairobiPerformanceMonth);
  const [offset,setOffset]=useState(0);
  const [selected,setSelected]=useState<{id:string;name:string}|null>(null);
  const [revision,setRevision]=useState(0);
  const [snapshot,setSnapshot]=useState<{key:string;report:Report}|null>(null);
  const [error,setError]=useState<{key:string;message:string}|null>(null);
  const valid=validPerformanceMonth(month);
  const key=[admin,month,selected?.id??'',offset,revision].join(':');
  const report=snapshot?.key===key?snapshot.report:null;
  const failure=error?.key===key?error.message:'';
  const loading=valid&&!report&&!failure;

  useEffect(()=>{
    if(!valid)return;
    let active=true;
    const fetchReport=async()=>{
      try{
        const args={p_period:month+'-01'};
        const response=admin?await supabase.rpc('staff_admin_sales_performance',{...args,p_staff_id:selected?.id??null,p_limit:pageSize,p_offset:offset}):
          await supabase.rpc('get_my_staff_sales_performance',args);
        if(!active)return;
        if(response.error||response.data?.period!==args.p_period||!response.data?.summary||!Array.isArray(response.data?.categories)||!Array.isArray(response.data?.staff)){
          setSnapshot(null);
          setError({key,message:'Could not load the performance report. Refresh or select another month.'});
          if(response.error?.code==='42501')await onUnauthorized();
          return;
        }
        setError(null);setSnapshot({key,report:response.data as Report});
      }catch{
        if(active){setSnapshot(null);setError({key,message:'Could not load the performance report. Try again.'});}
      }
    };
    void fetchReport();
    return()=>{active=false;};
  },[admin,month,selected?.id,offset,key,valid,onUnauthorized]);

  return <section className="space-y-4 rounded-xl border bg-card p-4" aria-label="Sales performance">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">{admin?'Staff sales performance':'My sales performance'}</h2>
        {admin&&selected&&<div className="mt-1 flex flex-wrap items-center gap-2"><span className="break-words text-sm font-medium">{selected.name}</span><Button variant="outline" size="sm" onClick={()=>{setSelected(null);setOffset(0);}}>All staff</Button></div>}
        <p className="text-xs text-muted-foreground">Nairobi calendar month · Kenyan shillings</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0"><Label htmlFor={admin?'team-performance-month':'my-performance-month'}>Reporting month</Label>
          <Input id={admin?'team-performance-month':'my-performance-month'} type="month" min="2000-01" max={nairobiPerformanceMonth()} value={month}
            onChange={event=>{setMonth(event.target.value);setOffset(0);}} className="w-auto max-w-full" />
        </div>
        <Button variant="outline" size="sm" disabled={loading||!valid} onClick={()=>setRevision(n=>n+1)}>Refresh report</Button>
      </div>
    </div>
    {!valid&&<p role="alert" className="text-sm text-destructive">Select a valid month up to the current month.</p>}
    {loading&&<p role="status" className="text-sm text-muted-foreground">Loading performance…</p>}
    {failure&&<p role="alert" className="text-sm text-destructive">{failure}</p>}
    {report&&<>
      <div className="space-y-2">
        <h3 className="font-medium">Referral conversion</h3>
        <p className="text-xs text-muted-foreground">Accounts attributed during this month, assessed against today’s qualification rules and verified activity. Past months can change as accounts qualify or activity is refunded.</p>
        <div data-staff-metrics className="grid gap-3">
          <Metric label="New referrals" value={report.summary.referred}/>
          <Metric label="Currently qualified" value={report.summary.qualified}/>
          <Metric label="Conversion" value={performanceConversion(report.summary.qualified,report.summary.referred)}/>
          <Metric label="Qualified first subscription value" value={formatPerformanceKes(report.summary.firstSubscriptionMinor)} detail="Farmer cohort only; gross payment value, not commission."/>
        </div>
        {report.summary.unconfigured>0&&<p role="alert" className="text-xs text-muted-foreground">{report.summary.unconfigured} referrals have no current qualification rule; conversion includes all referrals.</p>}
        {report.summary.referred===0&&<p className="text-sm text-muted-foreground">No referrals were attributed in this month.</p>}
        <div data-staff-metrics="detail" className="grid gap-3">
          {report.categories.map(c=>{
            const rate=c.referred?Math.min(100,Math.max(0,100*c.qualified/c.referred)):0;
            return <div key={c.acquisitionType} data-staff-metric className="min-w-0 space-y-2 rounded-tile border bg-background p-3">
              <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-semibold">{labels[c.acquisitionType]}</h4><span className="text-xs font-medium tabular-nums">{performanceConversion(c.qualified,c.referred)}</span></div>
              <p className="text-sm tabular-nums"><span className="font-semibold">{c.qualified}</span> of {c.referred} qualified</p>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={labels[c.acquisitionType]+' conversion'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rate)}>
                <div className="h-full rounded-full bg-primary" style={{width:rate+'%'}}/>
              </div>
              <p className="text-xs text-muted-foreground">{c.threshold===null?'Qualification rule unavailable':c.threshold+' '+activity[c.acquisitionType]}</p>
              <div className="grid grid-cols-2 gap-2 border-t pt-2 text-xs">
                <div><p className="text-muted-foreground">Approved this month</p><p className="break-words font-medium">{formatPerformanceKes(c.earnedMinor)}</p></div>
                <div><p className="text-muted-foreground">Paid this month</p><p className="break-words font-medium">{formatPerformanceKes(c.paidMinor)}</p></div>
              </div>
            </div>;
          })}
        </div>
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">First subscription sales this month</h3>
        <p className="text-xs text-muted-foreground">Currently verified first farmer subscription payments dated in this month, even when the farmer was referred earlier. Renewals and refunded first payments are excluded.</p>
        <div data-staff-metrics className="grid gap-3">
          <Metric label="New paying farms" value={report.summary.firstSalesCount}/>
          <Metric label="Gross first subscription sales" value={formatPerformanceKes(report.summary.firstSalesMinor)}/>
        </div>
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">Commission activity this month</h3>
        <p className="text-xs text-muted-foreground">Ledger movements dated within the selected month, including older referrals. Approved is gross before reversals; paid and recovered are separately confirmed external transactions. For outstanding balances and holds, use the commission ledger.</p>
        <div data-staff-metrics className="grid gap-3">
          <Metric label="Gross approved" value={formatPerformanceKes(report.summary.earnedMinor)}/>
          <Metric label="Reversed" value={formatPerformanceKes(report.summary.reversedMinor)}/>
          <Metric label="Confirmed paid" value={formatPerformanceKes(report.summary.paidMinor)}/>
          <Metric label="Confirmed recovered" value={formatPerformanceKes(report.summary.recoveredMinor)}/>
        </div>
      </div>
      {admin&&!selected&&<div className="space-y-2">
        <h3 className="font-medium">Performance by staff ({report.totalStaff})</h3>
        <p className="text-xs text-muted-foreground">Includes invited and deactivated staff to retain the history. Select a staff member to view their breakdown. Team totals include every page.</p>
        {report.staff.length===0&&<p className="text-sm text-muted-foreground">No staff records on this page.</p>}
        {report.staff.map(s=><article key={s.id} className="grid items-center gap-3 rounded-lg border p-3 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_auto]">
          <div className="min-w-0"><p className="break-words font-medium">{s.displayName}</p><p className="break-words text-xs text-muted-foreground">{s.staffCode} · {s.status}{s.territory?' · '+s.territory:''}</p></div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div><p className="text-xs text-muted-foreground">Referrals / qualified</p><p className="tabular-nums">{s.referred} / {s.qualified}</p></div>
            <div><p className="text-xs text-muted-foreground">Conversion</p><p>{performanceConversion(s.qualified,s.referred)}</p></div>
            <div><p className="text-xs text-muted-foreground">New paying farms</p><p className="tabular-nums">{s.firstSalesCount}</p></div>
            <div><p className="text-xs text-muted-foreground">First subscription sales</p><p className="break-words">{formatPerformanceKes(s.firstSalesMinor)}</p></div>
            <div><p className="text-xs text-muted-foreground">Gross approved</p><p className="break-words">{formatPerformanceKes(s.earnedMinor)}</p></div>
            <div><p className="text-xs text-muted-foreground">Confirmed paid</p><p className="break-words">{formatPerformanceKes(s.paidMinor)}</p></div>
          </div>
          <Button size="sm" variant="outline" onClick={()=>{setSelected({id:s.id,name:s.displayName});setOffset(0);}}>View performance</Button>
        </article>)}
        <div className="flex items-center justify-between gap-2">
          <Button size="sm" variant="outline" disabled={offset===0} onClick={()=>setOffset(n=>Math.max(0,n-pageSize))}>Previous</Button>
          <p className="text-xs text-muted-foreground">{report.totalStaff?Math.min(offset+1,report.totalStaff):0}–{Math.min(offset+report.staff.length,report.totalStaff)} of {report.totalStaff}</p>
          <Button size="sm" variant="outline" disabled={offset+pageSize>=report.totalStaff} onClick={()=>setOffset(n=>n+pageSize)}>Next</Button>
        </div>
      </div>}
      <p className="text-xs text-muted-foreground">Qualification checked {new Date(report.asOf).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'})} (Nairobi time).</p>
    </>}
  </section>;
}
