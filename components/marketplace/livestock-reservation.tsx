'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { usePreferences } from '@/lib/preferences-context';
import { usePaymentProviders, providerEnabled } from '@/lib/use-payment-providers';
import { supabase } from '@/lib/supabase';
import { formatMoney, type MarketplaceOrder, type PaymentRecord } from '@/lib/marketplace';
import { toast } from 'sonner';

function expiryLabel(value: string | null | undefined) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) + ' EAT';
}
function expired(order: MarketplaceOrder) {
  return !order.livestock_reserved_until || Date.parse(order.livestock_reserved_until) <= Date.now();
}
function safePaystackUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'checkout.paystack.com' && !url.username && !url.password && !url.port ? url.href : null;
  } catch { return null; }
}

export function LivestockBuyerPanel({ order, payments, refresh }: { order: MarketplaceOrder; payments: PaymentRecord[]; refresh: () => Promise<void> }) {
  const { t } = usePreferences();
  const { settings, loading } = usePaymentProviders();
  const active = useRef(false);
  const checkedReturn = useRef(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const inFlight = payments.some(payment => ['PENDING','PROCESSING','SUCCEEDED'].includes(payment.status));
  const canPay = Boolean(order.livestock_arrival_at && order.livestock_inspected_at) && !expired(order) && providerEnabled(settings,'paystack') && !inFlight && !checking;

  const request = useCallback(async (action: 'initialize' | 'verify' | 'resume') => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setMessage('');
    if (action !== 'verify') setUrl(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error(t('mp.livestock.paymentUnknown'));
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/marketplace-paystack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, orderId: order.id, channel: 'livestock', callbackOrigin: window.location.origin }),
      });
      const result = await response.json();
      if (result.status === 'PAID' || result.status === 'COMPLETED') {
        setChecking(false);
        setMessage(t('mp.livestock.paymentVerified'));
        await refresh();
        return;
      }
      if (action === 'verify' || (action === 'resume' && ['FAILED','CANCELLED'].includes(result.status))) {
        const terminal = result.status === 'FAILED' || result.status === 'CANCELLED';
        setChecking(!terminal);
        setMessage(t(terminal ? 'mp.livestock.paymentNotCompleted' : 'mp.livestock.paymentUnknown'));
        await refresh();
        return;
      }
      const checkout = safePaystackUrl(result.url);
      if (!response.ok || !checkout) {
        setChecking(result.status === 'PREVIOUS_PAYMENT_CHECKING' || !response.ok);
        setMessage(result.error || result.message || t('mp.livestock.paymentUnknown'));
        await refresh();
        return;
      }
      setUrl(checkout);
      setChecking(true);
      // An installed PWA should use top-level navigation instead of a blocked pop-up.
      if (window.self === window.top) window.location.assign(checkout);
    } catch {
      setChecking(true);
      setMessage(t('mp.livestock.paymentUnknown'));
    } finally { active.current = false; setBusy(false); }
  }, [order.id, refresh, t]);

  useEffect(() => {
    if (checkedReturn.current || !order.livestock_inspected_at) return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('reference') || params.has('trxref')) {
      checkedReturn.current = true;
      void request('verify');
    }
  }, [order.livestock_inspected_at, request]);

  const inspect = async () => {
    if (active.current || !acknowledged || expired(order)) return;
    active.current = true;
    setBusy(true);
    setMessage('');
    try {
      const { error } = await supabase.rpc('confirm_livestock_inspection', { p_order_id: order.id });
      if (error) throw error;
      await refresh();
    } catch { setMessage(t('mp.livestock.actionFailed')); }
    finally { active.current = false; setBusy(false); }
  };

  return <Card className="border-primary/30"><CardContent className="space-y-4 p-4">
    <div><h2 className="font-display text-lg font-bold">{t('mp.livestock.payOnCollection')}</h2><p className="text-xs text-muted-foreground">{t('mp.livestock.expires')}: {expiryLabel(order.livestock_reserved_until)}</p></div>
    <p className="font-semibold">{formatMoney(order.total_amount,order.currency)}</p>
    {expired(order) && !inFlight && !checking ? <p role="status">{t('mp.livestock.expired')}</p>
      : !order.livestock_arrival_at ? <p>{t('mp.livestock.awaitArrival')}</p>
      : !order.livestock_inspected_at ? <div className="space-y-3">
          <p>{t('mp.livestock.inspectHint')}</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" checked={acknowledged} onChange={event=>setAcknowledged(event.target.checked)} />{t('mp.livestock.inspectAck')}</label>
          <Button className="min-h-11 w-full" disabled={!acknowledged || busy || expired(order)} onClick={()=>void inspect()}>{t('mp.livestock.confirmInspection')}</Button>
        </div> : <div className="space-y-3">
          <p>{t('mp.livestock.payHint')}</p>
          {!inFlight && !checking && !url && <Button className="min-h-11 w-full" disabled={!canPay || busy || loading} onClick={()=>void request('initialize')}>{t('mp.livestock.payNow')}</Button>}
          {(inFlight || checking) && !url && <Button className="min-h-11 w-full" disabled={busy || loading || !providerEnabled(settings,'paystack')} onClick={()=>void request('resume')}>{t('mp.livestock.resumePayment')}</Button>}
          {url && <Button asChild className="min-h-11 w-full"><a href={url} target="_top" rel="noreferrer">{t('mp.checkout.openPayment')}</a></Button>}
          <Button variant="outline" className="min-h-11 w-full" disabled={busy} onClick={()=>void request('verify')}>{t('mp.livestock.checkPayment')}</Button>
          {!loading && !providerEnabled(settings,'paystack') && <p className="text-xs text-muted-foreground">{t('mp.livestock.payUnavailable')}</p>}
        </div>}
    {message && <p role="status" className="rounded-md bg-muted p-2 text-sm">{message}</p>}
  </CardContent></Card>;
}

