'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, RefreshCw, ShieldAlert, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';

type LedgerRow = {
  id: string;
  invoice_id: string;
  veterinarian_user_id: string;
  gross_amount: number;
  platform_commission: number;
  net_amount: number;
  currency: string;
  status: string;
  available_at: string | null;
  paid_at: string | null;
  payout_reference: string | null;
  created_at: string;
};
type VetProfile = { user_id: string; full_name: string };
type Invoice = { id: string; invoice_number: string };

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount); }
  catch { return `${currency} ${amount.toFixed(2)}`; }
}

export default function VetPayoutReconciliationPage() {
  const { user } = useAuth();
  const [authorised, setAuthorised] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const [invoices, setInvoices] = useState<Record<string, string>>({});
  const [references, setReferences] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { data: isAdmin, error: roleError } = await supabase.rpc('is_platform_super_admin');
      if (roleError) throw roleError;
      setAuthorised(Boolean(isAdmin));
      if (!isAdmin) return;

      const { data, error } = await supabase.from('vet_payout_ledger')
        .select('id, invoice_id, veterinarian_user_id, gross_amount, platform_commission, net_amount, currency, status, available_at, paid_at, payout_reference, created_at')
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      const ledger = (data ?? []) as LedgerRow[];
      setRows(ledger);

      const vetIds = Array.from(new Set(ledger.map((row) => row.veterinarian_user_id)));
      const invoiceIds = Array.from(new Set(ledger.map((row) => row.invoice_id)));
      const [vetResult, invoiceResult] = await Promise.all([
        vetIds.length ? supabase.from('veterinarian_profiles').select('user_id, full_name').in('user_id', vetIds) : Promise.resolve({ data: [], error: null }),
        invoiceIds.length ? supabase.from('vet_consultation_invoices').select('id, invoice_number').in('id', invoiceIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (vetResult.error) throw vetResult.error;
      if (invoiceResult.error) throw invoiceResult.error;
      setProfiles(Object.fromEntries(((vetResult.data ?? []) as VetProfile[]).map((profile) => [profile.user_id, profile.full_name])));
      setInvoices(Object.fromEntries(((invoiceResult.data ?? []) as Invoice[]).map((invoice) => [invoice.id, invoice.invoice_number])));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load payout ledger');
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const reconcile = async (row: LedgerRow) => {
    const reference = (references[row.id] ?? '').trim();
    if (!reference) {
      toast.error('Enter the bank or M-Pesa transfer reference after completing the external payout.');
      return;
    }
    setBusyId(row.id);
    try {
      const { error } = await supabase.rpc('record_vet_payout_reconciliation', {
        p_ledger_id: row.id,
        p_external_reference: reference,
      });
      if (error) throw error;
      toast.success('Payout reconciliation recorded');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not reconcile payout');
    } finally {
      setBusyId(null);
    }
  };

  if (checking) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (!authorised) return (
    <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-20 text-center">
      <ShieldAlert className="mb-4 h-10 w-10 text-danger-600" />
      <h1 className="font-display text-xl font-semibold">Platform administrator access required</h1>
      <p className="mt-2 text-sm text-muted-foreground">Veterinarian payout reconciliation is restricted to platform super administrators.</p>
    </div>
  );

  return (
    <div className="mx-auto max-w-[90rem] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/app/vet/admin/billing"><ArrowLeft className="mr-2 h-4 w-4" />Back to veterinary billing</Link></Button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="h-6 w-6 text-leaf-700" />
            <div><h1 className="font-display text-2xl font-bold">Veterinarian payout reconciliation</h1><p className="text-sm text-muted-foreground">Review available net balances and record completed external transfers.</p></div>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Refresh
          </Button>
        </div>
      </div>

      <Card className="border-amber-500/30 bg-amber-50/60">
        <CardContent className="p-4 text-sm text-amber-950">
          <strong>Manual reconciliation only.</strong> This screen does not transfer money. Complete the approved bank or M-Pesa payout through your authorised payment channel first, then record its external reference here. Never mark a payout as paid before funds have been sent.
        </CardContent>
      </Card>

      {rows.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No veterinarian payout ledger entries yet.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => {
            const available = row.status === 'AVAILABLE' && (!row.available_at || new Date(row.available_at).getTime() <= Date.now());
            return (
              <Card key={row.id} className="rounded-2xl border-border/80 shadow-[0_1px_3px_rgba(15,61,46,0.035)]">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{profiles[row.veterinarian_user_id] || 'Veterinarian'} · {invoices[row.invoice_id] || row.invoice_id.slice(0, 8)}</p>
                      <p className="mt-1 text-sm text-muted-foreground">Gross {money(Number(row.gross_amount), row.currency)} · Commission {money(Number(row.platform_commission), row.currency)}</p>
                      <p className="text-lg font-semibold tabular-nums">Net payout: {money(Number(row.net_amount), row.currency)}</p>
                      <p className="text-xs text-muted-foreground">Created {new Date(row.created_at).toLocaleDateString()} · Available {row.available_at ? new Date(row.available_at).toLocaleDateString() : 'immediately'}</p>
                    </div>
                    <Badge variant={row.status === 'PAID' ? 'default' : row.status === 'AVAILABLE' ? 'secondary' : 'outline'}>{row.status}</Badge>
                  </div>
                  {row.status === 'PAID' ? (
                    <p className="text-sm text-muted-foreground">Paid {row.paid_at ? new Date(row.paid_at).toLocaleString() : '—'} · Reference: {row.payout_reference || '—'}</p>
                  ) : available ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                      <div className="flex-1 space-y-1">
                        <Label htmlFor={`payout-ref-${row.id}`}>External bank / M-Pesa transfer reference</Label>
                        <Input id={`payout-ref-${row.id}`} value={references[row.id] ?? ''} onChange={(event) => setReferences((current) => ({ ...current, [row.id]: event.target.value }))} placeholder="Enter completed transfer reference" maxLength={120} />
                      </div>
                      <Button onClick={() => void reconcile(row)} disabled={busyId === row.id || !(references[row.id] ?? '').trim()}>
                        {busyId === row.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Record completed payout
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">This entry is not yet eligible for payout reconciliation.</p>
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
