'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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

import { currentRefundCase, refundChoiceKey, refundDestination, refundStatus, type RefundCase } from '@/lib/marketplace-refunds';
import { useBuyerRefundActions } from '@/lib/use-buyer-refund-actions';

const REASONS = [
  ['NOT_DELIVERED','Order not delivered'],['WRONG_ITEMS','Wrong items received'],['DAMAGED','Goods damaged'],
  ['QUALITY','Product quality issue'],['QUANTITY','Incorrect quantity'],['EXPIRED','Expired goods'],
  ['SUPPLIER_CANCELLED','Supplier could not fulfil'],['OTHER','Other']
];

export function RefundRequestPanel({ orderId, orderStatus, totalAmount, currency, mode }: {
  orderId: string; orderStatus: string; totalAmount: number; currency: string; mode: 'buyer' | 'supplier';
}) {
  const { user } = useAuth();
  const [cases,setCases] = useState<RefundCase[]>([]);
  const { choices, refresh } = useBuyerRefundActions(mode === 'buyer' ? user?.id : undefined, orderId);
  const choice = choices[0];
  const record = currentRefundCase(cases, choice);
  const [walletReturned,setWalletReturned] = useState(0);
  const [selection,setSelection] = useState<'ORIGINAL_PAYMENT'|'WALLET'>('ORIGINAL_PAYMENT');
  const [loadError,setLoadError] = useState(false);
  const requestId = useRef(0);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [reason,setReason] = useState('NOT_DELIVERED');
  const [description,setDescription] = useState('');
  const [amount,setAmount] = useState(String(totalAmount));
  const [response,setResponse] = useState('');
  const [newRequest,setNewRequest] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const request = ++requestId.current;
    const [result, wallet] = await Promise.all([
      supabase.from('marketplace_refund_cases').select('*').eq('order_id',orderId).order('created_at',{ascending:false}),
      mode === 'buyer'
        ? supabase.from('marketplace_wallet_transactions').select('amount').eq('buyer_user_id',user.id).eq('order_id',orderId).eq('idempotency_key',`cancel-wallet:${orderId}`).eq('transaction_type','CREDIT').maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (request !== requestId.current) return;
    if (!result.error) setCases((result.data ?? []) as RefundCase[]);
    if (!wallet.error) setWalletReturned(Number(wallet.data?.amount ?? 0));
    setLoadError(Boolean(result.error || wallet.error));
    setLoading(false);
  },[orderId,user,mode]);
  useEffect(()=>{
    setLoading(true);
    setCases([]);
    setWalletReturned(0);
    void load();
    const channel = supabase.channel(`refund-panel:${mode}:${orderId}`)
      .on('postgres_changes', { event:'INSERT', schema:'public',table:'marketplace_refund_cases',filter:`order_id=eq.${orderId}` },()=>{void load();})
      .on('postgres_changes', { event:'UPDATE', schema:'public',table:'marketplace_refund_cases',filter:`order_id=eq.${orderId}` },()=>{void load();})
      .on('postgres_changes', { event:'UPDATE', schema:'public',table:'marketplace_orders',filter:`id=eq.${orderId}` },()=>{void load();})
      .subscribe(status=>{if(status==='SUBSCRIBED')void load();});
    const onFocus=()=>{if(!document.hidden)void load();};
    const timer=window.setInterval(onFocus,20000);
    window.addEventListener('focus',onFocus);
    document.addEventListener('visibilitychange',onFocus);
    return()=>{requestId.current++;window.clearInterval(timer);window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onFocus);void supabase.removeChannel(channel);};
  },[load,orderId,mode]);
  const choiceKey = choice ? refundChoiceKey(choice) : '';
  useEffect(()=>{setSelection('ORIGINAL_PAYMENT');},[choiceKey]);
  const choose = async () => {
    if (!choice || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('choose_cancelled_marketplace_refund',{
        p_case_id:choice.case_id,p_method:selection,p_expected_amount:Number(choice.amount)
      });
      if (error) { toast.error(error.message || 'Could not save your refund choice'); }
      else toast.success(selection === 'WALLET' ? 'Refund credited to your DairiQ Wallet.' : 'Original-payment preference saved. DairiQ will review your refund.');
      await Promise.all([load(),refresh()]);
    } finally { setBusy(false); }
  };

  const submit = async () => {
    const value=Number(amount);
    if (description.trim().length<10 || !Number.isFinite(value) || value<=0 || value>totalAmount) {
      toast.error('Enter a description (at least 10 characters) and a valid refund amount'); return;
    }
    setBusy(true);
    const {error}=await supabase.rpc('create_marketplace_refund_case',{
      p_order_id:orderId,p_reason_code:reason,p_description:description.trim(),p_requested_amount:value
    });
    setBusy(false);
    if(error){toast.error(error.message || 'Could not submit refund request');return;}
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
    toast.success('Response sent to DairiQ for review');
    setResponse('');
    await load();
  };

  if(loading) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin"/></div>;
  if(loadError && !record && !choice) return <Card><CardContent className="space-y-2 p-4"><p role="alert" className="text-sm">Could not load refund details.</p><Button size="sm" variant="outline" onClick={()=>void load()}>Retry</Button></CardContent></Card>;
  if(mode==='buyer' && !choice && ((!record && !walletReturned) || (record?.status==='REJECTED' && newRequest)) && ['PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY','DELIVERED','DISPUTED','CANCELLED'].includes(orderStatus)) return (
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
  if(!record && !choice && !walletReturned) return null;
  if(mode==='supplier' && record) return (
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
  if(mode!=='buyer') return null;
  return (
    <Card id="refund-decision" className="scroll-mt-24">
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><RotateCcw className="h-4 w-4"/>Refund details</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {loadError && <p role="alert" className="text-sm text-muted-foreground">Some refund details could not refresh. <button className="underline" onClick={()=>void load()}>Retry</button></p>}
        {walletReturned>0 && <div className="rounded-md bg-muted p-3">
          <p className="text-sm font-semibold">Wallet-funded amount returned automatically</p>
          <p className="text-lg font-semibold">{formatMoney(walletReturned,currency)}</p>
          <p className="text-xs text-muted-foreground">Available for marketplace checkout; not withdrawable.</p>
        </div>}
        {choice && <div className="space-y-3 rounded-md border p-3">
          <Badge className="bg-amber-100 text-amber-900">Action required</Badge>
          <div><p className="text-sm font-medium">Externally paid amount</p><p className="text-xl font-bold">{formatMoney(Number(choice.amount),choice.currency)}</p></div>
          <fieldset className="space-y-2" disabled={busy}>
            <legend className="mb-2 text-sm font-semibold">Choose where this refund should go</legend>
            <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3">
              <input type="radio" name={`refund-${choice.case_id}`} checked={selection==='ORIGINAL_PAYMENT'} onChange={()=>setSelection('ORIGINAL_PAYMENT')} className="mt-1"/>
              <span className="text-sm"><strong>Return to original payment method (default)</strong><span className="block text-muted-foreground">{refundDestination(choice)}. Subject to DairiQ review; not yet returned.</span></span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3">
              <input type="radio" name={`refund-${choice.case_id}`} checked={selection==='WALLET'} onChange={()=>setSelection('WALLET')} className="mt-1"/>
              <span className="text-sm"><strong>Add to DairiQ Wallet</strong><span className="block text-muted-foreground">Use for marketplace checkout only. Wallet credit cannot be withdrawn.</span></span>
            </label>
          </fieldset>
          <div className="rounded-md bg-muted p-3 text-sm"><p className="font-semibold">Confirm {formatMoney(Number(choice.amount),choice.currency)}</p><p>Destination: {selection==='WALLET'?'DairiQ Wallet':refundDestination(choice)}</p></div>
          <Button className="w-full" disabled={busy} onClick={()=>void choose()}>{busy&&<Loader2 className="mr-2 h-4 w-4 animate-spin"/>}{selection==='WALLET'?'Confirm wallet credit':'Confirm original-payment preference'}</Button>
          <p className="text-xs text-muted-foreground">No response is required for original-payment review to continue. You can leave this page without selecting an option.</p>
        </div>}
        {record && <div className="space-y-2">
          <div className="flex items-center gap-2"><AlertCircle className="h-4 w-4"/><p className="text-sm font-semibold">{refundStatus(record)}</p></div>
          {!choice && !(record.status==='WALLET_CREDITED' && Number(record.approved_amount)===walletReturned && walletReturned>0) && <p className="text-sm">Requested: {formatMoney(record.requested_amount,record.currency)}{record.approved_amount!=null ? ` · ${['REFUNDED','PARTIALLY_REFUNDED','WALLET_CREDITED'].includes(record.status)?'Returned':'Approved'}: ${formatMoney(record.approved_amount,record.currency)}` : ''}</p>}
          <p className="text-sm text-muted-foreground">{record.buyer_description}</p>
          {record.resolution_method==='ORIGINAL_PAYMENT' && !['REFUNDED','PARTIALLY_REFUNDED','REJECTED'].includes(record.status) && <p className="text-sm text-muted-foreground">Original payment method selected. Funds are not returned until confirmed.</p>}
          {record.supplier_response&&<p className="text-sm text-muted-foreground">Supplier response: {record.supplier_response}</p>}
          {record.status==='REJECTED'&&<Button variant="outline" size="sm" onClick={()=>setNewRequest(true)}>Submit another request</Button>}
        </div>}
        {cases.filter(c=>c.id!==record?.id).length>0 && <details className="border-t pt-3">
          <summary className="cursor-pointer text-sm font-semibold">Refund history ({cases.filter(c=>c.id!==record?.id).length})</summary>
          <ul className="mt-2 space-y-3">{cases.filter(c=>c.id!==record?.id).map(c=><li key={c.id} className="rounded-md border p-3 text-sm"><p className="font-medium">{refundStatus(c)}</p><p>{formatMoney(c.approved_amount??c.requested_amount,c.currency)} · {new Date(c.created_at).toLocaleDateString()}</p><p className="text-muted-foreground">{c.buyer_description}</p></li>)}</ul>
        </details>}
      </CardContent>
    </Card>
  );
}
