'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Wallet, RefreshCw, Loader2, Smartphone, Landmark, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

type Ledger = { id: string; gross_amount: number; platform_commission: number; net_amount: number; currency: string; status: string; created_at: string; available_at: string | null };
type Account = { id: string; method: string; account_holder_name: string; destination_label: string; destination_masked: string; currency: string; status: string; is_default: boolean };
type Bank = { code: string; name: string; slug?: string | null };
type Payout = { id: string; gross_amount: number; processing_fee: number; amount: number; currency: string; status: string; requested_at: string; paid_at: string | null; failure_reason: string | null; provider_reference: string | null };

const money = (n: number, currency = 'KES') => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n);

export default function VetEarningsPage() {
  const { user } = useAuth();
  const [ledger, setLedger] = useState<Ledger[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [holder, setHolder] = useState('');
  const [phone, setPhone] = useState('+254');
  const [accountId, setAccountId] = useState('');
  const [payoutFees, setPayoutFees] = useState({ upTo1500: 20, upTo20000: 40, above20000: 60, bankUpTo10000: 80, bankUpTo50000: 120, bankUpTo999999: 140, bankAbove999999: 350 });
  const [method, setMethod] = useState<'MPESA' | 'BANK'>('MPESA');
  const [banks, setBanks] = useState<Bank[]>([]);
  const [bankCode, setBankCode] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [verifiedBankName, setVerifiedBankName] = useState('');
  const [verifyingBank, setVerifyingBank] = useState(false);
  const [bankSaving, setBankSaving] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [l, a, p, settings] = await Promise.all([
        supabase.from('vet_payout_ledger').select('id,gross_amount,platform_commission,net_amount,currency,status,created_at,available_at').eq('veterinarian_user_id', user.id).order('created_at', { ascending: false }).limit(500),
        supabase.from('vet_payout_accounts').select('id,method,account_holder_name,destination_label,destination_masked,currency,status,is_default').eq('veterinarian_user_id', user.id).eq('status', 'ACTIVE').order('created_at', { ascending: false }),
        supabase.from('vet_payout_requests').select('id,gross_amount,processing_fee,amount,currency,status,requested_at,paid_at,failure_reason,provider_reference').eq('veterinarian_user_id', user.id).order('requested_at', { ascending: false }).limit(100),
        supabase.from('vet_platform_settings').select('payout_fee_up_to_1500,payout_fee_up_to_20000,payout_fee_above_20000,bank_payout_fee_up_to_10000,bank_payout_fee_up_to_50000,bank_payout_fee_up_to_999999,bank_payout_fee_above_999999').eq('id',1).single(),
      ]);
      if (l.error) throw l.error; if (a.error) throw a.error; if (p.error) throw p.error; if (settings.error) throw settings.error;
      setLedger((l.data ?? []) as Ledger[]); setAccounts((a.data ?? []) as Account[]); setPayouts((p.data ?? []) as Payout[]);
      setPayoutFees({ upTo1500: Number(settings.data.payout_fee_up_to_1500), upTo20000: Number(settings.data.payout_fee_up_to_20000), above20000: Number(settings.data.payout_fee_above_20000), bankUpTo10000: Number(settings.data.bank_payout_fee_up_to_10000), bankUpTo50000: Number(settings.data.bank_payout_fee_up_to_50000), bankUpTo999999: Number(settings.data.bank_payout_fee_up_to_999999), bankAbove999999: Number(settings.data.bank_payout_fee_above_999999) });
      const { data: bankData, error: bankError } = await supabase.functions.invoke('vet-payouts', { body: { action: 'list_banks' } });
      if (bankError) throw bankError;
      if (!bankData?.success) throw new Error(bankData?.error || 'Could not load Kenyan banks');
      setBanks((bankData.banks ?? []) as Bank[]);
      const preferred = (a.data ?? []).find((x: Account) => x.is_default) ?? a.data?.[0];
      setAccountId((current) => current || preferred?.id || '');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not load earnings'); }
    finally { setLoading(false); }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const available = ledger.filter(x => x.status === 'AVAILABLE' && (!x.available_at || new Date(x.available_at).getTime() <= Date.now())).reduce((s,x) => s + Number(x.net_amount), 0);
  const gross = ledger.reduce((s,x) => s + Number(x.gross_amount), 0);
  const commission = ledger.reduce((s,x) => s + Number(x.platform_commission), 0);
  const earned = ledger.reduce((s,x) => s + Number(x.net_amount), 0);
  const pending = ledger.filter(x => ['PENDING','REQUESTED'].includes(x.status)).reduce((s,x) => s + Number(x.net_amount), 0);
  const paid = ledger.filter(x => x.status === 'PAID').reduce((s,x) => s + Number(x.net_amount), 0);
  const selectedAccount = accounts.find((a) => a.id === accountId);
  const feeSchedule = selectedAccount?.method === 'BANK'
    ? { upTo10000: payoutFees.bankUpTo10000, upTo50000: payoutFees.bankUpTo50000, upTo999999: payoutFees.bankUpTo999999, above999999: payoutFees.bankAbove999999 }
    : payoutFees;
  const estimatedProcessingFee = selectedAccount?.method === 'BANK'
    ? (available <= 10000 ? feeSchedule.upTo10000 : available <= 50000 ? feeSchedule.upTo50000 : available <= 999999 ? feeSchedule.upTo999999 : feeSchedule.above999999)
    : (available <= 1500 ? feeSchedule.upTo1500 : available <= 20000 ? feeSchedule.upTo20000 : feeSchedule.above20000);
  const estimatedNetPayout = Math.max(0, available - estimatedProcessingFee);

  const saveAccount = async () => {
    if (!holder.trim() || !/^\+?254[17]\d{8}$/.test(phone.replace(/[\s-]/g,''))) { toast.error('Enter the M-Pesa account holder and a valid +254 phone number.'); return; }
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('vet-payouts', { body: { action: 'save_mpesa', accountHolderName: holder.trim(), phone: phone.replace(/[\s-]/g,'') } });
      if (error) throw error; if (!data?.success) throw new Error(data?.error || 'Could not save payout destination');
      toast.success('M-Pesa payout destination saved'); setHolder(''); await load();
      if (data.account?.id) setAccountId(data.account.id);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save payout destination'); }
    finally { setSaving(false); }
  };

  const verifyBank = async () => {
    if (!bankCode || !/^\d{5,20}$/.test(bankAccountNumber.trim())) { toast.error('Select a bank and enter a valid account number.'); return; }
    setVerifyingBank(true); setVerifiedBankName('');
    try {
      const { data, error } = await supabase.functions.invoke('vet-payouts', { body: { action: 'resolve_bank', bankCode, accountNumber: bankAccountNumber.trim() } });
      if (error) throw error;
      if (!data?.success || !data?.account?.accountName) throw new Error(data?.error || 'Could not verify bank account');
      setVerifiedBankName(String(data.account.accountName));
      toast.success('Bank account verified by Paystack');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not verify bank account'); }
    finally { setVerifyingBank(false); }
  };

  const saveBank = async () => {
    const bank = banks.find((b) => b.code === bankCode);
    if (!bank || !verifiedBankName) { toast.error('Verify the bank account before saving it.'); return; }
    setBankSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('vet-payouts', { body: { action: 'save_bank', bankCode, bankName: bank.name, accountNumber: bankAccountNumber.trim() } });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || 'Could not save bank account');
      toast.success('Bank payout account saved');
      setBankAccountNumber(''); setBankCode(''); setVerifiedBankName('');
      await load();
      if (data.account?.id) setAccountId(data.account.id);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save bank account'); }
    finally { setBankSaving(false); }
  };

  const requestPayout = async () => {
    if (!accountId) { toast.error('Add and select a payout destination first.'); return; }
    setRequesting(true);
    try {
      const { data, error } = await supabase.rpc('request_vet_payout', { p_payout_account_id: accountId });
      if (error) throw error;
      toast.success(`Payout submitted. Gross ${money(Number(data.gross_amount), data.currency)} · fee ${money(Number(data.processing_fee), data.currency)} · vet receives ${money(Number(data.amount), data.currency)}`);
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not submit payout request'); }
    finally { setRequesting(false); }
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  return <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
    <div className="space-y-2">
      <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/app/vet"><ArrowLeft className="mr-2 h-4 w-4" />Veterinary workspace</Link></Button>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-2xl font-bold">Earnings & payouts</h1><p className="text-sm text-muted-foreground">Track consultation income, DairiQ commission and payout requests.</p></div><Button variant="outline" onClick={() => void load()}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button></div>
    </div>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Gross billed</p><p className="mt-1 text-xl font-bold">{money(gross)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">DairiQ commission</p><p className="mt-1 text-xl font-bold">{money(commission)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Net invoiced</p><p className="mt-1 text-xl font-bold">{money(earned)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Available to withdraw</p><p className="mt-1 text-xl font-bold text-leaf-700">{money(available)}</p></CardContent></Card>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Awaiting farmer payment / payout</p><p className="mt-1 text-2xl font-bold">{money(pending)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Paid out</p><p className="mt-1 text-2xl font-bold">{money(paid)}</p></CardContent></Card>
    </div>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Wallet className="h-5 w-5" />Payout destination</CardTitle></CardHeader><CardContent className="space-y-4">
      {accounts.length > 0 && <div className="space-y-2">{accounts.map(a => <label key={a.id} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3"><input type="radio" name="payout-account" checked={accountId===a.id} onChange={() => setAccountId(a.id)} /><div className="flex-1"><p className="text-sm font-semibold">{a.destination_label} · {a.destination_masked}</p><p className="text-xs text-muted-foreground">{a.account_holder_name} · {a.method === 'BANK' ? 'Bank transfer' : 'M-Pesa'} {a.is_default ? '· Default' : ''}</p></div><Badge variant="secondary">{a.status}</Badge></label>)}</div>}
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <Button type="button" variant={method === 'MPESA' ? 'default' : 'outline'} onClick={() => setMethod('MPESA')}><Smartphone className="mr-2 h-4 w-4" />M-Pesa</Button>
        <Button type="button" variant={method === 'BANK' ? 'default' : 'outline'} onClick={() => setMethod('BANK')}><Landmark className="mr-2 h-4 w-4" />Bank account</Button>
      </div>
      {method === 'MPESA' ? <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1"><Label htmlFor="vet-payout-holder">M-Pesa account holder name</Label><Input id="vet-payout-holder" value={holder} onChange={e=>setHolder(e.target.value)} placeholder="Name registered to M-Pesa" /></div><div className="space-y-1"><Label htmlFor="vet-payout-phone">M-Pesa number</Label><Input id="vet-payout-phone" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+2547XXXXXXXX" /></div></div>
        <Button variant="outline" onClick={() => void saveAccount()} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Smartphone className="mr-2 h-4 w-4" />}Save M-Pesa destination</Button>
        <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">Your mobile number is sent securely to Paystack to create a transfer recipient. DairiQ stores the recipient reference and a masked number, not your full number.</p>
      </div> : <div className="space-y-3">
        <div className="space-y-1"><Label htmlFor="vet-bank-name">Kenyan bank</Label><select id="vet-bank-name" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={bankCode} onChange={e=>{setBankCode(e.target.value);setVerifiedBankName('');}}><option value="">Select your bank</option>{banks.map(b=><option key={b.code} value={b.code}>{b.name}</option>)}</select><p className="text-xs text-muted-foreground">Bank names and codes are loaded from Paystack's live KES bank directory.</p></div>
        <div className="space-y-1"><Label htmlFor="vet-bank-account">Bank account number</Label><Input id="vet-bank-account" inputMode="numeric" autoComplete="off" value={bankAccountNumber} onChange={e=>{setBankAccountNumber(e.target.value.replace(/\s/g,''));setVerifiedBankName('');}} placeholder="Enter your account number" /></div>
        <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" onClick={() => void verifyBank()} disabled={verifyingBank || !bankCode || !bankAccountNumber.trim()}>{verifyingBank ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}Verify account</Button>{verifiedBankName && <span className="text-sm font-medium text-green-700">Verified: {verifiedBankName}</span>}</div>
        <Button onClick={() => void saveBank()} disabled={bankSaving || !verifiedBankName}>{bankSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Landmark className="mr-2 h-4 w-4" />}Save bank account</Button>
        <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">Paystack verifies the account name against the selected bank and account number before registration. DairiQ stores the Paystack recipient reference, bank code and masked account number. Kenyan KEPSS payouts do not require branch details in Paystack's standard recipient API; we only request additional details if Paystack introduces a bank-specific requirement.</p>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"><div><p className="font-semibold">Request payout</p><p className="text-xs text-muted-foreground">Gross available {money(available)} · Estimated {selectedAccount?.method === 'BANK' ? 'bank' : 'M-Pesa'} processing fee {money(estimatedProcessingFee)} · You receive {money(estimatedNetPayout)}. Fee estimates are configurable separately by payout method.</p></div><Button onClick={() => void requestPayout()} disabled={requesting || estimatedNetPayout < 10 || !accountId}>{requesting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wallet className="mr-2 h-4 w-4" />}Withdraw · {money(estimatedNetPayout)}</Button></div>
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Payout history</CardTitle></CardHeader><CardContent className="space-y-3">
      {payouts.length===0 ? <p className="py-6 text-center text-sm text-muted-foreground">No payout requests yet.</p> : payouts.map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-b pb-3 last:border-0"><div><p className="font-semibold">You receive {money(Number(p.amount),p.currency)}</p><p className="text-xs text-muted-foreground">Gross {money(Number(p.gross_amount),p.currency)} · Processing fee {p.status==='FAILED'?'not charged':money(Number(p.processing_fee),p.currency)} · Requested {new Date(p.requested_at).toLocaleString()}{p.provider_reference ? ` · Ref ${p.provider_reference}` : ''}</p>{p.failure_reason && <p className="text-xs text-destructive">{p.failure_reason}</p>}</div><Badge variant={p.status==='PAID'?'default':p.status==='FAILED'?'destructive':'secondary'}>{p.status}</Badge></div>)}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Consultation earnings</CardTitle></CardHeader><CardContent className="space-y-2">
      {ledger.length===0 ? <p className="py-6 text-center text-sm text-muted-foreground">Paid consultation invoices will appear here.</p> : ledger.map(x => <div key={x.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-2 last:border-0"><div><p className="text-sm font-medium">{new Date(x.created_at).toLocaleDateString()}</p><p className="text-xs text-muted-foreground">Gross {money(Number(x.gross_amount),x.currency)} · DairiQ {money(Number(x.platform_commission),x.currency)}</p></div><div className="text-right"><p className="font-semibold">{money(Number(x.net_amount),x.currency)}</p><Badge variant="outline">{x.status}</Badge></div></div>)}
    </CardContent></Card>
  </div>;
}
