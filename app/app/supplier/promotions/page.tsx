'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Loader2, AlertTriangle, Tag, Plus, Trash2, Pencil, Percent, Coins, Layers,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierCatalogue, fetchSupplierPromotions, createPromotion, updatePromotion,
  setPromotionActive, deletePromotion, validatePromotion, promotionIsLive, promotionTone,
  promotionSummary, formatDate, formatMoney, formatQuantity, PROMOTION_TYPES,
  type PromotionType, type Promotion, type SupplierProduct, type VolumeTier, type PromotionInput,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

/** Local date-time string for an <input type="datetime-local">. */
function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

type FormState = {
  id: string;
  name: string;
  promotionType: PromotionType;
  productId: string;
  discountPct: string;
  discountAmount: string;
  minQuantity: string;
  tiers: VolumeTier[];
  startsAt: string;
  endsAt: string;
  isActive: boolean;
};

function emptyForm(): FormState {
  return {
    id: '',
    name: '',
    promotionType: 'PERCENT_OFF',
    productId: '',
    discountPct: '',
    discountAmount: '',
    minQuantity: '1',
    tiers: [{ min_qty: 10, discount_pct: 5 }],
    startsAt: toLocalInput(new Date()),
    endsAt: '',
    isActive: true,
  };
}

const TYPE_ICON = {
  PERCENT_OFF: Percent,
  AMOUNT_OFF: Coins,
  VOLUME_TIER: Layers,
} as const;

