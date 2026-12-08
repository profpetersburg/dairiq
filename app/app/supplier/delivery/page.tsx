'use client';

import { useEffect, useState } from 'react';
import { Loader2, Truck, MapPin, AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useSupplier } from '@/lib/use-supplier';

export default function SupplierDeliveryPage() {
  const { supplier, loading } = useSupplier();
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (supplier) setEnabled(supplier.marketplace_delivery_enabled !== false);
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

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (!supplier) return <Card className="mx-auto max-w-2xl"><CardContent className="py-12 text-center text-sm text-muted-foreground">Complete supplier onboarding to manage delivery availability.</CardContent></Card>;

  const hasPickup = supplier.location_lat != null && supplier.location_lng != null;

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
          <div className="rounded-lg border border-border p-4">
            <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" /><p className="text-sm font-medium">Supplier pickup location</p></div>
            <div className="mt-2 flex items-center gap-2">
              <Badge variant={hasPickup ? 'default' : 'destructive'}>{hasPickup ? 'GPS location saved' : 'GPS location required'}</Badge>
            </div>
            {hasPickup && <p className="mt-2 font-mono text-xs text-muted-foreground">{supplier.location_lat?.toFixed(5)}, {supplier.location_lng?.toFixed(5)}</p>}
            {!hasPickup && <div className="mt-3 flex items-start gap-2 text-xs text-amber-700"><AlertTriangle className="h-4 w-4 shrink-0" />Capture your pickup GPS location in Supplier Onboarding before enabling delivery.</div>}
          </div>
          <p className="text-xs text-muted-foreground">Only verified supplier-linked drivers or vehicles with current nearby location, active status and sufficient capacity are offered to buyers. A driver already completing another delivery cannot be assigned until that delivery is complete.</p>
        </CardContent>
      </Card>
    </div>
  );
}
