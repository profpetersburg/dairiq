'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { nairobiPerformanceMonth } from '@/lib/staff-sales-performance';
import { parseTargetCount,targetAchievement,targetPlanningHorizon,validTargetMonth } from '@/lib/staff-sales-targets';

type Kind='farmer'|'driver'|'vet'|'supplier';
type Totals={target:number;actual:number;remaining:number;configured:number};
type Change={revision:number;target:number|null;reason:string;setAt:string;setBy:string};
type Category=Totals&{acquisitionType:Kind;revision:number;threshold:number|null;ruleVersion:number|null;setAt:string|null;history:Change[]};
type Staff=Totals&{id:string;staffCode:string;displayName:string;status:string;territory:string|null};
type Report={period:string;asOf:string;editable:boolean;summary:Totals&{targetedStaff:number};categories:Category[];totalStaff:number;staff:Staff[]};
type Edit={kind:Kind;revision:number;remove:boolean;count:string;reason:string};
const labels={farmer:'Farmers',driver:'Drivers',vet:'Veterinarians',supplier:'Suppliers'};
const events={farmer:'verified first subscription',driver:'verified completed deliveries',vet:'paid completed consultations',supplier:'paid completed orders'};
const pageSize=25;
const number=(value:number)=>new Intl.NumberFormat('en-KE').format(value);
const date=(value:string)=>new Date(value).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'});

function TargetProgress({totals,label}:{totals:Totals;label:string}){
  if(!totals.configured)return <p className="text-sm text-muted-foreground">No target set</p>;
  const percent=totals.target?Math.min(100,Math.max(0,100*totals.actual/totals.target)):0;
  return <div className="space-y-2">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <p className="text-sm tabular-nums"><span className="text-xl font-semibold">{number(totals.actual)}</span> / {number(totals.target)} achieved</p>
      <span className="font-semibold tabular-nums">{targetAchievement(totals.actual,totals.target)}</span>
    </div>
    <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
      <div className="h-full rounded-full bg-primary" style={{width:percent+'%'}}/>
    </div>
    <p className="text-xs text-muted-foreground">{totals.remaining===0?'Target achieved':number(totals.remaining)+' remaining'}</p>
  </div>;
}

