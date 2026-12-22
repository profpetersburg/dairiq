'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';

type Kind = 'farmer' | 'driver' | 'vet' | 'supplier';
type Rule = { id: string; acquisition_type: Kind; version: number; threshold: number; rate_bps: number | null; fixed_minor: number | null; created_at: string; approval_state: string; authorized?:boolean; authorized_at?:string };
const labels: Record<Kind,string> = { farmer: 'Farmers', driver: 'Drivers', vet: 'Veterinarians', supplier: 'Suppliers' };
const events: Record<Kind,string> = { farmer: 'First verified paid subscription', driver: 'Completed paid deliveries', vet: 'Paid completed consultations', supplier: 'Completed paid orders' };
const types = Object.keys(labels) as Kind[];
const amount = (rule: Rule) => rule.rate_bps !== null ? (rule.rate_bps/100).toFixed(2)+'%' : 'KSh '+((rule.fixed_minor ?? 0)/100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Parse decimal text to integer basis points or KES minor units without rounding.
function hundredths(value: string) {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole)*100 + Number(fraction.padEnd(2,'0'));
}

export function CommissionRuleEditor({onUnauthorized, onChanged}: {onUnauthorized: () => Promise<void>; onChanged: () => void}) {
  const [rules,setRules] = useState<Rule[]>([]);
  const [kind,setKind] = useState<Kind>('farmer');
  const [threshold,setThreshold] = useState('');
  const [value,setValue] = useState('');
  const [reason,setReason] = useState('');
  const [expected,setExpected] = useState<number | null>(null);
  const [authorizeReason,setAuthorizeReason] = useState('');
  const [status,setStatus] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const sequence = useRef(0);
  const active = useRef(true);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    const token = ++sequence.current;
    setBusy(true);
    setError('');
    try {
      const res = await supabase.rpc('staff_admin_commission_rules');
      if (!active.current || sequence.current !== token) return;
      if (res.error || !Array.isArray(res.data)) {
        setRules([]); setExpected(null); setError('Could not load commission draft rules.');
        if (res.error?.code === '42501') await onUnauthorized();
        return;
      }
      setRules(res.data as Rule[]);
    } catch { if (active.current && token === sequence.current) { setRules([]); setExpected(null); setError('Could not load commission draft rules.'); } }
    finally { if (active.current && token === sequence.current) setBusy(false); }
  }, [onUnauthorized]);

  useEffect(() => {
    active.current = true;
    void refresh();
    return () => { active.current = false; ++sequence.current; };
  }, [refresh]);

  const latest = rules.find(r => r.acquisition_type === kind);
  useEffect(() => {
    setThreshold(latest ? String(latest.threshold) : '');
    setValue(latest ? ((latest.rate_bps ?? latest.fixed_minor ?? 0)/100).toFixed(2) : '');
    setExpected(latest?.version ?? null);
    setReason('');
    setAuthorizeReason('');
  }, [latest]);

  const units = hundredths(value);
  const count = kind === 'farmer' ? 1 : Number(threshold);
  const valid = units !== null && units > 0 && units <= (kind === 'farmer' ? 10000 : 100000000)
    && Number.isInteger(count) && count >= 1 && count <= 1000 && reason.trim().length >= 3;
  const changed = latest && (count !== latest.threshold || units !== (latest.rate_bps ?? latest.fixed_minor));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || !changed || expected === null || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError(''); setStatus('');
    const token = ++sequence.current;
    try {
      const res = await supabase.rpc('staff_admin_create_commission_rule', {
        p_type:kind,p_expected_version:expected,p_threshold:count,
        p_rate_bps:kind==='farmer'?units:null,p_fixed_minor:kind==='farmer'?null:units,p_reason:reason.trim(),
      });
      if (!active.current || token !== sequence.current) return;
      if (res.error) {
        if (res.error.code === '42501') { await onUnauthorized(); return; }
        if (res.error.code === '40001') {
          await refresh();
          if (active.current) setError('Another administrator changed the rule. Review the latest version before saving.');
          return;
        }
        setError('Could not save the draft. Check the amount, threshold and reason.');
        return;
      }
      setStatus('Saved draft version '+res.data+'. No payable commission was created.');
      onChanged();
      await refresh();
    } catch { if (active.current && token === sequence.current) setError('Could not save commission draft. Refresh before retrying.'); }
    finally { inFlight.current=false; if (active.current && token === sequence.current) setBusy(false); }
  };

  const authorize = async () => {
    if (!latest || latest.authorized || authorizeReason.trim().length<3 || busy || inFlight.current) return;
    inFlight.current=true;setBusy(true);setError('');setStatus('');
    const token=++sequence.current;
    try {
      const res=await supabase.rpc('staff_admin_authorize_commission_rule',{p_rule_id:latest.id,p_reason:authorizeReason.trim()});
      if (!active.current || token!==sequence.current) return;
      if (res.error) {if(res.error.code==='42501'){await onUnauthorized();return;}setError('Could not authorize rate version.');return;}
      setStatus('Rate version '+latest.version+' authorized for commercial approval. Payments remain disabled.');
      onChanged();await refresh();
    } catch {if(active.current && token===sequence.current)setError('Could not authorize rule; refresh before retrying.');}
    finally{inFlight.current=false;if(active.current && token===sequence.current)setBusy(false);}
  };

  return <section className="space-y-4 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">Commission rules</h2>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh()}>Refresh rules</Button>
    </div>
    <p className="text-sm text-muted-foreground">Configure draft rates for full commercial activation. Authorize an exact version before commercial earnings approval. Changes affect current estimates, not captured snapshots; payouts remain disabled.</p>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {types.map(type => {
        const rule = rules.find(r => r.acquisition_type === type);
        return <button type="button" key={type} aria-pressed={kind === type} disabled={busy} onClick={() => {setKind(type); setStatus(''); setError('');}} className={'rounded-lg border p-3 text-left '+(kind===type?'border-primary bg-primary/5':'')}>
          <p className="text-sm font-medium">{labels[type]}</p>
          <p className="text-lg font-semibold">{rule ? amount(rule) : '—'}</p>
          <p className="text-xs text-muted-foreground">{rule ? 'Version '+rule.version+' · '+rule.threshold+' qualifying event(s) · '+(rule.authorized?'authorized':'draft') : 'Unavailable'}</p>
        </button>;
      })}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {status && <p role="status" className="text-sm">{status}</p>}
    {latest && !latest.authorized && <div className="space-y-2 rounded-lg border p-3">
      <p className="font-medium">Authorize saved version {latest.version}</p>
      <p className="text-xs text-muted-foreground">Only the saved rate of {amount(latest)} and {latest.threshold} qualifying event(s) is authorized, not any unsaved edits. No payment is initiated.</p>
      <Label htmlFor="rule-authorization-reason">Authorization reason</Label><Input id="rule-authorization-reason" maxLength={500} value={authorizeReason} disabled={busy} onChange={e=>setAuthorizeReason(e.target.value)} />
      <Button size="sm" disabled={busy||authorizeReason.trim().length<3} onClick={()=>void authorize()}>Authorize saved version</Button>
    </div>}
    {latest && <form className="space-y-3" onSubmit={save}>
      <p className="font-medium">{labels[kind]} · {events[kind]}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="rule-amount">{kind==='farmer'?'Commission rate (%)':'One-time commission (KSh)'}</Label><Input id="rule-amount" inputMode="decimal" required disabled={busy} value={value} onChange={e=>setValue(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="rule-threshold">Qualifying events required</Label><Input id="rule-threshold" type="number" min={1} max={1000} step={1} required disabled={busy || kind==='farmer'} value={kind==='farmer'?'1':threshold} onChange={e=>setThreshold(e.target.value)} /></div>
      </div>
      <div className="space-y-1"><Label htmlFor="rule-reason">Reason for change (audit)</Label><Input id="rule-reason" required minLength={3} maxLength={500} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)} /></div>
      <Button disabled={busy || !valid || !changed}>Save new draft version</Button>
      <details className="text-sm">
        <summary className="cursor-pointer">Recent version history</summary>
        <ul className="mt-2 space-y-1">{rules.filter(r=>r.acquisition_type===kind).map(r=><li key={r.id}>v{r.version} · {amount(r)} · {r.threshold} event(s) · {new Date(r.created_at).toLocaleDateString('en-KE')} · {r.authorized?'authorized':'draft'}</li>)}</ul>
      </details>
    </form>}
  </section>;
}
