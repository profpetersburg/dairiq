'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { usePreferences } from '@/lib/preferences-context';
import { supabase } from '@/lib/supabase';

export function BuyerCollectionCodePanel({ orderId }: { orderId: string }) {
  const { t } = usePreferences();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const id = ++generation.current;
    setLoading(true); setFailed(false); setCode('');
    try {
      const result = await supabase.rpc('get_my_collection_code', { p_order_id: orderId });
      if (id !== generation.current) return;
      if (result.error || typeof result.data !== 'string' || !/^[0-9]{6}$/.test(result.data)) setFailed(true);
      else setCode(result.data);
    } catch { if (id === generation.current) setFailed(true); }
    finally { if (id === generation.current) setLoading(false); }
  }, [orderId]);
  useEffect(() => { void load(); return () => { ++generation.current; }; }, [load]);
  return <section id="collection-confirmation-code" className="scroll-mt-24 space-y-3 rounded-xl border border-primary/30 bg-card p-4">
    <h2 className="font-display text-lg font-bold">{t('mp.collection.buyerTitle')}</h2>
    <p className="text-sm">{t('mp.collection.buyerHint')}</p>
    {loading ? <p role="status" className="text-sm">{t('mp.collection.loading')}</p> : failed ? <><p role="alert" className="text-sm text-muted-foreground">{t('mp.collection.codeUnavailable')}</p><Button variant="outline" onClick={() => void load()}>{t('mp.collection.retry')}</Button></> :
      <p className="font-mono text-3xl tracking-[0.25em] tabular-nums" aria-label={t('mp.collection.codeLabel')}>{code}</p>}
  </section>;
}

export function SupplierCollectionPanel({ orderId, disabled, onComplete }: { orderId: string; disabled: boolean; onComplete: () => Promise<void> }) {
  const { t } = usePreferences();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [completed, setCompleted] = useState(false);
  const locked = useRef(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (locked.current || disabled || !/^[0-9]{6}$/.test(code)) return;
    locked.current = true; setBusy(true); setMessage('');
    try {
      const result = await supabase.rpc('verify_buyer_collection_code', { p_order_id: orderId, p_code: code });
      setCode('');
      if (result.error) { setMessage(t('mp.collection.failed')); return; }
      if (result.data?.ok === true) {
        setCompleted(true);
        await onComplete();
        return;
      }
      const reason = result.data?.error;
      if (reason === 'INVALID_CODE') setMessage(t('mp.collection.invalid'));
      else if (reason === 'TOO_MANY_ATTEMPTS') setMessage(t('mp.collection.locked'));
      else if (reason === 'CODE_NOT_READY') setMessage(t('mp.collection.notIssued'));
      else if (reason === 'PAYMENT_NOT_CONFIRMED') setMessage(t('mp.collection.paymentPending'));
      else setMessage(t('mp.collection.notReady'));
    } catch { setMessage(t('mp.collection.failed')); }
    finally { locked.current = false; setBusy(false); }
  };
  return <section className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 space-y-3 rounded-[20px] border bg-card p-4 shadow-lg sm:bottom-4">
    <h2 className="font-display text-lg font-bold">{t('mp.collection.supplierTitle')}</h2>
    {completed ? <p className="text-sm text-primary" role="status">{t('mp.collection.completed')}</p> : <>
    <p className="text-sm text-muted-foreground">{t('mp.collection.supplierHint')}</p>
    <form onSubmit={submit} className="space-y-3">
      <Label htmlFor="buyer-collection-code">{t('mp.collection.codeLabel')}</Label>
      <Input id="buyer-collection-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" placeholder="000000" value={code} onChange={event=>setCode(event.target.value.replace(/[^0-9]/g,''))} disabled={disabled || busy} required />
      {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
      <Button className="min-h-14 w-full rounded-full" disabled={disabled || busy || code.length!==6}>{t('mp.collection.confirm')}</Button>
    </form></>}
  </section>;
}
