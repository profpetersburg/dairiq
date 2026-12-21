'use client';

import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Mail, MessageSquare, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

type Settings = { email_enabled: boolean; sms_enabled: boolean };
export function DeliveryCodeSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [initial, setInitial] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('delivery_code_notification_settings').select('email_enabled,sms_enabled').eq('id',true).single();
    if (!error && data) { setSettings(data); setInitial(data); }
    else toast.error('Could not load delivery code notification settings');
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const save = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.from('delivery_code_notification_settings').update(settings).eq('id',true).select('email_enabled,sms_enabled').single();
      if (error || !data) throw error ?? new Error('Permission denied');
      setSettings(data); setInitial(data); toast.success('Delivery code notification settings saved');
    } catch { toast.error('Could not save delivery code notification settings'); }
    finally { setSaving(false); }
  };
  const changed = settings?.email_enabled !== initial?.email_enabled || settings?.sms_enabled !== initial?.sms_enabled;
  return <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-5 w-5 text-primary"/> Delivery confirmation code</CardTitle>
      <CardDescription>Buyers always receive a six-digit in-app code when their driver arrives. Enable additional channels using DairiQ's existing email and SMS providers.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {loading ? <Loader2 className="h-5 w-5 animate-spin"/> : !settings ?
        <Button variant="outline" onClick={() => void load()}>Retry</Button> : <>
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <Label htmlFor="delivery-code-email" className="flex items-center gap-2"><Mail className="h-4 w-4"/> Send code by email</Label>
          <Switch id="delivery-code-email" checked={settings.email_enabled} disabled={saving} onCheckedChange={email_enabled => setSettings({...settings,email_enabled})}/>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <Label htmlFor="delivery-code-sms" className="flex items-center gap-2"><MessageSquare className="h-4 w-4"/> Send code by SMS</Label>
          <Switch id="delivery-code-sms" checked={settings.sms_enabled} disabled={saving} onCheckedChange={sms_enabled => setSettings({...settings,sms_enabled})}/>
        </div>
        <p className="text-xs text-muted-foreground">Changes apply to new buyer arrivals. Disabling a channel also stops queued codes that have not yet been sent. Missing contact details or provider configuration do not prevent in-app confirmation.</p>
        <Button onClick={() => void save()} disabled={saving || !changed}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>} Save notification settings</Button>
      </>}
    </CardContent>
  </Card>;
}