export function StaffSalesTargets({admin=false,onUnauthorized}:{admin?:boolean;onUnauthorized:()=>Promise<void>}){
  const [month,setMonth]=useState(nairobiPerformanceMonth);
  const [offset,setOffset]=useState(0);
  const [selected,setSelected]=useState<{id:string;name:string}|null>(null);
  const [reload,setReload]=useState(0);
  const [snapshot,setSnapshot]=useState<{key:string;report:Report}|null>(null);
  const [failure,setFailure]=useState<{key:string;message:string}|null>(null);
  const [notice,setNotice]=useState('');
  const [edit,setEdit]=useState<Edit|null>(null);
  const [busy,setBusy]=useState(false);
  const mounted=useRef(false);
  const writing=useRef(false);
  const valid=validTargetMonth(month);
  const key=[admin,month,selected?.id??'',offset,reload].join(':');
  const report=snapshot?.key===key?snapshot.report:null;
  const error=failure?.key===key?failure.message:'';
  const loading=valid&&!report&&!error;

  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(!valid)return;
    let active=true;
    const fetchReport=async()=>{
      try{
        const args={p_period:month+'-01'};
        const response=admin?await supabase.rpc('staff_admin_monthly_targets',{...args,p_staff_id:selected?.id??null,p_limit:pageSize,p_offset:offset}):
          await supabase.rpc('get_my_staff_monthly_targets',args);
        if(!active)return;
        if(response.error||response.data?.period!==args.p_period||!response.data?.summary||!Array.isArray(response.data?.categories)||!Array.isArray(response.data?.staff)){
          setSnapshot(null);setFailure({key,message:'Could not load sales targets. Refresh and check access.'});
          if(response.error?.code==='42501')await onUnauthorized();
          return;
        }
        setFailure(null);setSnapshot({key,report:response.data as Report});
      }catch{if(active){setSnapshot(null);setFailure({key,message:'Could not load sales targets. Try again.'});}}
    };
    void fetchReport();
    return()=>{active=false;};
  },[admin,month,selected?.id,offset,key,valid,onUnauthorized]);

  const resetEdit=()=>{setEdit(null);setNotice('');};
  const refresh=()=>{resetEdit();setReload(n=>n+1);};
  const changed=(value:string)=>{resetEdit();setMonth(value);setOffset(0);};
  const validCount=edit?.remove?null:parseTargetCount(edit?.count??'');
  const canSave=Boolean(admin&&selected&&report?.editable&&edit&&edit.reason.trim().length>=3&&(edit.remove||validCount!==null)&&!busy&&!loading);
  const save=async()=>{
    if(!canSave||!selected||!edit||writing.current)return;
    writing.current=true;setBusy(true);setNotice('');
    try{
      const response=await supabase.rpc('staff_admin_set_monthly_target',{
        p_staff_id:selected.id,p_period:month+'-01',p_acquisition_type:edit.kind,p_target_count:edit.remove?null:validCount,
        p_expected_revision:edit.revision,p_reason:edit.reason.trim()
      });
      if(!mounted.current)return;
      setEdit(null);setReload(n=>n+1);
      if(response.error){
        if(response.error.code==='42501'){setNotice('Administrator access needs rechecking.');await onUnauthorized();return;}
        setNotice(response.error.code==='40001'?'Target changed since it was loaded. Review the refreshed target before editing.':'Target was not confirmed. Check the refreshed report before retrying.');
        return;
      }
      setNotice(edit.remove?'Target removed for this month. Previous revisions are retained.':'Target saved. Previous revisions are retained.');
    }catch{if(mounted.current){setEdit(null);setReload(n=>n+1);setNotice('Could not confirm the save. Check the refreshed report before retrying.');}}
    finally{writing.current=false;if(mounted.current)setBusy(false);}
  };

  return <section className="space-y-4 rounded-xl border bg-card p-4" aria-label="Sales targets">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">{admin?'Staff sales targets':'My sales targets'}</h2>
        {admin&&selected&&<div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="break-words text-sm font-medium">{selected.name}</span>
          <Button size="sm" variant="outline" disabled={busy} onClick={()=>{resetEdit();setSelected(null);setOffset(0);}}>All staff</Button>
        </div>}
        <p className="text-xs text-muted-foreground">Nairobi calendar month · verified referral cohorts</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0"><Label htmlFor={admin?'team-target-month':'my-target-month'}>Target month</Label>
          <Input id={admin?'team-target-month':'my-target-month'} type="month" min="2000-01" max={targetPlanningHorizon()} value={month} disabled={busy}
            onChange={event=>changed(event.target.value)} className="w-auto max-w-full"/>
        </div>
        <Button size="sm" variant="outline" disabled={busy||loading||!valid} onClick={refresh}>Refresh targets</Button>
      </div>
    </div>
    <p className="text-sm text-muted-foreground">Targets count referrals made during the selected month that meet the saved qualification threshold today. Later qualifying activity and refunds can change achievement, including previous months. Targets do not automatically approve commissions or trigger payments.</p>
    {!valid&&<p role="alert" className="text-sm text-destructive">Select a valid month through the next 12 months.</p>}
    {loading&&<p role="status" className="text-sm text-muted-foreground">Loading targets…</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {notice&&<p role="status" className="rounded border p-2 text-sm">{notice}</p>}
    {report&&<>
      <div className="rounded-lg border bg-muted/20 p-3">
        <h3 className="mb-2 font-medium">Overall achievement</h3>
        <TargetProgress totals={report.summary} label="Overall target achievement"/>
        {admin&&!selected&&<p className="mt-2 text-xs text-muted-foreground">{report.summary.targetedStaff} of {report.totalStaff} staff have targets. Overall progress includes assigned targets only; remaining adds each individual target gap, so surplus in one category cannot cancel another shortfall.</p>}
        {(!admin||selected)&&report.summary.configured===0&&<p className="mt-1 text-xs text-muted-foreground">No targets have been assigned for this month.</p>}
      </div>
      <div data-staff-metrics="detail" className="grid gap-3">
        {report.categories.map(c=><article key={c.acquisitionType} data-staff-metric className="min-w-0 space-y-3 rounded-tile border bg-background p-3">
          <h3 className="font-semibold">{labels[c.acquisitionType]}</h3>
          <TargetProgress totals={c} label={labels[c.acquisitionType]+' target achievement'}/>
          {admin&&!selected?<p className="text-xs text-muted-foreground">{c.configured} staff with an assigned {labels[c.acquisitionType].toLowerCase()} target</p>:
            c.threshold!==null&&<p className="text-xs text-muted-foreground">Pinned qualification: {c.threshold} {events[c.acquisitionType]} · rule v{c.ruleVersion}</p>}
          {admin&&selected&&report.editable&&<div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={()=>{setNotice('');setEdit({kind:c.acquisitionType,revision:c.revision,remove:false,count:c.configured?String(c.target):'',reason:''});}}>{c.configured?'Edit target':'Set target'}</Button>
            {c.configured>0&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>{setNotice('');setEdit({kind:c.acquisitionType,revision:c.revision,remove:true,count:'',reason:''});}}>Remove target</Button>}
          </div>}
          {admin&&selected&&edit?.kind===c.acquisitionType&&report.editable&&<form className="space-y-2 rounded border bg-muted/20 p-3" onSubmit={event=>{event.preventDefault();void save();}}>
            <p className="text-sm font-medium">{edit.remove?'Remove this target?':'Set monthly target'}</p>
            {!edit.remove&&<div><Label htmlFor="target-count">Number of qualified referrals</Label>
              <Input id="target-count" inputMode="numeric" value={edit.count} maxLength={7} disabled={busy} required onChange={event=>setEdit(old=>old?{...old,count:event.target.value}:null)}/>
              <p className="text-xs text-muted-foreground">Whole number, 1–1,000,000.</p>
            </div>}
            <Label htmlFor="target-reason">Reason for change</Label><Input id="target-reason" required value={edit.reason} maxLength={500} disabled={busy}
              onChange={event=>setEdit(old=>old?{...old,reason:event.target.value}:null)}/>
            <div className="flex flex-wrap gap-2"><Button size="sm" disabled={!canSave}>{edit.remove?'Confirm removal':'Save target'}</Button>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={resetEdit}>Cancel</Button></div>
          </form>}
          {admin&&selected&&c.history.length>0&&<details className="text-xs"><summary className="cursor-pointer font-medium">Target revision history ({c.revision})</summary>
            <ul className="mt-2 space-y-2">{c.history.map(h=><li key={h.revision} className="space-y-1 border-t pt-2 break-words">
              <p className="font-medium">Revision {h.revision} · {h.target===null?'Removed':number(h.target)}</p>
              <p>{date(h.setAt)} (Nairobi)</p><p>{h.reason}</p><p className="text-muted-foreground break-all">Recorded by {h.setBy}</p>
            </li>)}</ul>
            {c.revision>c.history.length&&<p className="mt-2 text-muted-foreground">Showing the latest {c.history.length} revisions. Earlier revisions remain in the audit history.</p>}
          </details>}
        </article>)}
      </div>
      {admin&&selected&&!report.editable&&<p className="text-sm text-muted-foreground">This month or staff record is read-only. Closed-month targets and deactivated staff history cannot be changed.</p>}
      {admin&&!selected&&<div className="space-y-2">
        <h3 className="font-medium">Targets by staff</h3>
        {report.staff.length===0&&<p className="text-sm text-muted-foreground">No staff records on this page.</p>}
        {report.staff.map(s=><article key={s.id} className="grid items-center gap-3 rounded-lg border p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_auto]">
          <div className="min-w-0"><p className="break-words font-medium">{s.displayName}</p><p className="break-words text-xs text-muted-foreground">{s.staffCode} · {s.status}{s.territory?' · '+s.territory:''}</p><p className="text-xs text-muted-foreground">{s.configured} of 4 target categories assigned</p></div>
          <TargetProgress totals={s} label={s.displayName+' target achievement'}/>
          <Button size="sm" variant="outline" disabled={busy} onClick={()=>{resetEdit();setSelected({id:s.id,name:s.displayName});setOffset(0);}}>View targets</Button>
        </article>)}
        <div className="flex items-center justify-between gap-2">
          <Button size="sm" variant="outline" disabled={busy||offset===0} onClick={()=>setOffset(n=>Math.max(0,n-pageSize))}>Previous</Button>
          <p className="text-xs text-muted-foreground">{report.totalStaff?Math.min(offset+1,report.totalStaff):0}–{Math.min(offset+report.staff.length,report.totalStaff)} of {report.totalStaff}</p>
          <Button size="sm" variant="outline" disabled={busy||offset+pageSize>=report.totalStaff} onClick={()=>setOffset(n=>n+pageSize)}>Next</Button>
        </div>
      </div>}
      <p className="text-xs text-muted-foreground">Qualification checked {date(report.asOf)} (Nairobi).</p>
    </>}
  </section>;
}
