'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, AlertTriangle, PackageOpen, Plus, PackageX } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierCatalogue, formatMoney, formatQuantity, productImageUrl,
  stockState, PRODUCT_CATEGORIES, type SupplierProduct,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import { uploadProductImage } from '@/lib/marketplace-image';

const EMPTY_FORM = {
  id: '',
  name: '',
  description: '',
  category: '',
  brand: '',
  sku: '',
  unit: '',
  pack_size: '',
  pack_size_unit: '',
  unit_weight_kg: '',
  unit_volume_litres: '',
  unit_price: '',
  stock_on_hand: '',
  low_stock_threshold: '',
  min_order_qty: '1',
  max_order_qty: '',
  is_active: true,
  is_published: false,
  image_path: '',
};

type FormState = typeof EMPTY_FORM;

export default function SupplierProductsPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading } = useSupplier();

  const [products, setProducts] = useState<SupplierProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState('');
  const [stockTarget, setStockTarget] = useState<SupplierProduct | null>(null);
  const [stockForm, setStockForm] = useState({ quantity: '', reason: '', type: 'RESTOCK' });
  const [stockSaving, setStockSaving] = useState(false);
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const load = async () => {
    setLoading(true);
    setFailed(false);
    try {
      setProducts(await fetchSupplierCatalogue());
    } catch {
      setFailed(true);
      setProducts([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
  }, [supplier]);

  const openNew = () => {
    setForm(EMPTY_FORM);
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (p: SupplierProduct) => {
    setForm({
      id: p.id,
      name: p.name,
      description: p.description ?? '',
      category: p.category ?? '',
      brand: p.brand ?? '',
      sku: p.sku ?? '',
      unit: p.unit,
      pack_size: p.pack_size != null ? String(p.pack_size) : '',
      pack_size_unit: p.pack_size_unit ?? '',
      unit_weight_kg: p.unit_weight_kg != null ? String(p.unit_weight_kg) : '',
      unit_volume_litres: p.unit_volume_litres != null ? String(p.unit_volume_litres) : '',
      unit_price: String(p.unit_price),
      stock_on_hand: String(p.stock_on_hand),
      low_stock_threshold: p.low_stock_threshold != null ? String(p.low_stock_threshold) : '',
      min_order_qty: p.min_order_qty != null ? String(p.min_order_qty) : '1',
      max_order_qty: p.max_order_qty != null ? String(p.max_order_qty) : '',
      is_active: p.is_active,
      is_published: p.is_published,
      image_path: p.image_path ?? '',
    });
    setFormError('');
    setShowForm(true);
  };

  const uploadImage = async (file: File) => {
    if (!supplier) return;
    setUploading(true);
    try {
      const result = await uploadProductImage(supplier.id, file);
      if ('error' in result) {
        toast.error(
          result.error === 'unsupported'
            ? t('mp.prod.imageUnsupported')
            : result.error === 'too-large'
              ? t('mp.prod.imageTooLarge')
              : t('mp.onb.uploadFailed')
        );
        return;
      }
      setForm((prev) => ({ ...prev, image_path: result.path }));
      toast.success(t('mp.prod.imageUploaded'));
    } catch {
      toast.error(t('mp.onb.uploadFailed'));
    } finally {
      setUploading(false);
    }
  };

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) uploadImage(file);
  };

  const save = async () => {
    if (!supplier) return;
    setFormError('');

    if (!form.name.trim()) {
      setFormError(t('mp.prod.validationName'));
      return;
    }
    if (!form.unit.trim()) {
      setFormError(t('mp.prod.validationUnit'));
      return;
    }
    const price = Number(form.unit_price);
    if ((form.unit_weight_kg && (!Number.isFinite(Number(form.unit_weight_kg)) || Number(form.unit_weight_kg) <= 0)) || (form.unit_volume_litres && (!Number.isFinite(Number(form.unit_volume_litres)) || Number(form.unit_volume_litres) <= 0))) {
      setFormError('Enter a positive weight in kg and/or occupied volume in litres.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setFormError(t('mp.prod.validationPrice'));
      return;
    }

    setSaving(true);
    const base = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      category: form.category || null,
      brand: form.brand.trim() || null,
      sku: form.sku.trim() || null,
      unit: form.unit.trim(),
      pack_size: form.pack_size ? Number(form.pack_size) : null,
      pack_size_unit: form.pack_size_unit.trim() || null,
      unit_weight_kg: form.unit_weight_kg ? Number(form.unit_weight_kg) : null,
      unit_volume_litres: form.unit_volume_litres ? Number(form.unit_volume_litres) : null,
      unit_price: price,
      low_stock_threshold: form.low_stock_threshold ? Number(form.low_stock_threshold) : null,
      min_order_qty: form.min_order_qty ? Number(form.min_order_qty) : 1,
      max_order_qty: form.max_order_qty ? Number(form.max_order_qty) : null,
      is_active: form.is_active,
      is_published: form.is_published,
      image_path: form.image_path || null,
    };

    // Stock on hand is only writable through set_product_stock so every change is
    // journaled; it is set once at creation and adjusted from the dialog after that.
    let error;
    if (form.id) {
      ({ error } = await supabase
        .from('supplier_products')
        .update({ ...base, updated_at: new Date().toISOString() })
        .eq('id', form.id));
    } else {
      ({ error } = await supabase.from('supplier_products').insert({
        ...base,
        supplier_id: supplier.id,
        stock_on_hand: form.stock_on_hand ? Number(form.stock_on_hand) : 0,
      }));
    }

    if (error) {
      setFormError(t('mp.saveFailed'));
      setSaving(false);
      return;
    }

    toast.success(t('mp.prod.saved'));
    setShowForm(false);
    setSaving(false);
    await load();
  };

  const remove = async (p: SupplierProduct) => {
    const { error } = await supabase.rpc('delete_supplier_product', { p_product_id: p.id });
    if (error) {
      toast.error(
        error.code === 'P2003'
          ? t('mp.prod.deleteBlockedActiveOrders')
          : t('mp.saveFailed')
      );
      return;
    }
    toast.success(t('mp.prod.deleted'));
    await load();
  };

  const saveStock = async () => {
    if (!stockTarget) return;
    const quantity = Number(stockForm.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) {
      toast.error(t('mp.prod.validationQty'));
      return;
    }
    setStockSaving(true);
    const { error } = await supabase.rpc('set_product_stock', {
      p_product_id: stockTarget.id,
      p_new_quantity: quantity,
      p_reason: stockForm.reason || null,
      p_movement_type: stockForm.type,
    });
    if (error) {
      toast.error(t('mp.saveFailed'));
    } else {
      toast.success(t('mp.prod.adjustSaved'));
      setStockTarget(null);
      setStockForm({ quantity: '', reason: '', type: 'RESTOCK' });
      await load();
    }
    setStockSaving(false);
  };

  const lowStockCount = products.filter((p) => stockState(p) === 'low').length;
  const outOfStockCount = products.filter((p) => stockState(p) === 'out').length;
  const needsRestocking = lowStockCount + outOfStockCount;
  const visibleProducts = onlyLowStock
    ? products.filter((p) => stockState(p) !== 'ok')
    : products;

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

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('mp.prod.title')}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.prod.subtitle')}</p>
        </div>
        <Button onClick={openNew}>
          <Plus className="mr-1.5 h-4 w-4" />
          {t('mp.prod.addProduct')}
        </Button>
      </div>

      {supplier.status !== 'APPROVED' && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p className="text-sm text-muted-foreground">{t('mp.prod.publishedHint')}</p>
          </CardContent>
        </Card>
      )}

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {needsRestocking > 0 && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <PackageX className="h-5 w-5 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {lowStockCount > 0
                  ? t('mp.prod.lowStockSummary', { count: lowStockCount })
                  : t('mp.prod.outOfStockSummary', { count: outOfStockCount })}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t('mp.prod.lowStockSummaryHint')}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOnlyLowStock((v) => !v)}
            >
              {onlyLowStock ? t('mp.prod.showAllProducts') : t('mp.prod.showLowStockOnly')}
            </Button>
          </CardContent>
        </Card>
      )}

      {products.length === 0 && !failed ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <PackageOpen className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">{t('mp.prod.empty')}</p>
            <p className="text-sm text-muted-foreground">{t('mp.prod.emptyHint')}</p>
            <Button className="mt-1" onClick={openNew}>
              <Plus className="mr-1.5 h-4 w-4" />
              {t('mp.prod.addProduct')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {visibleProducts.map((p) => {
            const image = productImageUrl(p.image_path);
            const state = stockState(p);
            return (
              <Card key={p.id}>
                <CardContent className="flex flex-wrap items-center gap-3 p-3">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={image} alt={p.name} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <PackageOpen className="h-6 w-6 text-muted-foreground/60" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold">{p.name}</p>
                      {!p.is_published && (
                        <Badge variant="secondary" className="text-xs">{t('mp.prod.draftBadge')}</Badge>
                      )}
                      {state !== 'ok' && (
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-xs',
                            state === 'out'
                              ? 'border-destructive/20 text-destructive'
                              : 'border-warning/20 text-warning'
                          )}
                        >
                          {state === 'out' ? t('mp.outOfStock') : t('mp.prod.lowStockBadge')}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatMoney(p.unit_price, p.currency)} {t('mp.perUnit', { unit: p.unit })}
                      {p.category ? ` · ${p.category}` : ''}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('mp.prod.stock')}: {formatQuantity(p.stock_on_hand)}
                      {' · '}
                      {t('mp.prod.available')}: {formatQuantity(p.stock_available)}
                      {Number(p.stock_reserved) > 0 && (
                        <span className="ml-1">
                          ({t('mp.prod.reservedNote', { count: formatQuantity(p.stock_reserved) })})
                        </span>
                      )}
                    </p>
                    {p.low_stock_threshold != null && (
                      <p className="text-xs text-muted-foreground">
                        {t('mp.prod.lowStockThreshold')}: {formatQuantity(p.low_stock_threshold)}
                      </p>
                    )}
                  </div>

                  <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:shrink-0">
                    <Button
                      size="sm"
                      className="min-h-touch flex-1 whitespace-nowrap sm:flex-none"
                      variant="outline"
                      onClick={() => {
                        setStockTarget(p);
                        setStockForm({
                          quantity: String(p.stock_on_hand),
                          reason: '',
                          type: 'RESTOCK',
                        });
                      }}
                    >
                      {t('mp.prod.adjustStock')}
                    </Button>
                    <Button size="sm" className="min-h-touch flex-1 whitespace-nowrap sm:flex-none" variant="outline" onClick={() => openEdit(p)}>
                      {t('common.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="min-h-touch flex-1 whitespace-nowrap text-muted-foreground hover:text-destructive sm:flex-none"
                      onClick={() => {
                        if (window.confirm(t('mp.prod.deletePrompt'))) remove(p);
                      }}
                    >
                      {t('mp.prod.delete')}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto p-2 sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowForm(false)} />
          <Card className="relative my-2 flex max-h-[calc(100dvh-1rem)] w-full max-w-2xl flex-col overflow-hidden">
            <CardHeader>
              <CardTitle>{form.id ? t('mp.prod.editProduct') : t('mp.prod.newProduct')}</CardTitle>
            </CardHeader>
            <CardContent className="min-h-0 flex-1 space-y-4 overflow-y-auto">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="p-name">{t('mp.prod.name')}</Label>
                  <Input
                    id="p-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="p-desc">{t('mp.prod.description')}</Label>
                  <Textarea
                    id="p-desc"
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>{t('mp.prod.category')}</Label>
                  <Select
                    value={form.category || 'none'}
                    onValueChange={(v) => setForm({ ...form, category: v === 'none' ? '' : v })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t('common.none')}</SelectItem>
                      {PRODUCT_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="p-brand">{t('mp.prod.brand')}</Label>
                  <Input
                    id="p-brand"
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="p-unit">{t('mp.prod.unit')}</Label>
                  <Input
                    id="p-unit"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    placeholder={t('mp.unitHint')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="p-price">{t('mp.prod.price')}</Label>
                  <Input
                    id="p-price"
                    inputMode="decimal"
                    value={form.unit_price}
                    onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="p-pack">{t('mp.prod.packSize')}</Label>
                  <Input
                    id="p-pack"
                    inputMode="decimal"
                    value={form.pack_size}
                    onChange={(e) => setForm({ ...form, pack_size: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="p-packunit">{t('mp.prod.packSizeUnit')}</Label>
                  <Input
                    id="p-packunit"
                    value={form.pack_size_unit}
                    onChange={(e) => setForm({ ...form, pack_size_unit: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="p-weight">Weight per sellable unit (kg)</Label>
                  <Input id="p-weight" type="number" min="0.001" step="0.001" value={form.unit_weight_kg} onChange={(e) => setForm({ ...form, unit_weight_kg: e.target.value })} placeholder="e.g. 25" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="p-volume">Occupied volume per unit (litres)</Label>
                  <Input id="p-volume" type="number" min="0.001" step="0.001" value={form.unit_volume_litres} onChange={(e) => setForm({ ...form, unit_volume_litres: e.target.value })} placeholder="For bulky products" />
                </div>
                <div className="sm:col-span-2 rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">Enter the actual weight of one item or pack, not the pack-size number unless it represents kilograms. Delivery vehicle selection will be blocked when required measurements are missing.</div>
                <div className="space-y-1.5">
                  <Label htmlFor="p-sku">{t('mp.prod.sku')}</Label>
                  <Input
                    id="p-sku"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  />
                </div>

                {!form.id && (
                  <div className="space-y-1.5">
                    <Label htmlFor="p-stock">{t('mp.prod.stock')}</Label>
                    <Input
                      id="p-stock"
                      inputMode="decimal"
                      value={form.stock_on_hand}
                      onChange={(e) => setForm({ ...form, stock_on_hand: e.target.value })}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="p-low">{t('mp.prod.lowStockThreshold')}</Label>
                  <Input
                    id="p-low"
                    inputMode="decimal"
                    value={form.low_stock_threshold}
                    onChange={(e) => setForm({ ...form, low_stock_threshold: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="p-min">{t('mp.prod.minOrderQty')}</Label>
                  <Input
                    id="p-min"
                    inputMode="decimal"
                    value={form.min_order_qty}
                    onChange={(e) => setForm({ ...form, min_order_qty: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="p-max">{t('mp.prod.maxOrderQty')}</Label>
                  <Input
                    id="p-max"
                    inputMode="decimal"
                    value={form.max_order_qty}
                    onChange={(e) => setForm({ ...form, max_order_qty: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label>{t('mp.prod.image')}</Label>
                  <div className="flex items-center gap-3">
                    {form.image_path && productImageUrl(form.image_path) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={productImageUrl(form.image_path)!}
                        alt=""
                        className="h-16 w-16 rounded-lg object-cover"
                      />
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="cursor-pointer">
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={onPickFile}
                        />
                        <span className="inline-flex items-center rounded-md border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted">
                          {uploading ? (
                            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                          ) : null}
                          {t('mp.prod.uploadImage')}
                        </span>
                      </label>

                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{t('mp.prod.imageHint')}</p>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
                  <div>
                    <p className="text-sm font-medium">{t('mp.prod.isPublished')}</p>
                    <p className="text-xs text-muted-foreground">{t('mp.prod.publishedHint')}</p>
                  </div>
                  <Switch
                    checked={form.is_published}
                    onCheckedChange={(v) => setForm({ ...form, is_published: v })}
                  />
                </div>

                <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
                  <p className="text-sm font-medium">{t('mp.prod.isActive')}</p>
                  <Switch
                    checked={form.is_active}
                    onCheckedChange={(v) => setForm({ ...form, is_active: v })}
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
            <div className="flex flex-col-reverse gap-2 border-t border-border p-3 sm:flex-row sm:justify-end sm:p-4">
              <Button className="w-full sm:w-auto" variant="ghost" onClick={() => setShowForm(false)}>
                {t('common.cancel')}
              </Button>
              <Button className="w-full sm:w-auto" onClick={save} disabled={saving || uploading}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {saving ? t('mp.prod.saving') : t('mp.prod.save')}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {stockTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto p-2 sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setStockTarget(null)} />
          <Card className="relative my-2 max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto">
            <CardHeader>
              <CardTitle className="text-base">{t('mp.prod.adjustTitle')}</CardTitle>
              <p className="text-sm text-muted-foreground">{stockTarget.name}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>{t('mp.prod.adjustType')}</Label>
                <Select
                  value={stockForm.type}
                  onValueChange={(v) => setStockForm({ ...stockForm, type: v })}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['RESTOCK', 'ADJUSTMENT', 'RETURN', 'DAMAGE'].map((m) => (
                      <SelectItem key={m} value={m}>{t(`mp.prod.movement.${m}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="s-qty">{t('mp.prod.newQuantity')}</Label>
                <Input
                  id="s-qty"
                  inputMode="decimal"
                  value={stockForm.quantity}
                  onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="s-reason">{t('mp.prod.adjustReason')}</Label>
                <Input
                  id="s-reason"
                  value={stockForm.reason}
                  onChange={(e) => setStockForm({ ...stockForm, reason: e.target.value })}
                  placeholder={t('mp.prod.adjustReasonPlaceholder')}
                />
              </div>
            </CardContent>
            <div className="flex flex-col-reverse gap-2 border-t border-border p-3 sm:flex-row sm:justify-end sm:p-4">
              <Button className="w-full sm:w-auto" variant="ghost" onClick={() => setStockTarget(null)}>
                {t('common.cancel')}
              </Button>
              <Button className="w-full sm:w-auto" onClick={saveStock} disabled={stockSaving}>
                {stockSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('common.save')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
