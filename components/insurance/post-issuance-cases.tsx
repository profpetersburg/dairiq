'use client';
import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Send, ShieldCheck, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
type CaseRow = { id:string; modela_case_id:string; kind:string; summary:string; status:string; insurer_reference:string|null; created_at:string };
export function PostIssuanceCases({ applicationId, modelaStatus }: { applicationId:string; modelaStatus:string|null }) {
 const [cases,setCases]=useState<CaseRow[]>([]), [kind,setKind]=useState('claim'), [summary,setSummary]=useState(''), [busy,setBusy]=useState(''), [loading,setLoading]=useState(true), [partnerReference,setPartnerReference]=useState(''), [followUp,setFollowUp]=useState('');
 const isStaging=(process.env.NEXT_PUBLIC_SUPABASE_URL||'').includes('qggzkwovufvxcqyuxzla');
 const invoke=async(action:string,payload:Record<string,unknown>={})=>{
  const {data:{session}}=await supabase.auth.getSession(); if(!session) throw new Error('Please sign in again.');
  const response=await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL+'/functions/v1/modela-post-issuance/'+action,{method:'POST',headers:{Authorization:'Bearer '+session.access_token,apikey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,'Content-Type':'application/json'},body:JSON.stringify({application_id:applicationId,...payload})});
  const data=await response.json().catch(()=>({})); if(!response.ok) throw new Error(data.error||'Modela servicing request failed.'); return data;
 };
 const load=useCallback(async()=>{
  if(!isStaging||!['issued','active','expired'].includes(String(modelaStatus||'').toLowerCase())){setLoading(false);return;}
  setLoading(true); try{await invoke('sync-events'); const result=await invoke('list-cases');setCases(result.cases||[]);}catch(e){toast.error((e as Error).message);}finally{setLoading(false);}
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[applicationId,modelaStatus,isStaging]);
 useEffect(()=>{load();},[load]);
 const create=async()=>{setBusy('create');try{await invoke('create-case',{kind,summary,partner_reference:partnerReference});setSummary('');toast.success('Servicing request submitted to Modela sandbox.');await load();}catch(e){toast.error((e as Error).message);}finally{setBusy('');}};
 const advance=async(item:CaseRow)=>{const next:Record<string,string>={received:'reviewing',reviewing:'information_required',information_required:'sent_to_insurer',sent_to_insurer:'closed'};const target=next[item.status];if(!target)return;setBusy(item.id);try{await invoke('advance-case',{case_id:item.modela_case_id,next_status:target});toast.success('Sandbox case advanced to '+target.replace(/_/g,' ')+'.');await load();}catch(e){toast.error((e as Error).message);}finally{setBusy('');}};
 const submitFollowUp=async(item:CaseRow)=>{if(followUp.trim().length<10)return;setBusy(item.id+'-followup');try{await invoke('create-case',{kind:'support',summary:'Follow-up for Modela service case '+item.modela_case_id+': '+followUp.trim(),partner_reference:item.modela_case_id});setFollowUp('');toast.success('Follow-up submitted as a linked support case.');await load();}catch(e){toast.error((e as Error).message);}finally{setBusy('');}};
 const expire=async()=>{setBusy('expire');try{await invoke('expire-order');toast.success('Modela sandbox expiry requested. Refresh policy status to verify.');await load();}catch(e){toast.error((e as Error).message);}finally{setBusy('');}};
 if(!isStaging||!['issued','active','expired'].includes(String(modelaStatus||'').toLowerCase()))return null;
 return <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4"/>Policy servicing and claims intake</CardTitle></CardHeader><CardContent className="space-y-4">
  <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground"><strong>Geminia Insurance is the insurer</strong> and retains underwriting, policy and claims decisions. Modela receives and routes servicing requests. DairiQ provides this farmer-facing experience. Issued policies cannot be amended or cancelled directly here.</div>
  <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1"><Label>Request type</Label><Select value={kind} onValueChange={setKind}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="claim">Report a claim (FNOL)</SelectItem><SelectItem value="cancellation">Cancellation request</SelectItem><SelectItem value="renewal">Renewal request</SelectItem><SelectItem value="support">Amendment / livestock change / suspension enquiry</SelectItem></SelectContent></Select></div><div className="space-y-1"><Label>Partner reference (optional)</Label><Input value={partnerReference} onChange={e=>setPartnerReference(e.target.value)} placeholder="Your reference"/></div></div>
  <div className="space-y-1"><Label>Describe the request</Label><Textarea value={summary} onChange={e=>setSummary(e.target.value)} placeholder="Provide the relevant details. Do not include payment card or bank credentials." rows={3}/></div>
  <Button onClick={create} disabled={!!busy||summary.trim().length<10} className="w-full">{busy==='create'?<Loader2 className="h-4 w-4 mr-2 animate-spin"/>:<Send className="h-4 w-4 mr-2"/>}Submit servicing request</Button>
  <div className="flex items-center justify-between"><p className="text-sm font-medium">Submitted requests</p><Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="h-3.5 w-3.5 mr-1"/>Refresh from Modela</Button></div>
  {loading?<Loader2 className="h-5 w-5 animate-spin"/>:cases.length===0?<p className="text-xs text-muted-foreground">No servicing cases recorded.</p>:<div className="space-y-2">{cases.map(item=><div key={item.id} className="rounded-lg border p-3 space-y-2"><div className="flex items-center justify-between gap-2"><span className="font-medium text-sm capitalize">{item.kind.replace('_',' ')}</span><Badge variant="outline">{item.status.replace(/_/g,' ')}</Badge></div><p className="text-xs text-muted-foreground">{item.summary}</p>{item.insurer_reference&&<p className="text-xs">Geminia insurer reference: <span className="font-mono">{item.insurer_reference}</span></p>}<p className="text-[11px] text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p>{item.status==='information_required'&&<div className="space-y-2"><Label>Additional information requested</Label><Textarea value={followUp} onChange={e=>setFollowUp(e.target.value)} placeholder="Provide the additional information requested by Modela / Geminia." rows={2}/><Button size="sm" onClick={()=>submitFollowUp(item)} disabled={!!busy||followUp.trim().length<10}>{busy===item.id+'-followup'?<Loader2 className="h-4 w-4 mr-1 animate-spin"/>:null}Submit linked follow-up</Button></div>}{item.status!=='closed'&&<Button size="sm" variant="outline" onClick={()=>advance(item)} disabled={!!busy}><ArrowRight className="h-3.5 w-3.5 mr-1"/>{busy===item.id?'Advancing…':'Advance sandbox case'}</Button>}</div>)}</div>}
  {modelaStatus==='active'&&<div className="border-t pt-3"><p className="text-xs text-muted-foreground mb-2">Staging test only: simulate the Modela policy clock reaching cover_end. This does not affect production or create real cover.</p><Button size="sm" variant="outline" onClick={expire} disabled={!!busy}>{busy==='expire'?<Loader2 className="h-4 w-4 mr-1 animate-spin"/>:null}Test active → expired</Button></div>}
 </CardContent></Card>;
}
