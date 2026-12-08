'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Clock3, Loader2, MessageSquare, RotateCcw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { formatMoney } from '@/lib/marketplace';

type RefundCase = {
  id: string; reason_code: string; buyer_description: string; requested_amount: number;
  approved_amount: number | null; currency: string; status: string; supplier_response: string | null;
  supplier_response_due_at: string; created_at: string;
};

const REASONS = [
  ['NOT_DELIVERED','Order not delivered'],['WRONG_ITEMS','Wrong items received'],['DAMAGED','Goods damaged'],
  ['QUALITY','Product quality issue'],['QUANTITY','Incorrect quantity'],['EXPIRED','Expired goods'],
  ['SUPPLIER_CANCELLED','Supplier could not fulfil'],['OTHER','Other']
];

export function RefundRequestPanel({ orderId, orderStatus, totalAmount, currency, mode }: {
  orderId: string; orderStatus: string; totalAmount: number; currency: string; mode: 'buyer' | 'supplier';
}) {
  const { user } = useAuth();
  const [record,setRecord] = useState<RefundCase|null>(null);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [reason,setReason] = useState('NOT_DELIVERED');
  const [description,setDescription] = useState('');
  const [amount,setAmount] = useState(String(totalAmount));
  const [response,setResponse] = useState('');
  const [newRequest,setNewRequest] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const {data,error}=await supabase.from('marketplace_refund_cases').select('*').eq('order_id',orderId).order('created_at',{ascending:false}).limit(1).maybeSingle();
    if (error) { toast.error('Unable to load refund case'); }
    setRecord((data as RefundCase|null) ?? null);
    setLoading(false);
  },[orderId,user]);
  useEffect(()=>{void load();},[load]);

  const submit = async () => {
    const value=Number(amount);
    if (description.trim().length<10 || !Number.isFinite(value) || value<=0 || value>totalAmount) {
      toast.error('Enter a description (at least 10 characters) and a valid refund amount'); return;
    }
    setBusy(true);
    const {data:created,error}=await supabase.rpc('create_marketplace_refund_case',{
      p_order_id:orderId,p_reason_code:reason,p_description:description.trim(),p_requested_amount:value
    });
    setBusy(false);
    if(error){toast.error(error.message || 'Could not submit refund request');return;}
    if(created?.id){const notification=await supabase.functions.invoke('marketplace-refund-notify',{body:{caseId:created.id}});if(notification.error||notification.data?.error)toast.warning('Request submitted, but the supplier email notification could not be sent.');}
    toast.success('Refund request submitted to DairiQ');
    setNewRequest(false);
    setDescription('');
    await load();
  };

  const reply = async () => {
    if(!record || response.trim().length<5){toast.error('Please provide a response');return;}
    setBusy(true);
    const {error}=await supabase.rpc('supplier_respond_marketplace_refund_case',{p_case_id:record.id,p_response:response.trim()});
    setBusy(false);
    if(error){toast.error(error.message || 'Could not submit supplier response');return;}
    const notification=await supabase.functions.invoke('marketplace-refund-notify',{body:{caseId:record.id}});
    if(notification.error||notification.data?.error)toast.warning('Response submitted, but the buyer email notification could not be sent.');
    toast.success('Response sent to DairiQ for review');
    setResponse('');
    await load();
  };

  if(loading) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin"/></div>;
  if(mode==='buyer' && (!record || (record.status==='REJECTED' && newRequest)) && ['PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY','DELIVERED','DISPUTED','CANCELLED'].includes(orderStatus)) return (
    <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><RotateCcw className="h-4 w-4"/>Request a refund</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Tell DairiQ what went wrong. Your request will be reviewed by the supplier and a DairiQ administrator. Suppliers cannot approve or issue refunds.</p>
        <div className="space-y-1"><Label>Reason</Label><Select value={reason} onValueChange={setReason}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{REASONS.map(([v,l])=><SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>What happened?</Label><Textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3} maxLength={3000} placeholder="Describe the issue and any relevant details"/></div>
        <div className="space-y-1"><Label>Amount requested ({currency})</Label><Input type="number" min="0.01" max={totalAmount} step="0.01" value={amount} onChange={e=>setAmount(e.target.value)}/><p className="text-xs text-muted-foreground">Order total: {formatMoney(totalAmount,currency)}</p></div>
        <Button onClick={submit} disabled={busy || !description.trim()}>{busy&&<Loader2 className="mr-2 h-4 w-4 animate-spin"/>}Submit refund request</Button>
      </CardContent>
    </Card>
  );
  if(!record) return null;
  if(mode==='supplier') return (
    <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><MessageSquare className="h-4 w-4"/>Refund request from buyer</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><Badge variant="outline">{record.status.replaceAll('_',' ')}</Badge><span className="text-sm font-semibold">{formatMoney(record.requested_amount,record.currency)}</span></div>
        <p className="text-sm font-medium">{REASONS.find(([v])=>v===record.reason_code)?.[1] ?? record.reason_code}</p>
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{record.buyer_description}</p>
        {record.supplier_response ? <div className="rounded-md bg-muted p-3 text-sm"><p className="font-medium">Your response</p>{record.supplier_response}</div> :
          ['REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW'].includes(record.status) ? <div className="space-y-2"><Label>Response to DairiQ</Label><Textarea value={response} onChange={e=>setResponse(e.target.value)} rows={3} maxLength={3000} placeholder="Provide relevant facts, fulfilment evidence or proposed resolution"/><p className="text-xs text-muted-foreground flex items-center gap-1"><Clock3 className="h-3 w-3"/>Please respond within 48 hours</p><Button onClick={reply} disabled={busy || response.trim().length<5}>{busy&&<Loader2 className="mr-2 h-4 w-4 animate-spin"/>}Send response</Button></div> : null}
        <p className="text-xs text-muted-foreground">Only DairiQ can approve and execute a refund.</p>
      </CardContent>
    </Card>
  );
  return (
    <Card><CardContent className="space-y-2 p-4"><div className="flex items-center gap-2"><AlertCircle className="h-4 w-4"/><p className="text-sm font-semibold">Refund request: {record.status.replaceAll('_',' ')}</p></div><p className="text-sm text-muted-foreground">{record.buyer_description}</p><p className="text-sm">Requested: {formatMoney(record.requested_amount,record.currency)}{record.approved_amount!=null ? ` · Approved: ${formatMoney(record.approved_amount,record.currency)}` : ''}</p>{record.supplier_response&&<p className="text-sm text-muted-foreground">Supplier response: {record.supplier_response}</p>}{mode==='buyer'&&record.status==='REJECTED'&&<Button variant="outline" size="sm" onClick={()=>{setRecord(null);setNewRequest(true);}}>Submit another request</Button>}</CardContent></Card>
  );
}
