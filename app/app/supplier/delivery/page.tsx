'use client';

import { useEffect, useState } from 'react';
import { Loader2, Truck, MapPin, AlertTriangle, Save } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useSupplier } from '@/lib/use-supplier';
import { LocationPicker } from '@/components/marketplace/location-picker';
import { Button } from '@/components/ui/button';

export default function SupplierDeliveryPage() {
  const { supplier, loading, reload } = useSupplier();
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupLat, setPickupLat] = useState<number | null>(null);
  const [pickupLng, setPickupLng] = useState<number | null>(null);

  useEffect(() => {
    if (supplier) {
      setEnabled(supplier.marketplace_delivery_enabled !== false);
      setPickupAddress(supplier.physical_address ?? '');
      setPickupLat(supplier.location_lat ?? null);
      setPickupLng(supplier.location_lng ?? null);
    }
  }, [supplier]);

  const updateDelivery = async (next: boolean) => {
    if (!supplier) return;
    setSaving(true);
    const { error } = await supabase.from('suppliers')
      .update({ marketplace_delivery_enabled: next, updated_at: new Date().toISOString() })
      .eq('id', supplier.id);
    setSaving(false);
    if (error) {
      toast.error('Could not update delivery availability. Please try again.');
      return;
    }
    setEnabled(next);
    toast.success(next ? 'Marketplace delivery enabled.' : 'Marketplace delivery paused.');
  };

  const savePickupLocation = async () => {
    if (!supplier || pickupLat == null || pickupLng == null) {
      toast.error('Select a pickup point on the map or capture your current location.');
      return;
    }
    setSavingLocation(true);
    const { error } = await supabase.from('suppliers').update({
      physical_address: pickupAddress.trim() || null,
      location_lat: pickupLat,
      location_lng: pickupLng,
      updated_at: new Date().toISOString(),
    }).eq('id', supplier.id);
    setSavingLocation(false);
    if (error) {
      toast.error('Could not save the supplier pickup location. Please try again.');
      return;
    }
    await reload();
    toast.success('Supplier pickup location updated. New delivery routes will use this location.');
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (!supplier) return <Card className="mx-auto max-w-2xl"><CardContent className="py-12 text-center text-sm text-muted-foreground">Complete supplier onboarding to manage delivery availability.</CardContent></Card>;

  const hasPickup = pickupLat != null && pickupLng != null;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold"><Truck className="h-6 w-6 text-primary" />Delivery availability</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tell buyers whether your supplier fleet can fulfil marketplace deliveries. DairiQ calculates routes, vehicle capacity, availability and delivery charges.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Marketplace delivery</CardTitle>
          <CardDescription>You no longer need to create delivery zones or distance bands. Vehicle rates and capacity are managed centrally by DairiQ.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-4">
            <div>
              <p className="font-medium text-sm">Offer delivery to buyers</p>
              <p className="mt-1 text-xs text-muted-foreground">{enabled ? 'Eligible buyers can select delivery at checkout.' : 'Buyers can only choose self-collection while delivery is paused.'}</p>
            </div>
            <div className="flex items-center gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              <Switch checked={enabled} disabled={saving || !hasPickup} onCheckedChange={updateDelivery} aria-label="Offer marketplace delivery" />
            </div>
          </div>
          <div className="rounded-lg border border-border p-4 space-y-4">
            <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" /><p className="text-sm font-medium">Supplier pickup location</p></div>
            <p className="text-xs text-muted-foreground">Update the exact point where drivers collect your orders. This location is used for road routes, delivery charges and driver assignments.</p>
            <LocationPicker label="Pickup address / location" value={pickupAddress} coordinates={hasPickup ? { lat: pickupLat!, lng: pickupLng! } : null}
              onTextChange={(value) => { setPickupAddress(value); setPickupLat(null); setPickupLng(null); }}
              onSelect={(place) => { setPickupAddress(place.address); setPickupLat(place.lat); setPickupLng(place.lng); }}
              onCapture={(location) => { setPickupLat(location.lat); setPickupLng(location.lng); setPickupAddress((current) => current.trim() || 'Current GPS location'); toast.success('Current pickup location captured.'); }}
              helperText="Search for and select your collection point, or capture your current GPS location." />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><Badge variant={hasPickup ? 'default' : 'destructive'}>{hasPickup ? 'Pickup GPS location selected' : 'Pickup GPS location required'}</Badge>
                {hasPickup && <p className="mt-2 font-mono text-xs text-muted-foreground">{pickupLat!.toFixed(5)}, {pickupLng!.toFixed(5)}</p>}
                {!hasPickup && <p className="mt-2 text-xs text-amber-700">Select a map result or capture your current location before saving.</p>}
              </div>
              <Button onClick={savePickupLocation} disabled={savingLocation || !hasPickup || (pickupLat === supplier.location_lat && pickupLng === supplier.location_lng && pickupAddress === (supplier.physical_address ?? ''))}>
                {savingLocation ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save pickup location
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Only verified supplier-linked drivers or vehicles with current nearby location, active status and sufficient capacity are offered to buyers. A driver already completing another delivery cannot be assigned until that delivery is complete.</p>
        </CardContent>
      </Card>
    </div>
  );
}
