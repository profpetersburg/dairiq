'use client';

import { useRef, useState } from 'react';
import { PackageOpen, Plus, Search, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { useOrderData, useSection } from '@/components/supplier/use-supplier-data';
import { PortalError, PortalLoading } from '@/components/supplier/portal-state';
import { ProductEditor } from '@/components/supplier/product-editor';
import { StockAdjustment } from '@/components/supplier/stock-adjustment';
import { fetchSupplierCatalogue, stockState, formatMoney, formatQuantity, productImageUrl, type SupplierProduct } from '@/lib/marketplace';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

type Filter = 'all' | 'low' | 'out' | 'hidden';

export default function SupplierProductsPage() {
  const { t } = usePreferences();
  const { supplier, reportError } = useSupplier();
  const { online } = useOrderData();
  const catalogue = useSection(fetchSupplierCatalogue, reportError);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [editor, setEditor] = useState<{ product: SupplierProduct | null } | null>(null);
  const [stock, setStock] = useState<SupplierProduct | null>(null);
  const [removing, setRemoving] = useState<SupplierProduct | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const lock = useRef(false);
  const products = catalogue.data ?? [];
  const counts = {
    all: products.length,
    low: products.filter(product => stockState(product) === 'low').length,
    out: products.filter(product => stockState(product) === 'out').length,
    hidden: products.filter(product => !product.is_published || !product.is_active).length,
  };
  const blocked = !online || catalogue.failed;
  const visible = products.filter(product => {
    if (filter === 'hidden' && product.is_published && product.is_active) return false;
    if (filter !== 'all' && filter !== 'hidden' && stockState(product) !== filter) return false;
    const term = query.trim().toLowerCase();
    return !term || [product.name, product.sku, product.category].some(value => value?.toLowerCase().includes(term));
  });

  const remove = async () => {
    if (!removing || blocked || lock.current) return;
    lock.current = true;
    setBusy(true);
    setDeleteError('');
    try {
      const { error } = await supabase.rpc('delete_supplier_product', { p_product_id: removing.id });
      if (error) throw error;
      toast.success(t('mp.prod.deleted'));
      setRemoving(null);
      await catalogue.reload();
    } catch (error) {
      reportError(error);
      setDeleteError(t((error as { code?: string }).code === 'P2003' ? 'mp.prod.deleteBlockedActiveOrders' : 'mp.saveFailed'));
    } finally { setBusy(false); lock.current = false; }
  };

  if (!supplier) return null;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="font-display text-2xl font-bold">{t('mp.prod.title')}</h1><p className="mt-1 text-sm text-muted-foreground">{t('mp.prod.subtitle')}</p></div>
        <Button className="min-h-11 rounded-full" disabled={blocked} onClick={() => setEditor({ product: null })}><Plus className="mr-1 h-5 w-5" aria-hidden />{t('mp.prod.addProduct')}</Button>
      </header>
      {supplier.status !== 'APPROVED' && <p role="status" className="flex gap-2 rounded-xl border border-warning/30 p-3 text-sm"><AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />{t('mp.prod.publishedHint')}</p>}
      {catalogue.failed && <PortalError retry={catalogue.reload} stale={catalogue.data !== undefined} />}
      {catalogue.data === undefined && !catalogue.failed && <PortalLoading />}
      {catalogue.data !== undefined && <>
        {counts.low + counts.out > 0 && <div role="status" className="flex items-center justify-between gap-3 rounded-[20px] border border-warning/30 bg-card p-4"><div><p className="font-semibold">{t('mp.prod.lowStockSummary', { count: counts.low + counts.out })}</p><p className="text-sm text-muted-foreground">{t('mp.prod.lowStockSummaryHint')}</p></div><AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden /></div>}
        <div className="relative"><Search className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden /><Input className="min-h-11 rounded-full pl-10" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('mp.sui.searchProducts')} aria-label={t('mp.sui.searchProducts')} /></div>
        <div className="flex gap-2 overflow-x-auto pb-2" role="group" aria-label={t('mp.prod.title')}>
          {(['all', 'low', 'out', 'hidden'] as const).map(value => <Button key={value} className="min-h-11 shrink-0 rounded-full" variant={value === filter ? 'default' : 'outline'} aria-pressed={value === filter} onClick={() => setFilter(value)}>{t(`mp.sui.productFilter.${value}`)} <span className="ml-1 tabular-nums">{counts[value]}</span></Button>)}
        </div>
        {visible.length === 0 && !catalogue.failed && <div className="space-y-3 rounded-[20px] border border-border bg-card p-8 text-center"><PackageOpen className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden /><p className="font-semibold">{t(products.length ? 'mp.sui.noMatchingProducts' : 'mp.prod.empty')}</p>{!products.length && <p className="text-sm text-muted-foreground">{t('mp.prod.emptyHint')}</p>}</div>}
        <div className="grid gap-4 lg:grid-cols-2">
          {visible.map(product => {
            const image = productImageUrl(product.image_path);
            const state = stockState(product);
            return <article key={product.id} className="space-y-3 rounded-[20px] border border-border bg-card p-4 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted">
                  {image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={image} alt={product.name} loading="lazy" className="h-full w-full object-cover" />
                  ) : <PackageOpen className="h-7 w-7 text-muted-foreground" aria-hidden />}
                </div>
                <div className="min-w-0 flex-1"><h2 className="font-display text-base font-bold">{product.name}</h2><p className="text-sm font-semibold tabular-nums">{formatMoney(product.unit_price, product.currency)} {t('mp.perUnit', { unit: product.unit })}</p>{product.category && <p className="text-xs text-muted-foreground">{t(`mp.sui.category.${product.category}`, undefined, product.category)}</p>}</div>
                <div className="flex flex-col items-end gap-1">
                  {(!product.is_published || !product.is_active) && <Badge variant="secondary">{t('mp.prod.draftBadge')}</Badge>}
                  <Badge variant="outline" className={state === 'out' ? 'text-destructive' : state === 'low' ? 'text-warning' : 'text-primary'}>{t(state === 'out' ? 'mp.outOfStock' : state === 'low' ? 'mp.prod.lowStockBadge' : 'mp.sui.inStock')}</Badge>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-2 rounded-2xl bg-muted/50 p-3">
                <div><dt className="text-xs text-muted-foreground">{t('mp.prod.stock')}</dt><dd className="font-semibold tabular-nums">{formatQuantity(product.stock_on_hand)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('mp.prod.available')}</dt><dd className="font-semibold tabular-nums">{formatQuantity(product.stock_available)}</dd></div>
                {Number(product.stock_reserved) > 0 && <dd className="col-span-2 text-xs text-muted-foreground">{t('mp.prod.reservedNote', { count: formatQuantity(product.stock_reserved) })}</dd>}
                {product.low_stock_threshold != null && <dd className="col-span-2 text-xs text-muted-foreground">{t('mp.prod.lowStockThreshold')}: {formatQuantity(product.low_stock_threshold)}</dd>}
              </dl>
              <div className="grid grid-cols-2 gap-2">
                <Button className="min-h-11 rounded-full" disabled={blocked} onClick={() => setStock(product)}>{t('mp.prod.adjustStock')}</Button>
                <Button variant="outline" className="min-h-11 rounded-full" disabled={blocked} onClick={() => setEditor({ product })}>{t('common.edit')}</Button>
                <Button variant="ghost" className="col-span-2 min-h-11 rounded-full text-destructive" disabled={blocked} onClick={() => { setRemoving(product); setDeleteError(''); }}>{t('mp.prod.delete')}</Button>
              </div>
            </article>;
          })}
        </div>
      </>}
      {editor && <ProductEditor key={editor.product?.id ?? 'new'} product={editor.product} online={!blocked} onClose={() => setEditor(null)} onSaved={catalogue.reload} />}
      {stock && <StockAdjustment key={stock.id} product={stock} online={!blocked} onClose={() => setStock(null)} onSaved={catalogue.reload} />}
      <Dialog open={Boolean(removing)} onOpenChange={value => { if (!value && !busy) setRemoving(null); }}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-[20px] sm:max-w-md">
          <DialogHeader><DialogTitle>{t('mp.prod.delete')} {removing?.name}</DialogTitle><DialogDescription>{t('mp.prod.deletePrompt')}</DialogDescription></DialogHeader>
          {deleteError && <p role="alert" className="text-sm text-destructive">{deleteError}</p>}
          <Button variant="destructive" className="h-14 rounded-full" disabled={blocked || busy} onClick={() => void remove()}>{t('mp.prod.delete')}</Button>
          <Button variant="outline" className="min-h-11 rounded-full" disabled={busy} onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
