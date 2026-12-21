'use client';

import { useEffect, useState } from 'react';
import { CreditCard, Smartphone, Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { usePaymentProviders } from '@/lib/use-payment-providers';
import { toast } from 'sonner';

type Mode = 'both' | 'mpesa' | 'paystack';
const options = [
  { id: 'both', label: 'Both providers', detail: 'Direct M-Pesa and hosted Paystack' },
  { id: 'mpesa', label: 'M-Pesa only', detail: 'Direct M-Pesa and Modela insurance collection' },
  { id: 'paystack', label: 'Paystack only', detail: 'Hosted Paystack and its supported payment channels' },
] as const;

export function PaymentProviderSettingsCard() {
  const { settings, loading, error, refresh } = usePaymentProviders();
  const [mode, setMode] = useState<Mode>('both');
  const [revision, setRevision] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const currentMode = settings?.mpesa_enabled && settings?.paystack_enabled ? 'both' : settings?.mpesa_enabled ? 'mpesa' : 'paystack';
  useEffect(() => {
    if (settings && !dirty) {
      setMode(currentMode);
      setRevision(settings.revision);
    }
  }, [settings, dirty, currentMode]);
  const stale = !!settings && dirty && settings.revision !== revision;
  const save = async () => {
    if (!settings || stale || revision == null || mode === currentMode || reason.trim().length < 5 || saving) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc('set_platform_payment_providers', {
        p_mpesa_enabled: mode !== 'paystack', p_paystack_enabled: mode !== 'mpesa',
        p_expected_revision: revision, p_reason: reason.trim(),
      });
      if (error) throw error;
      setDirty(false);
      setReason('');
      await refresh();
      toast.success('Payment methods updated');
    } catch (err) {
      toast.error((err as {message?: string})?.message || 'Could not save payment methods');
      await refresh();
    } finally { setSaving(false); }
  };
  return <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base"><CreditCard className="h-5 w-5 text-primary"/> Payment methods</CardTitle>
      <CardDescription>Control new purchases across DairiQ. Existing payment attempts, refunds, payouts, and wallet credits are unaffected.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {loading ? <Loader2 className="h-5 w-5 animate-spin"/> : !settings ? <div><p className="text-sm text-destructive">{error}</p><Button variant="outline" onClick={()=>void refresh()}>Retry</Button></div> : <>
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="rounded-full border px-3 py-1"><Smartphone className="mr-1 inline h-4 w-4"/> M-Pesa: {settings.mpesa_enabled ? 'Enabled' : 'Disabled'}</span>
          <span className="rounded-full border px-3 py-1"><CreditCard className="mr-1 inline h-4 w-4"/> Paystack: {settings.paystack_enabled ? 'Enabled' : 'Disabled'}</span>
        </div>
        <fieldset disabled={saving} className="grid gap-2">
          <legend className="mb-2 text-sm font-semibold">Available providers</legend>
          {options.map(option=><label key={option.id} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3">
            <input type="radio" name="payment-provider-mode" className="mt-1" checked={mode===option.id} onChange={()=>{setMode(option.id);setDirty(true);setRevision(settings.revision);}}/>
            <span><span className="block text-sm font-medium">{option.label}</span><span className="block text-xs text-muted-foreground">{option.detail}</span></span>
          </label>)}
        </fieldset>
        {mode==='mpesa' && <p className="rounded-md border bg-muted/50 p-3 text-sm">New veterinary subscriptions and marketplace orders requiring Paystack settlement are unavailable in this mode. Existing payments can still be confirmed.</p>}
        {mode==='paystack' && <p className="rounded-md border bg-muted/50 p-3 text-sm">Modela insurance premiums currently require M-Pesa and cannot be initiated in this mode. Paystack may still offer mobile money through its hosted checkout.</p>}
        <div className="space-y-2">
          <Label htmlFor="payment-provider-reason">Reason for change</Label>
          <Textarea id="payment-provider-reason" value={reason} onChange={event=>{setReason(event.target.value);setDirty(true);}} maxLength={500} placeholder="Why are you changing payment availability?" disabled={saving}/>
        </div>
        {stale && <p className="text-sm text-destructive">Another administrator changed these settings. Reload before saving.</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={()=>void save()} disabled={saving||stale||mode===currentMode||reason.trim().length<5}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>} Save payment methods</Button>
          <Button variant="outline" onClick={()=>{setDirty(false);setReason('');void refresh();}} disabled={saving}>Reset</Button>
        </div>
      </>}
    </CardContent>
  </Card>;
}
