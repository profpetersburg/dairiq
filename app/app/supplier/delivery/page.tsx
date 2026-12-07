'use client';

import { useEffect, useState } from 'react';
import {
  Loader2, AlertTriangle, Truck, Plus, MapPin, Clock, Info, Trash2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { formatMoney, type DeliveryZone } from '@/lib/marketplace';
import { cn } from '@/lib/utils';

type PricingMode = 'FLAT' | 'ORDER_VALUE' | 'WEIGHT_BASED' | 'DISTANCE_BAND';

type Band = { threshold: string; fee: string };

type ZoneForm = {
  id: string;
  name: string;
  pricing_mode: PricingMode;
  flat_fee: string;
  free_delivery_threshold: string;
  min_order_value: string;
  estimated_days_min: string;
  estimated_days_max: string;
  is_active: boolean;
  is_rural: boolean;
  bands: Band[];
};

const EMPTY_ZONE: ZoneForm = {
  id: '',
  name: '',
  pricing_mode: 'FLAT',
  flat_fee: '',
  free_delivery_threshold: '',
  min_order_value: '',
  estimated_days_min: '1',
  estimated_days_max: '3',
  is_active: true,
  is_rural: false,
  bands: [{ threshold: '', fee: '' }],
};

const PRICING_MODES: PricingMode[] = ['FLAT', 'ORDER_VALUE', 'WEIGHT_BASED', 'DISTANCE_BAND'];

/** Read whichever band column matches the pricing mode. */
function bandsFor(mode: PricingMode, zone: DeliveryZone): Band[] {
  if (mode === 'ORDER_VALUE') {
    const rules = zone.order_value_rules ?? [];
    if (rules.length === 0) return [{ threshold: '', fee: '' }];
    return rules.map((b) => ({ threshold: String(b.min_value ?? ''), fee: String(b.fee ?? '') }));
  }
  if (mode === 'WEIGHT_BASED') {
    const bands = zone.weight_bands ?? [];
    if (bands.length === 0) return [{ threshold: '', fee: '' }];
    return bands.map((b) => ({ threshold: String(b.max_kg ?? ''), fee: String(b.fee ?? '') }));
  }
  if (mode === 'DISTANCE_BAND') {
    const bands = zone.distance_bands ?? [];
    if (bands.length === 0) return [{ threshold: '', fee: '' }];
    return bands.map((b) => ({ threshold: String(b.max_km ?? ''), fee: String(b.fee ?? '') }));
  }
  return [{ threshold: '', fee: '' }];
}

function buildBands(mode: PricingMode, bands: Band[]) {
  const clean = bands
    .map((b) => ({ threshold: Number(b.threshold), fee: Number(b.fee) }))
    .filter((b) => Number.isFinite(b.threshold) && Number.isFinite(b.fee))
    .sort((a, b) => a.threshold - b.threshold);

  if (clean.length === 0) return null;
  if (mode === 'ORDER_VALUE') return clean.map((b) => ({ min_value: b.threshold, fee: b.fee }));
  if (mode === 'DISTANCE_BAND') return clean.map((b) => ({ max_km: b.threshold, fee: b.fee }));
  return clean.map((b) => ({ max_kg: b.threshold, fee: b.fee }));
}

export default function SupplierDeliveryPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading } = useSupplier();

  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<ZoneForm>(EMPTY_ZONE);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = async () => {
    if (!supplier) return;
    setLoading(true);
    setFailed(false);
    const { data, error } = await supabase
      .from('supplier_delivery_zones')
      .select('*')
      .eq('supplier_id', supplier.id)
      .order('name');
    if (error) {
      setFailed(true);
      setZones([]);
    } else {
      setZones((data ?? []) as DeliveryZone[]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
  }, [supplier]);

  const openNew = () => {
    setForm(EMPTY_ZONE);
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (zone: DeliveryZone) => {
    const mode = zone.pricing_mode as PricingMode;
    setForm({
      id: zone.id,
      name: zone.name,
      pricing_mode: mode,
      flat_fee: String(zone.flat_fee),
      free_delivery_threshold:
        zone.free_delivery_threshold != null ? String(zone.free_delivery_threshold) : '',
      min_order_value: zone.min_order_value != null ? String(zone.min_order_value) : '',
      estimated_days_min: String(zone.estimated_days_min),
      estimated_days_max: String(zone.estimated_days_max),
      is_active: zone.is_active,
      is_rural: Boolean(zone.is_rural),
      bands: bandsFor(mode, zone),
    });
    setFormError('');
    setShowForm(true);
  };

  const save = async () => {
    if (!supplier) return;
    setFormError('');

    if (!form.name.trim()) {
      setFormError(t('mp.del.validationName'));
      return;
    }
    const flatFee = Number(form.flat_fee);
    if (!Number.isFinite(flatFee) || flatFee < 0) {
      setFormError(t('mp.del.validationFee'));
      return;
    }
    const minDays = Number(form.estimated_days_min);
    const maxDays = Number(form.estimated_days_max);
    if (!Number.isFinite(minDays) || !Number.isFinite(maxDays) || minDays < 0 || maxDays < minDays) {
      setFormError(t('mp.del.validationEta'));
      return;
    }

    const bands = form.pricing_mode === 'FLAT' ? null : buildBands(form.pricing_mode, form.bands);
    if (form.pricing_mode !== 'FLAT' && !bands) {
      setFormError(t('mp.del.validationBands'));
      return;
    }

    setSaving(true);
    const payload = {
      supplier_id: supplier.id,
      name: form.name.trim(),
      pricing_mode: form.pricing_mode,
      flat_fee: flatFee,
      free_delivery_threshold: form.free_delivery_threshold
        ? Number(form.free_delivery_threshold)
        : null,
      min_order_value: form.min_order_value ? Number(form.min_order_value) : null,
      estimated_days_min: minDays,
      estimated_days_max: maxDays,
      is_active: form.is_active,
      is_rural: form.is_rural,
      distance_bands: form.pricing_mode === 'DISTANCE_BAND' ? bands : null,
      order_value_rules: form.pricing_mode === 'ORDER_VALUE' ? bands : null,
      weight_bands: form.pricing_mode === 'WEIGHT_BASED' ? bands : null,
    };

    let error;
    if (form.id) {
      ({ error } = await supabase
        .from('supplier_delivery_zones')
        .update(payload)
        .eq('id', form.id));
    } else {
      ({ error } = await supabase.from('supplier_delivery_zones').insert(payload));
    }

    setSaving(false);
    if (error) {
      setFormError(
        error.code === '23505' ? t('mp.del.duplicateName') : t('mp.saveFailed')
      );
      return;
    }
    toast.success(t('mp.del.saved'));
    setShowForm(false);
    await load();
  };

  const remove = async (zone: DeliveryZone) => {
    const { error } = await supabase
      .from('supplier_delivery_zones')
      .delete()
      .eq('id', zone.id);
    if (error) {
      toast.error(t('mp.saveFailed'));
      return;
    }
    toast.success(t('mp.del.deleted'));
    await load();
  };

  const toggleActive = async (zone: DeliveryZone) => {
    const { error } = await supabase
      .from('supplier_delivery_zones')
      .update({ is_active: !zone.is_active })
      .eq('id', zone.id);
    if (error) {
      toast.error(t('mp.saveFailed'));
      return;
    }
    await load();
  };

  if (supplierLoading || loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!supplier) {
    return (
      <Card className="mx-auto max-w-2xl">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          {t('mp.sup.getStartedBody')}
        </CardContent>
      </Card>
    );
  }

  const bandLabel = form.pricing_mode === 'ORDER_VALUE'
    ? t('mp.del.minValue')
    : form.pricing_mode === 'DISTANCE_BAND'
      ? 'Maximum road distance (km)'
      : t('mp.del.maxWeight');

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Truck className="h-6 w-6 text-primary" />
            {t('mp.del.title')}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.del.subtitle')}</p>
        </div>
        <Button onClick={openNew}>
          <Plus className="mr-1.5 h-4 w-4" />
          {t('mp.del.addZone')}
        </Button>
      </div>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {zones.length === 0 && !failed ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <MapPin className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">{t('mp.del.empty')}</p>
            <p className="max-w-md text-sm text-muted-foreground">{t('mp.del.emptyHint')}</p>
            <Button className="mt-1" onClick={openNew}>
              <Plus className="mr-1.5 h-4 w-4" />
              {t('mp.del.addZone')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {zones.map((zone) => (
            <Card key={zone.id} className={cn(!zone.is_active && 'opacity-60')}>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{zone.name}</p>
                      <Badge variant="outline" className="text-xs">
                        {t(`mp.del.mode.${zone.pricing_mode}`)}
                      </Badge>
                      {!zone.is_active && (
                        <Badge variant="secondary" className="text-xs">
                          {t('mp.del.inactive')}
                        </Badge>
                      )}
                    </div>
                    {zone.is_rural && <Badge variant="secondary" className="mt-1">Rural return allowance</Badge>}
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      {t('mp.del.etaValue', {
                        min: zone.estimated_days_min ?? '',
                        max: zone.estimated_days_max ?? '',
                      })}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Switch
                      checked={zone.is_active}
                      onCheckedChange={() => toggleActive(zone)}
                      aria-label={t('mp.del.active')}
                    />
                    <Button size="sm" variant="outline" onClick={() => openEdit(zone)}>
                      {t('common.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        if (window.confirm(t('mp.del.deletePrompt'))) remove(zone);
                      }}
                      aria-label={t('mp.del.delete')}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-muted-foreground">{t('mp.del.flatFee')}</p>
                    <p className="tabular-nums">{formatMoney(zone.flat_fee)}</p>
                  </div>
                  {zone.free_delivery_threshold != null && (
                    <div>
                      <p className="text-xs text-muted-foreground">{t('mp.del.freeAbove')}</p>
                      <p className="tabular-nums">{formatMoney(zone.free_delivery_threshold)}</p>
                    </div>
                  )}
                  {zone.min_order_value != null && (
                    <div>
                      <p className="text-xs text-muted-foreground">{t('mp.del.minOrder')}</p>
                      <p className="tabular-nums">{formatMoney(zone.min_order_value)}</p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto sm:items-center">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowForm(false)} />
          <Card className="relative my-4 w-full max-w-2xl">
            <CardHeader>
              <CardTitle>{form.id ? t('mp.del.editZone') : t('mp.del.newZone')}</CardTitle>
            </CardHeader>
            <CardContent className="max-h-[70vh] space-y-4 overflow-y-auto">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="z-name">{t('mp.del.name')}</Label>
                  <Input
                    id="z-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder={t('mp.del.namePlaceholder')}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label>{t('mp.del.pricingMode')}</Label>
                  <Select
                    value={form.pricing_mode}
                    onValueChange={(v) =>
                      setForm({
                        ...form,
                        pricing_mode: v as PricingMode,
                        bands: [{ threshold: '', fee: '' }],
                      })
                    }
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PRICING_MODES.map((m) => (
                        <SelectItem key={m} value={m}>{m === 'DISTANCE_BAND' ? 'Distance-based (road km)' : t(`mp.del.mode.${m}`)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {form.pricing_mode === 'DISTANCE_BAND' ? 'The buyer sees a delivery fee based on the automatically calculated road distance from your saved pickup GPS location.' : t(`mp.del.modeHint.${form.pricing_mode}`)}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="z-fee">{t('mp.del.flatFee')}</Label>
                  <Input
                    id="z-fee"
                    inputMode="decimal"
                    value={form.flat_fee}
                    onChange={(e) => setForm({ ...form, flat_fee: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="z-free">{t('mp.del.freeAbove')}</Label>
                  <Input
                    id="z-free"
                    inputMode="decimal"
                    value={form.free_delivery_threshold}
                    onChange={(e) => setForm({ ...form, free_delivery_threshold: e.target.value })}
                    placeholder={t('common.none')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="z-min">{t('mp.del.minOrder')}</Label>
                  <Input
                    id="z-min"
                    inputMode="decimal"
                    value={form.min_order_value}
                    onChange={(e) => setForm({ ...form, min_order_value: e.target.value })}
                    placeholder={t('common.none')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="z-eta-min">{t('mp.del.etaMin')}</Label>
                  <Input
                    id="z-eta-min"
                    inputMode="numeric"
                    value={form.estimated_days_min}
                    onChange={(e) => setForm({ ...form, estimated_days_min: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="z-eta-max">{t('mp.del.etaMax')}</Label>
                  <Input
                    id="z-eta-max"
                    inputMode="numeric"
                    value={form.estimated_days_max}
                    onChange={(e) => setForm({ ...form, estimated_days_max: e.target.value })}
                  />
                </div>
              </div>

              {form.pricing_mode !== 'FLAT' && (
                <div className="space-y-2 rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium">{t('mp.del.bands')}</p>
                      <p className="text-xs text-muted-foreground">
                        {t(`mp.del.bandsHint.${form.pricing_mode}`)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setForm({ ...form, bands: [...form.bands, { threshold: '', fee: '' }] })
                      }
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      {t('mp.del.addBand')}
                    </Button>
                  </div>

                  {form.bands.map((band, index) => (
                    <div key={index} className="flex items-end gap-2">
                      <div className="flex-1 space-y-1.5">
                        <Label className="text-xs">{bandLabel}</Label>
                        <Input
                          inputMode="decimal"
                          value={band.threshold}
                          onChange={(e) => {
                            const next = [...form.bands];
                            next[index] = { ...next[index], threshold: e.target.value };
                            setForm({ ...form, bands: next });
                          }}
                        />
                      </div>
                      <div className="flex-1 space-y-1.5">
                        <Label className="text-xs">{t('mp.del.bandFee')}</Label>
                        <Input
                          inputMode="decimal"
                          value={band.fee}
                          onChange={(e) => {
                            const next = [...form.bands];
                            next[index] = { ...next[index], fee: e.target.value };
                            setForm({ ...form, bands: next });
                          }}
                        />
                      </div>
                      {form.bands.length > 1 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() =>
                            setForm({
                              ...form,
                              bands: form.bands.filter((_, i) => i !== index),
                            })
                          }
                          aria-label={t('mp.del.removeBand')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
                <div>
                  <p className="text-sm font-medium">Rural delivery zone</p>
                  <p className="text-xs text-muted-foreground">Adds the configured partial return-distance allowance to driver earnings.</p>
                </div>
                <Switch
                  checked={form.is_rural}
                  onCheckedChange={(v) => setForm({ ...form, is_rural: v })}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
                <div>
                  <p className="text-sm font-medium">{t('mp.del.active')}</p>
                  <p className="text-xs text-muted-foreground">{t('mp.del.activeHint')}</p>
                </div>
                <Switch
                  checked={form.is_active}
                  onCheckedChange={(v) => setForm({ ...form, is_active: v })}
                />
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">{t('mp.del.feeNote')}</p>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                  <p className="text-xs text-destructive">{formError}</p>
                </div>
              )}
            </CardContent>
            <div className="flex justify-end gap-2 border-t border-border p-4">
              <Button variant="ghost" onClick={() => setShowForm(false)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('mp.del.save')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
