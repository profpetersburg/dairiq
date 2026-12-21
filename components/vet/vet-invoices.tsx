'use client';

import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Loader2, RefreshCw, Smartphone, Printer, MessageCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { usePaymentProviders, providerEnabled, PAYMENT_METHODS_UNAVAILABLE, PAYMENT_PROVIDER_DISABLED } from '@/lib/use-payment-providers';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

type InvoiceItem = { line_number: number; description: string; quantity: number; unit_price: number; line_total: number };
type VetInvoice = {
  id: string; invoice_number: string; currency: string; gross_amount: number;
  status: string; due_at: string | null; created_at: string; description: string | null;
  vet_consultation_invoice_items: InvoiceItem[];
};

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount); }
  catch { return `${currency} ${amount.toFixed(2)}`; }
}

export function VetInvoicesSection({ farmId }: { farmId: string }) {
  const { settings: paymentProviders } = usePaymentProviders();
  const mpesaEnabled = providerEnabled(paymentProviders, 'mpesa');
  const paystackEnabled = providerEnabled(paymentProviders, 'paystack');
  const unavailableMessage = paymentProviders ? PAYMENT_PROVIDER_DISABLED : PAYMENT_METHODS_UNAVAILABLE;
  const [invoices, setInvoices] = useState<VetInvoice[]>([]);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyInvoice, setBusyInvoice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('vet_consultation_invoices')
      .select('id, invoice_number, currency, gross_amount, status, due_at, created_at, description, vet_consultation_invoice_items(line_number, description, quantity, unit_price, line_total)')
      .eq('farm_id', farmId).order('created_at', { ascending: false }).limit(100);
    if (error) {
      toast.error('Could not load veterinary invoices');
      setInvoices([]);
    } else setInvoices((data ?? []) as unknown as VetInvoice[]);
    setLoading(false);
  }, [farmId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('vet_payment') !== 'success') return;
    const reference = params.get('reference');
    if (!reference) {
      toast.info('Returned from Paystack. Refresh the invoice to check its latest status.');
      void load();
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('vet-payment-verify', { body: { reference } });
        if (error) throw error;
        if (cancelled) return;
        if (data?.status === 'COMPLETED') toast.success('Veterinary invoice payment confirmed.');
        else if (data?.status === 'FAILED') toast.error('Paystack reports that this payment did not complete. You can retry from the invoice.');
        else toast.info('Paystack is still processing this payment. The invoice will update when confirmation arrives.');
      } catch (error) {
        if (!cancelled) toast.error(error instanceof Error ? error.message : 'Could not verify the Paystack payment. Do not pay again while it is being checked.');
      } finally {
        if (!cancelled) {
          const url = new URL(window.location.href);
          url.searchParams.delete('vet_payment');
          url.searchParams.delete('reference');
          window.history.replaceState({}, '', url.toString());
          await load();
        }
      }
    })();
    return () => { cancelled = true; };
  }, [load]);

  // Reconcile pending Paystack attempts whenever the farmer returns to the invoice
  // screen. This is verification-only: it never starts a new checkout or charges again.
  const pendingInvoiceIds = invoices
    .filter((invoice) => invoice.status === 'PENDING_PAYMENT')
    .map((invoice) => invoice.id)
    .join(',');

  useEffect(() => {
    if (!pendingInvoiceIds || typeof window === 'undefined') return;
    let cancelled = false;
    let running = false;

    const reconcile = async () => {
      if (cancelled || running || document.visibilityState !== 'visible') return;
      running = true;
      let shouldReload = false;
      try {
        for (const invoiceId of pendingInvoiceIds.split(',')) {
          if (cancelled) break;
          const { data, error } = await supabase.functions.invoke('vet-payment-reconcile', {
            body: { invoiceId },
          });
          if (error) throw error;
          if (data?.status === 'COMPLETED') {
            shouldReload = true;
            toast.success('Veterinary invoice payment confirmed.');
          } else if (data?.status === 'FAILED') {
            shouldReload = true;
          }
        }
      } catch (error) {
        console.warn('Automatic veterinary payment reconciliation is temporarily unavailable', error);
      } finally {
        running = false;
        if (!cancelled && shouldReload) await load();
      }
    };

    void reconcile();
    const interval = window.setInterval(() => void reconcile(), 15000);
    const onVisible = () => { if (document.visibilityState === 'visible') void reconcile(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pendingInvoiceIds, load]);

  const startPaystack = async (invoiceId: string) => {
    if (!paystackEnabled) { toast.error(unavailableMessage); return; }
    setBusyInvoice(invoiceId);
    try {
      const { data, error } = await supabase.functions.invoke('vet-paystack-checkout', { body: { invoiceId } });
      if (error) throw error;
      if (data?.paymentConfirmed) {
        toast.success(data.message || 'Payment confirmed.');
        await load();
        return;
      }
      if (!data?.authorizationUrl) throw new Error(data?.error || 'Could not start Paystack payment');
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start Paystack payment');
      setBusyInvoice(null);
    }
  };

  const startMpesa = async (invoiceId: string) => {
    if (!mpesaEnabled) { toast.error(unavailableMessage); return; }
    if (!phone.trim()) { toast.error('Enter the Safaricom number to receive the M-Pesa prompt'); return; }
    setBusyInvoice(invoiceId);
    try {
      const { data, error } = await supabase.functions.invoke('vet-mpesa-checkout', { body: { invoiceId, phone } });
      if (error) throw error;
      if (data?.status !== 'STK_SENT') throw new Error(data?.error || 'Could not send M-Pesa prompt');
      toast.success(data.message || 'M-Pesa prompt sent. Complete the payment on your phone.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start M-Pesa payment');
    } finally { setBusyInvoice(null); }
  };

  const shareText = (invoice: VetInvoice) => {
    const items = (invoice.vet_consultation_invoice_items ?? []).map((item) =>
      `• ${item.description}: ${item.quantity} × ${money(Number(item.unit_price), invoice.currency)} = ${money(Number(item.line_total), invoice.currency)}`
    );
    return `DairiQ veterinary invoice ${invoice.invoice_number}\n${invoice.description ?? ''}\n${items.join('\n')}\nTotal: ${money(Number(invoice.gross_amount), invoice.currency)}\nStatus: ${invoice.status}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-lg font-semibold">Veterinary invoices</h2><p className="text-sm text-muted-foreground">{paystackEnabled && mpesaEnabled ? 'Pay with Paystack (M-Pesa or card) or direct M-Pesa.' : paystackEnabled ? 'Pay securely with Paystack (M-Pesa or card).' : mpesaEnabled ? 'Pay using direct M-Pesa.' : unavailableMessage}</p></div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>{loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Refresh</Button>
      </div>

      {mpesaEnabled && <Card><CardContent className="space-y-2 p-4">
        <Label htmlFor="vet-invoice-mpesa-phone">Safaricom number for M-Pesa</Label>
        <Input id="vet-invoice-mpesa-phone" inputMode="tel" autoComplete="tel" placeholder="0712345678" value={phone} onChange={(event) => setPhone(event.target.value)} />
        <p className="text-xs text-muted-foreground">Only used for direct M-Pesa payments.</p>
      </CardContent></Card>}

      {loading ? <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      : invoices.length === 0 ? <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">There are no veterinary invoices for this farm yet.</CardContent></Card>
      : <div className="space-y-3">{invoices.map((invoice) => {
        const payable = invoice.status === 'ISSUED' || invoice.status === 'PENDING_PAYMENT';
        const pending = invoice.status === 'PENDING_PAYMENT';
        return <Card key={invoice.id}><CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{invoice.invoice_number}</p><Badge variant={invoice.status === 'PAID' ? 'default' : 'secondary'}>{invoice.status.replaceAll('_', ' ')}</Badge></div>
              <p className="text-xs text-muted-foreground">Issued {new Date(invoice.created_at).toLocaleDateString()} · Due {invoice.due_at ? new Date(invoice.due_at).toLocaleDateString() : 'on receipt'}</p>
              {invoice.description && <p className="text-sm text-muted-foreground">{invoice.description}</p>}
            </div><p className="text-xl font-bold tabular-nums">{money(Number(invoice.gross_amount), invoice.currency)}</p>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-muted-foreground"><th className="py-2">Description</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Unit price</th><th className="py-2 text-right">Total</th></tr></thead>
            <tbody>{(invoice.vet_consultation_invoice_items ?? []).map((item) => <tr key={item.line_number} className="border-b last:border-0"><td className="py-2">{item.description}</td><td className="py-2 text-right">{item.quantity}</td><td className="py-2 text-right">{money(Number(item.unit_price), invoice.currency)}</td><td className="py-2 text-right">{money(Number(item.line_total), invoice.currency)}</td></tr>)}</tbody>
            <tfoot><tr><td colSpan={3} className="py-2 text-right font-semibold">Total due</td><td className="py-2 text-right font-bold">{money(Number(invoice.gross_amount), invoice.currency)}</td></tr></tfoot>
          </table></div>
          {pending && <p className="text-xs text-muted-foreground">{paystackEnabled ? 'A previous payment attempt has not yet been confirmed. DairiQ will verify the previous attempt before starting another Paystack checkout.' : 'A previous payment is still being confirmed. Refresh the invoice before attempting another payment.'}</p>}
          {payable && !pending && !paystackEnabled && !(mpesaEnabled && invoice.currency.toUpperCase() === 'KES') && <p role="status" className="text-sm text-muted-foreground">{unavailableMessage}</p>}
          <div className="flex flex-wrap gap-2">
            {payable && <>{paystackEnabled && <Button onClick={() => void startPaystack(invoice.id)} disabled={busyInvoice === invoice.id}>{busyInvoice === invoice.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}{pending ? 'Retry Paystack · M-Pesa or Card' : 'Pay with Paystack · M-Pesa or Card'}</Button>}
              {mpesaEnabled && !pending && invoice.currency.toUpperCase() === 'KES' && <Button variant="outline" onClick={() => void startMpesa(invoice.id)} disabled={busyInvoice === invoice.id}>{busyInvoice === invoice.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Smartphone className="mr-2 h-4 w-4" />}Pay by M-Pesa</Button>}</>}
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print / Save PDF</Button>
            <Button variant="outline" size="sm" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(shareText(invoice))}`, '_blank', 'noopener,noreferrer')}><MessageCircle className="mr-2 h-4 w-4" />Share invoice</Button>
          </div>
        </CardContent></Card>;
      })}</div>}
    </div>
  );
}