export function LivestockSupplierPanel({ order, disabled, refresh }: { order: MarketplaceOrder; disabled: boolean; refresh: () => Promise<void> }) {
  const { t } = usePreferences();
  const [busy,setBusy] = useState(false);
  const [confirmCancel,setConfirmCancel] = useState(false);
  const [error,setError] = useState('');
  const active = useRef(false);
  const invoke = async (action: 'confirm_livestock_arrival' | 'prepare_livestock_handover' | 'transition_order_status') => {
    if (disabled || active.current) return;
    active.current=true;setBusy(true);setError('');
    try {
      const args = action === 'transition_order_status'
        ? { p_order_id: order.id, p_new_status: 'CANCELLED', p_reason: 'Livestock reservation cancelled by supplier' }
        : { p_order_id: order.id };
      const { error } = await supabase.rpc(action,args);
      if (error) throw error;
      toast.success(t(action === 'transition_order_status' ? 'mp.orders.cancelled' : 'mp.sord.advanced'));
      setConfirmCancel(false);
      await refresh();
    } catch (reason) { setError(typeof reason==='object' && reason && 'message' in reason ? String(reason.message) : t('mp.livestock.actionFailed')); }
    finally { active.current=false;setBusy(false); }
  };
  return <Card className="border-primary/30"><CardContent className="space-y-3 p-4">
    <h2 className="font-display text-lg font-bold">{t('mp.livestock.reservation')}</h2>
    {order.status==='PENDING_PAYMENT' ? <>
      <p className="text-xs text-muted-foreground">{t('mp.livestock.expires')}: {expiryLabel(order.livestock_reserved_until)}</p>
      {expired(order) ? <p>{t('mp.livestock.expired')}</p> : !order.livestock_arrival_at ? <>
        <p>{t('mp.livestock.supplierReserved')}</p>
        <Button className="min-h-11 w-full" disabled={disabled||busy} onClick={()=>void invoke('confirm_livestock_arrival')}>{t('mp.livestock.confirmArrival')}</Button>
      </> : <p>{t(order.livestock_inspected_at ? 'mp.livestock.waitVerified' : 'mp.livestock.waitInspection')}</p>}
      {confirmCancel ? <div className="space-y-2"><p className="text-sm">{t('mp.livestock.cancelHint')}</p><Button variant="destructive" disabled={disabled||busy} onClick={()=>void invoke('transition_order_status')}>{t('mp.orders.cancel')}</Button><Button variant="ghost" onClick={()=>setConfirmCancel(false)}>{t('common.back')}</Button></div> : <Button variant="outline" disabled={disabled||busy} onClick={()=>setConfirmCancel(true)}>{t('mp.livestock.cancelReservation')}</Button>}
    </> : <>
      <p>{t('mp.livestock.handoverHint')}</p>
      <Button className="min-h-11 w-full" disabled={disabled||busy} onClick={()=>void invoke('prepare_livestock_handover')}>{t('mp.livestock.prepareHandover')}</Button>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </CardContent></Card>;
}
