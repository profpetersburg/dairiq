'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText, Plus, Trash2, RefreshCw, Loader2, Printer, MessageCircle, Mail } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { fetchMyVetFarms, fetchVetConsultations, type VetFarm, type VetConsultation } from '@/lib/vet';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

type BillingAccount = { id: string; account_type: 'INDIVIDUAL' | 'CLINIC'; clinic_id: string | null; status: string };
type Line = { description: string; quantity: string; unit_price: string };
type Invoice = {
  id: string; invoice_number: string; farm_id: string; consultation_id: string | null;
  description: string | null; currency: string; gross_amount: number; platform_commission: number;
  vet_net_amount: number; status: string; due_at: string | null; created_at: string;
  vet_consultation_invoice_items: { line_number: number; description: string; quantity: number; unit_price: number; line_total: number }[];
};

const money = (value: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value); }
  catch { return `${currency} ${value.toFixed(2)}`; }
};

export default function VetInvoicesPage() {
  const { user } = useAuth();
  const [farms, setFarms] = useState<VetFarm[]>([]);
  const [consultations, setConsultations] = useState<VetConsultation[]>([]);
  const [accounts, setAccounts] = useState<BillingAccount[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [farmId, setFarmId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [consultationId, setConsultationId] = useState('');
  const [description, setDescription] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [items, setItems] = useState<Line[]>([{ description: 'Veterinary consultation', quantity: '1', unit_price: '' }]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currency, setCurrency] = useState('KES');

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { error: accountSetupError } = await supabase.rpc('ensure_vet_individual_billing_account');
      if (accountSetupError) throw accountSetupError;
      const [farmRows, accountResult, settingsResult] = await Promise.all([
        fetchMyVetFarms(user.id),
        supabase.from('vet_billing_accounts').select('id, account_type, clinic_id, status').eq('status', 'ACTIVE'),
        supabase.from('vet_platform_settings').select('currency').eq('id', 1).single(),
      ]);
      if (accountResult.error) throw accountResult.error;
      if (settingsResult.error) throw settingsResult.error;
      setCurrency(settingsResult.data.currency || 'KES');
      const accepted = farmRows.filter((farm) => farm.status === 'ACCEPTED');
      setFarms(accepted);
      const [consultRows, invoiceResult] = await Promise.all([
        fetchVetConsultations(accepted.map((farm) => farm.farm_id)),
        supabase.from('vet_consultation_invoices')
          .select('id, invoice_number, farm_id, consultation_id, description, currency, gross_amount, platform_commission, vet_net_amount, status, due_at, created_at, vet_consultation_invoice_items(line_number, description, quantity, unit_price, line_total)')
          .eq('veterinarian_user_id', user.id).order('created_at', { ascending: false }).limit(100),
      ]);
      if (invoiceResult.error) throw invoiceResult.error;
      setConsultations(consultRows);
      setAccounts((accountResult.data ?? []) as BillingAccount[]);
      setInvoices((invoiceResult.data ?? []) as unknown as Invoice[]);
      setFarmId((current) => current || accepted[0]?.farm_id || '');
      setAccountId((current) => current || (accountResult.data ?? []).find((a: BillingAccount) => a.account_type === 'INDIVIDUAL')?.id || '');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load invoice workspace');
    } finally { setLoading(false); }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const farmConsultations = useMemo(() => consultations.filter((c) =>
    c.farm_id === farmId && c.status === 'COMPLETED' &&
    !invoices.some((invoice) => invoice.consultation_id === c.id)
  ), [consultations, farmId, invoices]);

  const total = items.reduce((sum, item) => {
    const quantity = Number(item.quantity);
    const price = Number(item.unit_price);
    return sum + (Number.isFinite(quantity) && Number.isFinite(price) ? quantity * price : 0);
  }, 0);

  const createInvoice = async () => {
    if (!farmId || !accountId || items.some((item) => !item.description.trim() || Number(item.quantity) <= 0 || !Number.isFinite(Number(item.unit_price)) || Number(item.unit_price) < 0) || total <= 0) {
      toast.error('Select a farm and billing account, then enter valid invoice items with a total greater than zero.');
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('vet-create-invoice', {
        body: {
          farmId, billingAccountId: accountId, consultationId: consultationId || null,
          description, dueAt: dueAt ? new Date(dueAt).toISOString() : null,
          items: items.map((item) => ({ description: item.description.trim(), quantity: Number(item.quantity), unit_price: Number(item.unit_price) })),
        },
      });
      if (error) throw error;
      if (!data?.success || !data?.invoiceId) throw new Error(data?.error || 'Invoice could not be issued');
      toast.success('Invoice issued and added to the farmer’s Health → Invoices page.');
      setConsultationId('');
      setDescription('');
      setDueAt('');
      setItems([{ description: 'Veterinary consultation', quantity: '1', unit_price: '' }]);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not issue invoice');
    } finally { setSaving(false); }
  };

  const shareText = (invoice: Invoice) => {
    const farmName = farms.find((farm) => farm.farm_id === invoice.farm_id)?.farm_name ?? 'your farm';
    const lines = (invoice.vet_consultation_invoice_items ?? []).map((line) =>
      `• ${line.description}: ${line.quantity} × ${money(Number(line.unit_price), invoice.currency)} = ${money(Number(line.line_total), invoice.currency)}`
    );
    return `DairiQ veterinary invoice ${invoice.invoice_number}\nFarm: ${farmName}\n${lines.join('\n')}\nTotal: ${money(Number(invoice.gross_amount), invoice.currency)}\nStatus: ${invoice.status}`;
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/app/vet"><ArrowLeft className="mr-2 h-4 w-4" />Back to veterinary workspace</Link></Button>
        <div className="flex items-center gap-2"><FileText className="h-6 w-6 text-primary" /><h1 className="font-display text-2xl font-bold">Invoices and earnings</h1></div>
        <p className="text-sm text-muted-foreground">Issue itemised invoices to farms, including completed consultations or standalone veterinary services.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>Create and issue an invoice</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="invoice-farm">Farm</Label>
              <select id="invoice-farm" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={farmId} onChange={(e) => { setFarmId(e.target.value); setConsultationId(''); }}>
                <option value="">Select an accepted farm</option>{farms.map((farm) => <option key={farm.farm_id} value={farm.farm_id}>{farm.farm_name}</option>)}
              </select>
            </div>
            <div className="space-y-2"><Label htmlFor="invoice-account">Billing account</Label>
              <select id="invoice-account" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Select an active billing account</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.account_type === 'INDIVIDUAL' ? 'Individual veterinarian' : 'Clinic account'}{account.clinic_id ? ` · ${account.clinic_id.slice(0, 8)}` : ''}</option>)}
              </select>
            </div>
            <div className="space-y-2 md:col-span-2"><Label htmlFor="invoice-consultation">Completed consultation (optional)</Label>
              <select id="invoice-consultation" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={consultationId} onChange={(e) => setConsultationId(e.target.value)}>
                <option value="">Standalone invoice — not linked to a consultation</option>
                {farmConsultations.map((c) => <option key={c.id} value={c.id}>{new Date(c.completed_at ?? c.scheduled_at).toLocaleDateString()} · {c.reason || 'Consultation'}{c.animals ? ` · ${c.animals.tag} ${c.animals.name}` : ''}</option>)}
              </select>
            </div>
            <div className="space-y-2 md:col-span-2"><Label htmlFor="invoice-description">Invoice note (optional)</Label><Textarea id="invoice-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Additional details for the farmer" rows={2} maxLength={500} /></div>
            <div className="space-y-2"><Label htmlFor="invoice-due">Due date (optional)</Label><Input id="invoice-due" type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} /></div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between"><h3 className="font-semibold">Invoice items</h3><Button type="button" variant="outline" size="sm" onClick={() => setItems((current) => [...current, { description: '', quantity: '1', unit_price: '' }])} disabled={items.length >= 30}><Plus className="mr-1.5 h-4 w-4" />Add item</Button></div>
            {items.map((item, index) => <div key={index} className="grid gap-2 rounded-lg border p-3 md:grid-cols-[minmax(0,1fr)_100px_140px_40px] md:items-end">
              <div className="space-y-1"><Label>Item description</Label><Input value={item.description} maxLength={240} placeholder="Consultation, medicine, procedure, travel…" onChange={(e) => setItems((current) => current.map((line, i) => i === index ? { ...line, description: e.target.value } : line))} /></div>
              <div className="space-y-1"><Label>Quantity</Label><Input type="number" min="0.001" step="0.001" value={item.quantity} onChange={(e) => setItems((current) => current.map((line, i) => i === index ? { ...line, quantity: e.target.value } : line))} /></div>
              <div className="space-y-1"><Label>Unit price</Label><Input type="number" min="0" step="0.01" value={item.unit_price} placeholder="0.00" onChange={(e) => setItems((current) => current.map((line, i) => i === index ? { ...line, unit_price: e.target.value } : line))} /></div>
              <Button type="button" size="icon" variant="ghost" aria-label="Remove invoice item" disabled={items.length === 1} onClick={() => setItems((current) => current.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></Button>
            </div>)}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div><p className="text-xs text-muted-foreground">Invoice total · configured currency</p><p className="text-2xl font-bold tabular-nums">{money(total, currency)}</p></div>
            <Button onClick={() => void createInvoice()} disabled={saving || !farms.length || !accounts.length || total <= 0}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}Issue invoice</Button>
          </div>
          {accounts.length === 0 && <p className="text-sm text-amber-700">No active billing account is available. Complete individual or clinic billing setup first.</p>}
          {farms.length === 0 && <p className="text-sm text-muted-foreground">An accepted farm connection is required before issuing an invoice.</p>}
          <p className="text-xs text-muted-foreground">Invoices are issued immediately and become visible to the farm. Commission and veterinarian net earnings are snapshotted by the server using current platform settings.</p>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Issued invoices</h2><Button variant="outline" size="sm" onClick={() => void load()}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button></div>
      {invoices.length === 0 ? <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No invoices issued yet.</CardContent></Card> : invoices.map((invoice) => (
        <Card key={invoice.id}>
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{invoice.invoice_number}</p><Badge variant={invoice.status === 'PAID' ? 'default' : 'secondary'}>{invoice.status.replaceAll('_', ' ')}</Badge></div><p className="mt-1 text-xs text-muted-foreground">{farms.find((farm) => farm.farm_id === invoice.farm_id)?.farm_name ?? 'Farm'} · {new Date(invoice.created_at).toLocaleDateString()}</p></div>
              <div className="text-right"><p className="text-lg font-bold">{money(Number(invoice.gross_amount), invoice.currency)}</p><p className="text-xs text-muted-foreground">Your net: {money(Number(invoice.vet_net_amount), invoice.currency)}</p></div>
            </div>
            {invoice.description && <p className="text-sm text-muted-foreground">{invoice.description}</p>}
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-muted-foreground"><th className="py-2">Description</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Unit price</th><th className="py-2 text-right">Total</th></tr></thead><tbody>{(invoice.vet_consultation_invoice_items ?? []).map((line) => <tr key={line.line_number} className="border-b last:border-0"><td className="py-2">{line.description}</td><td className="py-2 text-right">{line.quantity}</td><td className="py-2 text-right">{money(Number(line.unit_price), invoice.currency)}</td><td className="py-2 text-right">{money(Number(line.line_total), invoice.currency)}</td></tr>)}</tbody></table></div>
            <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print / Save PDF</Button><Button variant="outline" size="sm" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(shareText(invoice))}`, '_blank', 'noopener,noreferrer')}><MessageCircle className="mr-2 h-4 w-4" />Share via WhatsApp</Button><Button variant="outline" size="sm" onClick={() => { window.location.href = `mailto:?subject=${encodeURIComponent(`DairiQ invoice ${invoice.invoice_number}`)}&body=${encodeURIComponent(shareText(invoice))}`; }}><Mail className="mr-2 h-4 w-4" />Share via email</Button></div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
