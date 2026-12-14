'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw, Send } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

type ServiceCase = { id:string; modela_case_id:string; kind:string; summary:string; status:string; insurer_reference:string|null; created_at:string };
const FUNCTION_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/,'') + '/functions/v1/modela-post-issuance-live';

export function ProductionPostIssuanceCases({ applicationId }: { applicationId:string }) {
  const [cases,setCases] = useState<ServiceCase[]>([]);
  const [kind,setKind] = useState('support');
  const [summary,setSummary] = useState('');
  const [loading,setLoading] = useState(false);
  const [saving,setSaving] = useState(false);

  const request = useCallback(async (action:string, method:'GET'|'POST'='GET', payload?:Record<string,unknown>) => {
    const {data:{session}} = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Your session has expired. Please sign in again.');
    const headers:Record<string,string> = {Authorization:'Bearer '+session.access_token, 'Content-Type':'application/json'};
    let idempotencyKey = '';
    if (action === 'create-case') {
      idempotencyKey = crypto.randomUUID();
      headers['Idempotency-Key'] = idempotencyKey;
    }
    const response = await fetch(FUNCTION_URL+'/'+action+(method==='GET'?'?application_id='+encodeURIComponent(applicationId):''),{
      method, headers, ...(payload?{body:JSON.stringify({...payload,application_id:applicationId,idempotency_key:idempotencyKey})}:{})
    });
    const result = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(String(result.error || 'The servicing request could not be completed.'));
    return result;
  },[applicationId]);

  const load = useCallback(async () => {
    setLoading(true);
    try { const result=await request('list-cases'); setCases(Array.isArray(result.cases)?result.cases:[]); }
    catch(error) { toast.error((error as Error).message); }
    finally { setLoading(false); }
  },[request]);
  useEffect(()=>{void load();},[load]);

  const submit = async () => {
    if (summary.trim().length<10) {toast.error('Please provide at least 10 characters of detail.');return;}
    setSaving(true);
    try {
      await request('create-case','POST',{kind,summary:summary.trim()});
      setSummary('');
      toast.success('Your request has been submitted to Modela for insurer handling.');
      await load();
    } catch(error) { toast.error((error as Error).message); }
    finally { setSaving(false); }
  };

  return <Card>
    <CardHeader className="pb-3">
      <CardTitle className="text-base">Policy servicing</CardTitle>
      <p className="text-xs text-muted-foreground">Submit a claim notification (FNOL), cancellation, renewal or support request for this policy.</p>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 flex gap-2">
        <AlertCircle className="h-4 w-4 text-primary shrink-0 mt-0.5"/>
        <p className="text-xs text-muted-foreground">Geminia Insurance is the licensed insurer and makes all underwriting, policy amendment, cancellation and claims decisions. DairiQ and Modela provide the digital servicing channel; submitting a request does not itself change your cover.</p>
      </div>
      <div className="space-y-2">
        <label className="text-sm font-medium">Request type</label>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger><SelectValue/></SelectTrigger>
          <SelectContent>
            <SelectItem value="claim">Claim notification (FNOL)</SelectItem>
            <SelectItem value="cancellation">Cancellation request</SelectItem>
            <SelectItem value="renewal">Renewal request</SelectItem>
            <SelectItem value="support">Policy support / information request</SelectItem>
          </SelectContent>
        </Select>
        <label className="text-sm font-medium block">Details</label>
        <Textarea value={summary} onChange={e=>setSummary(e.target.value)} minLength={10} maxLength={2000} rows={4} placeholder="Describe what you need help with (10–2,000 characters)."/>
        <Button onClick={submit} disabled={saving || summary.trim().length<10} className="w-full">
          {saving?<Loader2 className="h-4 w-4 mr-2 animate-spin"/>:<Send className="h-4 w-4 mr-2"/>}
          Submit request
        </Button>
      </div>
      <div className="flex items-center justify-between border-t pt-3">
        <p className="text-sm font-medium">Submitted requests</p>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}><RefreshCw className={'h-3.5 w-3.5 mr-1 '+(loading?'animate-spin':'')}/>Refresh</Button>
      </div>
      {loading ? <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin"/></div> : cases.length===0 ? <p className="text-xs text-muted-foreground text-center py-3">No servicing requests have been submitted for this policy.</p> :
        <div className="space-y-3">{cases.map(item=><div key={item.id} className="rounded-lg border p-3 space-y-1">
          <div className="flex justify-between gap-2"><p className="text-sm font-medium capitalize">{item.kind.replace(/_/g,' ')}</p><Badge variant="outline">{item.status.replace(/_/g,' ')}</Badge></div>
          <p className="text-xs text-muted-foreground whitespace-pre-wrap">{item.summary}</p>
          {item.insurer_reference&&<p className="text-xs">Insurer reference: {item.insurer_reference}</p>}
          <p className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p>
        </div>)}</div>}
    </CardContent>
  </Card>;
}