export default function SupplierPromotionsPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading } = useSupplier();

  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [products, setProducts] = useState<SupplierProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    if (!supplier) return;
    setLoading(true);
    setFailed(false);
    try {
      const [promoRows, productRows] = await Promise.all([
        fetchSupplierPromotions(supplier.id),
        fetchSupplierCatalogue(),
      ]);
      setPromotions(promoRows);
      setProducts(productRows);
    } catch {
      setFailed(true);
      setPromotions([]);
      setProducts([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplier]);

  const productName = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) map.set(p.id, p.name);
    return map;
  }, [products]);

  const openNew = () => {
    setForm(emptyForm());
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (promo: Promotion) => {
    setForm({
      id: promo.id,
      name: promo.name,
      promotionType: promo.promotion_type,
      productId: promo.product_id ?? '',
      discountPct: promo.discount_pct != null ? String(promo.discount_pct) : '',
      discountAmount: promo.discount_amount != null ? String(promo.discount_amount) : '',
      minQuantity: String(promo.min_quantity),
      tiers: promo.tier_thresholds && promo.tier_thresholds.length > 0
        ? promo.tier_thresholds
        : [{ min_qty: 10, discount_pct: 5 }],
      startsAt: toLocalInput(new Date(promo.starts_at)),
      endsAt: promo.ends_at ? toLocalInput(new Date(promo.ends_at)) : '',
      isActive: promo.is_active,
    });
    setFormError('');
    setShowForm(true);
  };

  const buildInput = (): PromotionInput => ({
    name: form.name,
    promotionType: form.promotionType,
    productId: form.productId || null,
    discountPct: form.discountPct ? Number(form.discountPct) : null,
    discountAmount: form.discountAmount ? Number(form.discountAmount) : null,
    minQuantity: form.minQuantity ? Number(form.minQuantity) : 1,
    tiers: form.tiers,
    startsAt: new Date(form.startsAt).toISOString(),
    endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
    isActive: form.isActive,
  });

  const save = async () => {
    if (!supplier) return;
    setFormError('');
    const input = buildInput();

    const problem = validatePromotion(input);
    if (problem) {
      setFormError(t(`mp.promo.error.${problem}`));
      return;
    }

    setSaving(true);
    try {
      if (form.id) await updatePromotion(form.id, supplier.id, input);
      else await createPromotion(supplier.id, input);
      toast.success(t('mp.promo.saved'));
      setShowForm(false);
      await load();
    } catch {
      setFormError(t('mp.saveFailed'));
    }
    setSaving(false);
  };

  const toggle = async (promo: Promotion) => {
    setBusy(promo.id);
    try {
      await setPromotionActive(promo.id, !promo.is_active);
      await load();
    } catch {
      toast.error(t('mp.saveFailed'));
    }
    setBusy(null);
  };

  const remove = async (promo: Promotion) => {
    if (!window.confirm(t('mp.promo.deletePrompt'))) return;
    setBusy(promo.id);
    try {
      await deletePromotion(promo.id);
      toast.success(t('mp.promo.deleted'));
      await load();
    } catch {
      toast.error(t('mp.saveFailed'));
    }
    setBusy(null);
  };

  const setTier = (index: number, patch: Partial<VolumeTier>) => {
    setForm((prev) => ({
      ...prev,
      tiers: prev.tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)),
    }));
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

  const liveCount = promotions.filter(promotionIsLive).length;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            <Tag className="h-6 w-6 text-primary" />
            {t('mp.promo.title')}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.promo.subtitle')}</p>
        </div>
        <Button onClick={openNew} className="min-h-touch w-full sm:w-auto">
          <Plus className="mr-1.5 h-4 w-4" />
          {t('mp.promo.add')}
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

      {promotions.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('mp.promo.liveCount', { count: liveCount, total: promotions.length })}
        </p>
      )}

      {promotions.length === 0 && !failed ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <Tag className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">{t('mp.promo.empty')}</p>
            <p className="max-w-md text-sm text-muted-foreground">{t('mp.promo.emptyHint')}</p>
            <Button className="mt-1" onClick={openNew}>
              <Plus className="mr-1.5 h-4 w-4" />
              {t('mp.promo.add')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {promotions.map((promo) => {
            const Icon = TYPE_ICON[promo.promotion_type];
            const live = promotionIsLive(promo);
            return (
              <Card key={promo.id}>
                <CardContent className="flex min-w-0 flex-col gap-3 p-3 sm:flex-row sm:items-start sm:p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                    <Icon className="h-5 w-5 text-primary" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold">{promo.name}</p>
                      <Badge variant="outline" className={cn('text-xs', promotionTone(promo))}>
                        {live
                          ? t('mp.promo.stateLive')
                          : promo.is_active
                            ? t('mp.promo.stateScheduled')
                            : t('mp.promo.statePaused')}
                      </Badge>
                      <Badge variant="secondary" className="text-xs">
                        {t(`mp.promo.type.${promo.promotion_type}`)}
                      </Badge>
                    </div>

                    <p className="mt-1 text-sm font-medium text-primary">
                      {promotionSummary(promo)}
                    </p>

                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {promo.product_id
                        ? productName.get(promo.product_id) ?? t('mp.promo.unknownProduct')
                        : t('mp.promo.allProducts')}
                      {' · '}
                      {t('mp.promo.minQty', { qty: formatQuantity(promo.min_quantity) })}
                    </p>

                    <p className="text-xs text-muted-foreground">
                      {t('mp.promo.window', {
                        from: formatDate(promo.starts_at),
                        to: promo.ends_at ? formatDate(promo.ends_at) : t('mp.promo.noEnd'),
                      })}
                    </p>
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
                    <div className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5">
                      <span className="text-xs text-muted-foreground">
                        {promo.is_active ? t('mp.promo.on') : t('mp.promo.off')}
                      </span>
                      <Switch
                        checked={promo.is_active}
                        disabled={busy === promo.id}
                        onCheckedChange={() => toggle(promo)}
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-touch flex-1 sm:flex-none"
                      disabled={busy === promo.id}
                      onClick={() => openEdit(promo)}
                    >
                      <Pencil className="mr-1 h-3.5 w-3.5" />
                      {t('common.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="min-h-touch w-11 text-muted-foreground hover:text-destructive"
                      aria-label={t('common.delete')}
                      disabled={busy === promo.id}
                      onClick={() => remove(promo)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <button type="button" aria-label={t('common.close')} className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowForm(false)} />
          <Card role="dialog" aria-modal="true" aria-labelledby="supplier-promotion-form-title" className="relative flex max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full flex-col overflow-hidden rounded-b-none rounded-t-2xl sm:my-4 sm:max-h-[min(85dvh,900px)] sm:max-w-2xl sm:rounded-2xl">
            <CardHeader>
              <CardTitle id="supplier-promotion-form-title">{form.id ? t('mp.promo.edit') : t('mp.promo.new')}</CardTitle>
              <p className="text-sm text-muted-foreground">{t('mp.promo.formHint')}</p>
            </CardHeader>
            <CardContent className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-5 sm:px-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="pr-name">{t('mp.promo.name')}</Label>
                  <Input
                    id="pr-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder={t('mp.promo.namePlaceholder')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>{t('mp.promo.typeLabel')}</Label>
                  <Select
                    value={form.promotionType}
                    onValueChange={(v) => setForm({ ...form, promotionType: v as PromotionType })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PROMOTION_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {t(`mp.promo.type.${type}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {t(`mp.promo.typeHint.${form.promotionType}`)}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label>{t('mp.promo.appliesTo')}</Label>
                  <Select
                    value={form.productId || 'all'}
                    onValueChange={(v) => setForm({ ...form, productId: v === 'all' ? '' : v })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('mp.promo.allProducts')}</SelectItem>
                      {products.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} — {formatMoney(p.unit_price, p.currency)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {form.promotionType === 'PERCENT_OFF' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="pr-pct">{t('mp.promo.discountPct')}</Label>
                    <Input
                      id="pr-pct"
                      inputMode="decimal"
                      value={form.discountPct}
                      onChange={(e) => setForm({ ...form, discountPct: e.target.value })}
                    />
                  </div>
                )}

                {form.promotionType === 'AMOUNT_OFF' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="pr-amt">{t('mp.promo.discountAmount')}</Label>
                    <Input
                      id="pr-amt"
                      inputMode="decimal"
                      value={form.discountAmount}
                      onChange={(e) => setForm({ ...form, discountAmount: e.target.value })}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="pr-min">{t('mp.promo.minQuantity')}</Label>
                  <Input
                    id="pr-min"
                    inputMode="decimal"
                    value={form.minQuantity}
                    onChange={(e) => setForm({ ...form, minQuantity: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">{t('mp.promo.minQuantityHint')}</p>
                </div>

                {form.promotionType === 'VOLUME_TIER' && (
                  <div className="space-y-2 sm:col-span-2">
                    <Label>{t('mp.promo.tiers')}</Label>
                    <p className="text-xs text-muted-foreground">{t('mp.promo.tiersHint')}</p>
                    <div className="space-y-2">
                      {form.tiers.map((tier, index) => (
                        <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-end gap-2">
                          <div className="flex-1 space-y-1">
                            <Label className="text-xs text-muted-foreground">
                              {t('mp.promo.tierFrom')}
                            </Label>
                            <Input
                              inputMode="decimal"
                              value={String(tier.min_qty)}
                              onChange={(e) => setTier(index, { min_qty: Number(e.target.value) })}
                            />
                          </div>
                          <div className="flex-1 space-y-1">
                            <Label className="text-xs text-muted-foreground">
                              {t('mp.promo.tierPercent')}
                            </Label>
                            <Input
                              inputMode="decimal"
                              value={String(tier.discount_pct)}
                              onChange={(e) => setTier(index, { discount_pct: Number(e.target.value) })}
                            />
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground hover:text-destructive"
                            disabled={form.tiers.length <= 1}
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                tiers: prev.tiers.filter((_, i) => i !== index),
                              }))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          tiers: [...prev.tiers, { min_qty: 1, discount_pct: 1 }],
                        }))
                      }
                    >
                      <Plus className="mr-1.5 h-3.5 w-3.5" />
                      {t('mp.promo.addTier')}
                    </Button>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="pr-start">{t('mp.promo.startsAt')}</Label>
                  <Input
                    id="pr-start"
                    type="datetime-local"
                    value={form.startsAt}
                    onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pr-end">{t('mp.promo.endsAt')}</Label>
                  <Input
                    id="pr-end"
                    type="datetime-local"
                    value={form.endsAt}
                    onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">{t('mp.promo.endsAtHint')}</p>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
                  <div>
                    <p className="text-sm font-medium">{t('mp.promo.isActive')}</p>
                    <p className="text-xs text-muted-foreground">{t('mp.promo.isActiveHint')}</p>
                  </div>
                  <Switch
                    checked={form.isActive}
                    onCheckedChange={(v) => setForm({ ...form, isActive: v })}
                  />
                </div>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                  <p className="text-xs text-destructive">{formError}</p>
                </div>
              )}
            </CardContent>
            <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
              <Button variant="ghost" className="min-h-touch w-full sm:w-auto" onClick={() => setShowForm(false)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={save} className="min-h-touch w-full sm:w-auto" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {saving ? t('mp.prod.saving') : t('mp.promo.save')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
