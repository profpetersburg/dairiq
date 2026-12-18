'use client';

import { useEffect, useState } from 'react';
import { Loader2, Truck, MapPin, Save } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useSupplier } from '@/lib/use-supplier';
import { usePreferences } from '@/lib/preferences-context';
import { useOrderData } from '@/components/supplier/use-supplier-data';
import { validPickupLocation } from '@/components/supplier/portal-workflow';
import { timeout } from '@/components/driver/journey';
import { LocationPicker } from '@/components/marketplace/location-picker';

export default function SupplierDeliveryPage() {
  const { supplier, setSupplier, reportError } = useSupplier();
  const { online } = useOrderData();
  const { t } = usePreferences();
  const [saving, setSaving] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [confirmPause, setConfirmPause] = useState(false);
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupLat, setPickupLat] = useState<number | null>(null);
  const [pickupLng, setPickupLng] = useState<number | null>(null);

  const savedAddress = supplier?.physical_address ?? '';
  const savedLat = supplier?.location_lat ?? null;
  const savedLng = supplier?.location_lng ?? null;
  useEffect(() => {
    setPickupAddress(savedAddress);
    setPickupLat(savedLat);
    setPickupLng(savedLng);
  }, [savedAddress, savedLat, savedLng]);

  if (!supplier) return null;
  const enabled = supplier.marketplace_delivery_enabled !== false;
  const hasPickup = validPickupLocation(pickupLat, pickupLng);
  const savedPickup = validPickupLocation(savedLat, savedLng);
  const dirty = pickupLat !== savedLat || pickupLng !== savedLng || pickupAddress !== savedAddress;

  const updateDelivery = async (next: boolean) => {
    if (!online || saving || savingLocation || (next && !savedPickup)) return;
    setSaving(true);
    try {
      const { error } = await timeout(supabase.from('suppliers').update({
        marketplace_delivery_enabled: next, updated_at: new Date().toISOString(),
      }).eq('id', supplier.id));
      if (error) throw error;
      setSupplier({ ...supplier, marketplace_delivery_enabled: next });
      setConfirmPause(false);
      toast.success(t(next ? 'mp.sui.deliveryEnabled' : 'mp.sui.deliveryPaused'));
    } catch (error) {
      reportError(error);
      toast.error(t('mp.sui.deliveryFailed'));
    } finally { setSaving(false); }
  };

  const savePickupLocation = async () => {
    if (!online || saving || savingLocation || !hasPickup) return;
    setSavingLocation(true);
    try {
      const updates = { physical_address: pickupAddress.trim() || null, location_lat: pickupLat, location_lng: pickupLng };
      const { error } = await timeout(supabase.from('suppliers').update({
        ...updates, updated_at: new Date().toISOString(),
      }).eq('id', supplier.id));
      if (error) throw error;
      setSupplier({ ...supplier, ...updates });
      toast.success(t('mp.sui.pickupSaved'));
    } catch (error) {
      reportError(error);
      toast.error(t('mp.sui.pickupFailed'));
    } finally { setSavingLocation(false); }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold"><Truck className="h-6 w-6 text-primary" aria-hidden />{t('mp.sui.deliveryTitle')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('mp.sui.deliverySubtitle')}</p>
      </header>
      <Card className="rounded-[20px]">
        <CardHeader>
          <CardTitle>{t('mp.sui.deliveryAvailability')}</CardTitle>
          <CardDescription>{t('mp.sui.deliveryRates')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-muted/50 p-4">
            <div>
              <p className="font-semibold">{t(enabled ? 'mp.sui.deliveryEnabledLabel' : 'mp.sui.deliveryPausedLabel')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t(enabled ? 'mp.sui.deliveryEnabledHint' : 'mp.sui.deliveryPausedHint')}</p>
            </div>
            <Truck className="h-8 w-8 shrink-0 text-primary" aria-hidden />
          </div>
          {!savedPickup && <p className="text-sm text-muted-foreground">{t('mp.sui.pickupRequired')}</p>}
          <Button className="min-h-14 w-full rounded-full" variant={enabled ? 'outline' : 'default'} disabled={!online || saving || savingLocation || (!enabled && !savedPickup)} onClick={() => enabled ? setConfirmPause(true) : void updateDelivery(true)}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{t(enabled ? 'mp.sui.pauseDelivery' : 'mp.sui.enableDelivery')}
          </Button>
        </CardContent>
      </Card>
      <Card className="rounded-[20px]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><MapPin className="h-5 w-5 text-primary" aria-hidden />{t('mp.sui.pickupTitle')}</CardTitle>
          <CardDescription>{t('mp.sui.pickupHint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <LocationPicker label={t('mp.sui.pickupAddress')} value={pickupAddress} coordinates={hasPickup ? { lat: pickupLat!, lng: pickupLng! } : null}
            onTextChange={value => { setPickupAddress(value); setPickupLat(null); setPickupLng(null); }}
            onSelect={place => { setPickupAddress(place.address); setPickupLat(place.lat); setPickupLng(place.lng); }}
            onCapture={location => {
              setPickupLat(location.lat);
              setPickupLng(location.lng);
              setPickupAddress(current => current.trim() || t('mp.sui.currentGps'));
              toast.success(t('mp.sui.gpsCaptured'));
            }}
            helperText={t('mp.sui.pickupSearch')} />
          <Badge variant="outline" className={hasPickup ? 'text-primary' : 'text-destructive'}>{t(hasPickup ? 'mp.sui.gpsSelected' : 'mp.sui.gpsRequired')}</Badge>
          {hasPickup && <p className="text-xs text-muted-foreground tabular-nums">{pickupLat!.toFixed(5)}, {pickupLng!.toFixed(5)}</p>}
          <Button className="min-h-14 w-full rounded-full" disabled={!online || saving || savingLocation || !hasPickup || !dirty} onClick={() => void savePickupLocation()}>
            {savingLocation ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}{t('mp.sui.savePickup')}
          </Button>
        </CardContent>
      </Card>
      <Dialog open={confirmPause} onOpenChange={value => { if (!saving) setConfirmPause(value); }}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-[20px] sm:max-w-md">
          <DialogHeader><DialogTitle>{t('mp.sui.pauseDelivery')}</DialogTitle><DialogDescription>{t('mp.sui.pauseHint')}</DialogDescription></DialogHeader>
          <Button className="h-14 rounded-full" disabled={!online || saving} onClick={() => void updateDelivery(false)}>{t('mp.sui.confirmPause')}</Button>
          <Button variant="outline" className="min-h-11 rounded-full" disabled={saving} onClick={() => setConfirmPause(false)}>{t('common.cancel')}</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
