'use client';

import { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { supabase } from '@/lib/supabase';
import { productImageUrl, PRODUCT_CATEGORIES, type SupplierProduct } from '@/lib/marketplace';
import { isLivestockCategory, isLivestockUnit, isWholeAnimalCount } from '@/lib/marketplace-livestock';
import { uploadProductImage } from '@/lib/marketplace-image';
import { toast } from 'sonner';

function formFor(product: SupplierProduct | null) {
  const value = (input: number | null | undefined) => input == null ? '' : String(input);
  return {
    name: product?.name ?? '', description: product?.description ?? '', category: product?.category ?? '',
    brand: product?.brand ?? '', sku: product?.sku ?? '', unit: product?.unit ?? '',
    pack_size: value(product?.pack_size), pack_size_unit: product?.pack_size_unit ?? '',
    unit_weight_kg: value(product?.unit_weight_kg), unit_volume_litres: value(product?.unit_volume_litres),
    unit_price: value(product?.unit_price), stock_on_hand: value(product?.stock_on_hand),
    low_stock_threshold: value(product?.low_stock_threshold), min_order_qty: value(product?.min_order_qty ?? 1),
    max_order_qty: value(product?.max_order_qty), is_active: product?.is_active ?? true,
    is_published: product?.is_published ?? false, image_path: product?.image_path ?? '',
  };
}

type Form = ReturnType<typeof formFor>;
type StringField = Exclude<keyof Form, 'is_active' | 'is_published'>;

export function ProductEditor({ product, online, onClose, onSaved }: {
  product: SupplierProduct | null; online: boolean; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const { supplier, reportError } = useSupplier();
  const { t } = usePreferences();
  const [form, setForm] = useState(() => formFor(product));
  const livestock = isLivestockCategory(form.category);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const setField = (key: StringField, value: string) => setForm(previous => ({ ...previous, [key]: value }));

  const setCategory = (category: string) => setForm(previous => {
    const nextLivestock = isLivestockCategory(category);
    if (nextLivestock) return { ...previous, category, unit: 'head', pack_size: '', pack_size_unit: '', unit_weight_kg: '', unit_volume_litres: '' };
    return { ...previous, category, unit: isLivestockUnit(previous.unit) ? '' : previous.unit };
  });

  const textField = (key: StringField, label: string, numeric = false) => (
    <div className="space-y-1.5" key={key}>
      <Label htmlFor={`product-${key}`}>{t(label)}</Label>
      <Input id={`product-${key}`} inputMode={numeric ? (livestock && key !== 'unit_price' ? 'numeric' : 'decimal') : 'text'} value={form[key]} className="min-h-11" onChange={event => setField(key, event.target.value)} />
    </div>
  );

  const upload = async (file: File) => {
    if (!supplier || !online || uploading || saving) return;
    setUploading(true);
    try {
      const result = await uploadProductImage(supplier.id, file);
      if ('error' in result) {
        toast.error(t(result.error === 'unsupported' ? 'mp.prod.imageUnsupported' : result.error === 'too-large' ? 'mp.prod.imageTooLarge' : 'mp.onb.uploadFailed'));
        return;
      }
      setField('image_path', result.path);
      toast.success(t('mp.prod.imageUploaded'));
    } catch (reason) {
      reportError(reason);
      toast.error(t('mp.onb.uploadFailed'));
    } finally { setUploading(false); }
  };

  const save = async () => {
    if (!supplier || !online || uploading || locked.current) return;
    setError('');
    if (!form.name.trim()) { setError(t('mp.prod.validationName')); return; }
    if (!form.unit.trim() || (!livestock && isLivestockUnit(form.unit))) { setError(t('mp.prod.validationUnit')); return; }
    if (livestock && ([form.stock_on_hand, form.low_stock_threshold, form.min_order_qty, form.max_order_qty].some(v => v !== '' && !isWholeAnimalCount(v)) || (product && !isWholeAnimalCount(product.stock_reserved)))) { setError(t('mp.livestock.wholeAnimals')); return; }
    const price = Number(form.unit_price);
    if (!Number.isFinite(price) || price <= 0) { setError(t('mp.prod.validationPrice')); return; }
    const positive = (value: string) => !value || (Number.isFinite(Number(value)) && Number(value) > 0);
    const nonNegative = (value: string) => !value || (Number.isFinite(Number(value)) && Number(value) >= 0);
    if (!livestock && (!positive(form.unit_weight_kg) || !positive(form.unit_volume_litres) || (form.is_published && !form.unit_weight_kg && !form.unit_volume_litres))) {
      setError(t('mp.sui.dimensionsRequired')); return;
    }
    if (!positive(form.pack_size) || !positive(form.min_order_qty) || !positive(form.max_order_qty)
      || !nonNegative(form.stock_on_hand) || !nonNegative(form.low_stock_threshold)
      || (form.max_order_qty && Number(form.max_order_qty) < Number(form.min_order_qty || 1))) {
      setError(t('mp.prod.validationQty')); return;
    }
    locked.current = true;
    setSaving(true);
    try {
      const values = {
        name: form.name.trim(), description: form.description.trim() || null,
        category: form.category || null, brand: form.brand.trim() || null, sku: form.sku.trim() || null,
        unit: livestock ? 'head' : form.unit.trim(), pack_size: !livestock && form.pack_size ? Number(form.pack_size) : null,
        pack_size_unit: livestock ? null : form.pack_size_unit.trim() || null, unit_price: price,
        unit_weight_kg: !livestock && form.unit_weight_kg ? Number(form.unit_weight_kg) : null,
        unit_volume_litres: !livestock && form.unit_volume_litres ? Number(form.unit_volume_litres) : null,
        low_stock_threshold: form.low_stock_threshold ? Number(form.low_stock_threshold) : null,
        min_order_qty: Number(form.min_order_qty || 1), max_order_qty: form.max_order_qty ? Number(form.max_order_qty) : null,
        is_active: form.is_active, is_published: form.is_published, image_path: form.image_path || null,
      };
      const result = product
        ? await supabase.from('supplier_products').update({ ...values, updated_at: new Date().toISOString() }).eq('id', product.id).eq('supplier_id', supplier.id)
        : await supabase.from('supplier_products').insert({ ...values, supplier_id: supplier.id, stock_on_hand: Number(form.stock_on_hand || 0) });
      if (result.error) throw result.error;
      toast.success(t('mp.prod.saved'));
      onClose();
      await onSaved();
    } catch (reason) {
      reportError(reason);
      setError(t('mp.saveFailed'));
    } finally { locked.current = false; setSaving(false); }
  };

  return (
    <Sheet open onOpenChange={open => { if (!open && !saving && !uploading) onClose(); }}>
      <SheetContent side="bottom" className="mx-auto max-h-[95dvh] max-w-2xl space-y-4 overflow-y-auto rounded-t-[20px] pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <SheetHeader>
          <SheetTitle>{t(product ? 'mp.prod.editProduct' : 'mp.prod.newProduct')}</SheetTitle>
          <SheetDescription>{t('mp.prod.subtitle')}</SheetDescription>
        </SheetHeader>
        {textField('name', 'mp.prod.name')}
        <div className="space-y-1.5"><Label htmlFor="product-description">{t('mp.prod.description')}</Label><Textarea id="product-description" rows={3} placeholder={livestock ? t('mp.livestock.descriptionHint') : undefined} value={form.description} onChange={event => setField('description', event.target.value)} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="product-category">{t('mp.prod.category')}</Label>
            <Select value={form.category || 'none'} onValueChange={value => setCategory(value === 'none' ? '' : value)}>
              <SelectTrigger id="product-category" className="min-h-11"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">{t('common.none')}</SelectItem>{PRODUCT_CATEGORIES.map(category => <SelectItem key={category} value={category}>{t(`mp.sui.category.${category}`, undefined, category)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {!livestock && textField('brand', 'mp.prod.brand')}
          {livestock ? <div className="space-y-1.5"><Label>{t('mp.prod.unit')}</Label><p className="rounded-md border p-2.5 text-sm">{t('mp.livestock.perHead')}</p></div> : textField('unit', 'mp.prod.unit')}
          {textField('unit_price', livestock ? 'mp.livestock.price' : 'mp.prod.price', true)}
          {livestock ? <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground sm:col-span-2">{t('mp.livestock.listingHint')}</p> : <>
            {textField('pack_size', 'mp.prod.packSize', true)}
            {textField('pack_size_unit', 'mp.prod.packSizeUnit')}
            {textField('unit_weight_kg', 'mp.sui.weight', true)}
            {textField('unit_volume_litres', 'mp.sui.volume', true)}
            <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground sm:col-span-2">{t('mp.sui.dimensionsRequired')}</p>
          </>}
          {textField('sku', 'mp.prod.sku')}
          {!product && textField('stock_on_hand', 'mp.prod.stock', true)}
          {textField('low_stock_threshold', 'mp.prod.lowStockThreshold', true)}
          {textField('min_order_qty', 'mp.prod.minOrderQty', true)}
          {textField('max_order_qty', 'mp.prod.maxOrderQty', true)}
        </div>
        <div className="space-y-2 rounded-2xl border border-border p-3">
          <Label htmlFor="product-image">{t('mp.prod.image')}</Label>
          {form.image_path && productImageUrl(form.image_path) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={productImageUrl(form.image_path)!} alt={form.name} className="h-20 w-20 rounded-xl object-cover" />
          )}
          <Input id="product-image" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading || saving || !online} className="min-h-11" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); }} />
          {uploading && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{t('mp.sui.uploading')}</p>}
          <p className="text-xs text-muted-foreground">{t('mp.prod.imageHint')}</p>
        </div>
        {(['is_published', 'is_active'] as const).map(key => <div key={key} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border p-3">
          <Label htmlFor={`product-${key}`}>{t(key === 'is_published' ? 'mp.prod.isPublished' : 'mp.prod.isActive')}</Label>
          <Switch id={`product-${key}`} checked={form[key]} onCheckedChange={value => setForm(previous => ({ ...previous, [key]: value }))} />
        </div>)}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button className="min-h-14 w-full rounded-full" disabled={!online || uploading || saving} onClick={() => void save()}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{t('mp.prod.save')}</Button>
      </SheetContent>
    </Sheet>
  );
}
