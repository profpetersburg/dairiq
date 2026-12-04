'use client';

import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Loader2, RefreshCw, Smartphone } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

type VetInvoice = {
  id: string;
  invoice_number: string;
  currency: string;
  gross_amount: number;
  status: string;
  due_at: string | null;
  created_at: string;
};

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function VetInvoicesSection({ farmId }: { farmId: string }) {
  const [invoices, setInvoices] = useState<VetInvoice[]>([]);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyInvoice, setBusyInvoice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('vet_consultation_invoices')
      .select('id, invoice_number, currency, gross_amount, status, due_at, created_at')
      .eq('farm_id', farmId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      toast.error('Could not load veterinary invoices');
      setInvoices([]);
    } else {
      setInvoices((data ?? []) as VetInvoice[]);
    }
    setLoading(false);
  }, [farmId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('vet_payment') === 'success') {
      toast.success('Payment submitted. The invoice will update after provider confirmation.');
      void load();
    }
  }, [load]);

  const startPaystack = async (invoiceId: string) => {
    setBusyInvoice(invoiceId);
    try {
      const { data, error } = await supabase.functions.invoke('vet-paystack-checkout', {
        body: { invoiceId },
      });
      if (error) throw error;
      if (!data?.authorizationUrl) throw new Error(data?.error || 'Could not start card payment');
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start card payment');
      setBusyInvoice(null);
    }
  };

  const startMpesa = async (invoiceId: string) => {
    if (!phone.trim()) {
      toast.error('Enter the Safaricom number to receive the M-Pesa prompt');
      return;
    }
    setBusyInvoice(invoiceId);
    try {
      const { data, error } = await supabase.functions.invoke('vet-mpesa-checkout', {
        body: { invoiceId, phone },
      });
      if (error) throw error;
      if (data?.status !== 'STK_SENT') throw new Error(data?.error || 'Could not send M-Pesa prompt');
      toast.success(data.message || 'M-Pesa prompt sent. Complete the payment on your phone.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start M-Pesa payment');
    } finally {
      setBusyInvoice(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Veterinary invoices</h2>
          <p className="text-sm text-muted-foreground">Review consultation invoices and pay securely through the configured provider.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Refresh
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">M-Pesa payment number</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <Label htmlFor="vet-invoice-mpesa-phone">Safaricom number</Label>
          <Input id="vet-invoice-mpesa-phone" inputMode="tel" autoComplete="tel" placeholder="0712345678" value={phone} onChange={(event) => setPhone(event.target.value)} />
          <p className="text-xs text-muted-foreground">Your number is sent to the payment provider only when you start an M-Pesa payment.</p>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : invoices.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">There are no veterinary invoices for this farm yet.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {invoices.map((invoice) => {
            const payable = ['ISSUED', 'PENDING_PAYMENT'].includes(invoice.status);
            const pending = invoice.status === 'PENDING_PAYMENT';
            return (
              <Card key={invoice.id}>
                <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{invoice.invoice_number}</p>
                      <Badge variant={invoice.status === 'PAID' ? 'default' : 'secondary'}>{invoice.status.replaceAll('_', ' ')}</Badge>
                    </div>
                    <p className="text-lg font-semibold tabular-nums">{money(Number(invoice.gross_amount), invoice.currency)}</p>
                    <p className="text-xs text-muted-foreground">Issued {new Date(invoice.created_at).toLocaleDateString()} · Due {invoice.due_at ? new Date(invoice.due_at).toLocaleDateString() : 'on receipt'}</p>
                    {pending && <p className="text-xs text-muted-foreground">A payment attempt is awaiting provider confirmation. Refresh after the callback is received.</p>}
                  </div>
                  {payable && (
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => void startPaystack(invoice.id)} disabled={busyInvoice === invoice.id}>
                        {busyInvoice === invoice.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}
                        Pay by card
                      </Button>
                      {invoice.currency.toUpperCase() === 'KES' && (
                        <Button variant="outline" onClick={() => void startMpesa(invoice.id)} disabled={busyInvoice === invoice.id}>
                          {busyInvoice === invoice.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Smartphone className="mr-2 h-4 w-4" />}
                          Pay by M-Pesa
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
