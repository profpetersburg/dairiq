'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { supabase } from '@/lib/supabase';
import { farmerContactPhone, normalizeKenyanMobile, FARMER_CONTACT_PHONE_KEY } from '@/lib/signup-journey';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function FarmerContactSettings() {
  const { user } = useAuth();
  const { language } = usePreferences();
  const sw = language === 'sw';
  const current = farmerContactPhone(user?.user_metadata);
  const [phone, setPhone] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || busy) return;
    setError('');
    setSaved(false);
    const normalized = normalizeKenyanMobile(phone);
    if (!normalized) {
      setError(sw ? 'Weka nambari halali ya simu ya Kenya.' : 'Enter a valid Kenyan mobile number.');
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.updateUser({ data: { [FARMER_CONTACT_PHONE_KEY]: normalized } });
      if (error || data.user?.id !== user.id || farmerContactPhone(data.user?.user_metadata) !== normalized)
        throw error ?? new Error('Contact number could not be confirmed');
      setPhone(normalized);
      setSaved(true);
    } catch {
      setError(sw ? 'Imeshindwa kuhifadhi nambari. Jaribu tena.' : 'Could not save your number. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return <Card>
    <CardHeader>
      <CardTitle>{sw ? 'Mawasiliano ya akaunti' : 'Account contact'}</CardTitle>
      <CardDescription>{sw ? 'Nambari yako ya simu ya Kenya kwa mawasiliano ya DairiQ.' : 'Your Kenyan mobile number for DairiQ account communications.'}</CardDescription>
    </CardHeader>
    <CardContent>
      <form className="space-y-3" onSubmit={save}>
        <Label htmlFor="settings-farmer-contact-phone">{sw ? 'Nambari ya simu' : 'Mobile number'}</Label>
        <Input id="settings-farmer-contact-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="0712345678" value={phone} disabled={busy} required onChange={e=>{setPhone(e.target.value);setSaved(false);setError('')}} />
        <p className="text-xs text-muted-foreground">{sw ? 'Nambari hii haibadilishi nambari ya M-Pesa, uthibitishaji wa kuingia au mawasiliano ya usafirishaji.' : 'This does not change your M-Pesa, sign-in verification or delivery contact number.'}</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {saved && <p role="status" className="text-sm text-success">{sw ? 'Nambari imehifadhiwa.' : 'Mobile number saved.'}</p>}
        <Button type="submit" disabled={busy}>{busy ? (sw ? 'Inahifadhi…' : 'Saving…') : (sw ? 'Hifadhi nambari' : 'Save mobile number')}</Button>
      </form>
    </CardContent>
  </Card>;
}
