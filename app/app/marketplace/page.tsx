'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Search, SlidersHorizontal, Loader2, PackageOpen, ShoppingBasket, Wallet,
  MapPin, Check, AlertTriangle, Scale, X, Star, Store, MessageCircle,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import { useAuth } from '@/lib/auth-context';
import { useEnquiryUnread } from '@/lib/use-enquiry-unread';
import { ContactSupplierButton } from '@/components/marketplace/contact-supplier-button';
import { useFarm } from '@/lib/farm-context';
import { useBasket } from '@/lib/marketplace-basket';
import {
  browseProducts, formatMoney, formatQuantity, orderBounds, productImageUrl, stockState,
  formatRating, PRODUCT_CATEGORIES, type CatalogueProduct,
} from '@/lib/marketplace';
import { isLivestockCategory } from '@/lib/marketplace-livestock';
import { QuantityPicker } from '@/components/marketplace/quantity-picker';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 24;
const COMPARE_LIMIT = 4;

export default function MarketplacePage() {
  const { t } = usePreferences();
  const { isSupplier } = useFarm();
  const { user } = useAuth();
  const unreadEnquiries = useEnquiryUnread('BUYER',user?.id);
  const { addItem, basket, replaceBasket } = useBasket();

  const [products, setProducts] = useState<CatalogueProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState<'relevance' | 'price_asc' | 'price_desc' | 'newest'>('relevance');
  const [page, setPage] = useState(0);
  const [exhausted, setExhausted] = useState(false);
  const [compare, setCompare] = useState<CatalogueProduct[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [pendingConflict, setPendingConflict] = useState<{
    product: CatalogueProduct;
    quantity: number;
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      setFailed(false);
      try {
        const rows = await browseProducts({
          search: debouncedSearch,
          category: category === 'all' ? undefined : category,
          sort,
          limit: PAGE_SIZE,
          offset,
        });
        setProducts((prev) => (offset === 0 ? rows : [...prev, ...rows]));
        setExhausted(rows.length < PAGE_SIZE);
      } catch {
        setFailed(true);
        if (offset === 0) setProducts([]);
      }
      setLoading(false);
    },
    [debouncedSearch, category, sort]
  );

  useEffect(() => {
    load(0);
  }, [load]);

  const handleAdd = (product: CatalogueProduct, quantity: number) => {
    const line = {
      productId: product.id,
      supplierId: product.supplier_id,
      supplierName: product.supplier_name ?? '',
      name: product.name,
      unit: product.unit,
      packSize: product.pack_size,
      unitPrice: Number(product.effective_price),
      imagePath: product.image_path,
      minOrderQty: product.min_order_qty,
      maxOrderQty: product.max_order_qty,
      stockAvailable: product.stock_available,
      currency: product.currency,
    };
    const result = addItem(line, quantity);
    if (result === 'supplier-conflict') {
      setPendingConflict({ product, quantity });
      return;
    }
    toast.success(t('mp.added'));
  };

  const toggleCompare = (product: CatalogueProduct) => {
    setCompare((prev) => {
      if (prev.some((p) => p.id === product.id)) return prev.filter((p) => p.id !== product.id);
      if (prev.length >= COMPARE_LIMIT) {
        toast.error(t('mp.compareFull'));
        return prev;
      }
      return [...prev, product];
    });
  };

  const activeFilters = (debouncedSearch ? 1 : 0) + (category !== 'all' ? 1 : 0);
  const compareIds = useMemo(() => new Set(compare.map((p) => p.id)), [compare]);

  return (
    <div className="mx-auto max-w-[90rem] space-y-6">
      <PageHeader
        title={t('mp.title')}
        description={t('mp.subtitle')}
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
          {!isSupplier && <Link href="/app/marketplace/wallet" className="flex-1 sm:flex-none"><Button variant="outline" className="min-h-touch w-full gap-2"><Wallet className="h-4 w-4" aria-hidden />Wallet</Button></Link>}
          <Button asChild variant="outline" className="min-h-touch flex-1 gap-2 sm:flex-none"><Link href="/app/marketplace/messages"><MessageCircle className="h-4 w-4" aria-hidden/>{t('mp.enquiry.inbox')}{unreadEnquiries>0&&<Badge variant="secondary">{unreadEnquiries>99?'99+':unreadEnquiries}</Badge>}</Link></Button>
          <Link href="/app/marketplace/basket" className="flex-1 sm:flex-none">
            <Button variant="outline" className="min-h-touch w-full gap-2">
              <ShoppingBasket className="h-4 w-4" aria-hidden />
              {t('nav.basket')}
              {basket && basket.lines.length > 0 && (
                <Badge variant="secondary" className="ml-0.5">
                  {basket.lines.length}
                </Badge>
              )}
            </Button>
          </Link>
          </div>
        }
      />

      {!isSupplier && (
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                <Store className="h-5 w-5 text-primary" aria-hidden />
              </div>
              <div>
                <p className="text-sm font-medium">{t('mp.becomeSupplierTitle')}</p>
                <p className="text-xs text-muted-foreground">{t('mp.becomeSupplierHint')}</p>
              </div>
            </div>
            <Button asChild size="sm">
              <Link href="/app/supplier/onboarding">{t('mp.becomeSupplierCta')}</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('mp.searchPlaceholder')}
                className="pl-9"
                aria-label={t('mp.searchPlaceholder')}
              />
            </div>
            <Select value={category} onValueChange={(v) => { setCategory(v); setPage(0); }}>
              <SelectTrigger className="sm:w-52" aria-label={t('mp.category')}>
                <SlidersHorizontal className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('mp.allCategories')}</SelectItem>
                {PRODUCT_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>{t(`mp.sui.category.${c}`, undefined, c)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={sort}
              onValueChange={(v) => { setSort(v as typeof sort); setPage(0); }}
            >
              <SelectTrigger className="sm:w-52" aria-label={t('mp.sort')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="relevance">{t('mp.sortRelevance')}</SelectItem>
                <SelectItem value="price_asc">{t('mp.sortPriceLow')}</SelectItem>
                <SelectItem value="price_desc">{t('mp.sortPriceHigh')}</SelectItem>
                <SelectItem value="newest">{t('mp.sortNewest')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {loading && products.length === 0
                ? t('mp.loadingProducts')
                : products.length === 1
                  ? t('mp.resultsCountOne', { count: products.length })
                  : t('mp.resultsCountMany', { count: products.length })}
            </p>
            {compare.length > 0 && (
              <Button size="sm" variant="secondary" className="gap-1.5" onClick={() => setCompareOpen(true)}>
                <Scale className="h-3.5 w-3.5" />
                {t('mp.compare')} ({compare.length})
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {failed && (
        <Card className="border-danger-500/25 bg-danger-50" role="alert">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-danger-600" aria-hidden />
            <p className="flex-1 text-sm text-danger-700">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={() => load(0)}>
              {t('mp.retry')}
            </Button>
          </CardContent>
        </Card>
      )}

      {!failed && !loading && products.length === 0 && (
        <EmptyState
          icon={PackageOpen}
          title={t('mp.noProducts')}
          description={t('mp.noProductsHint')}
          bordered={false}
          className="py-14"
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {products.map((p) => {
          const image = productImageUrl(p.image_path);
          const state = stockState(p);
          const selected = compareIds.has(p.id);
          const price = Number(p.effective_price);
          const discounted = price < Number(p.unit_price);
          const bounds = orderBounds(p);
          const inBasket = basket?.lines.find((l) => l.productId === p.id)?.quantity ?? 0;
          return (
            <Card key={p.id} className="group overflow-hidden rounded-2xl border-border/80 shadow-[0_1px_3px_rgba(15,61,46,0.035)] transition-[box-shadow,transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-elevate">
              <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image}
                    alt={p.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <PackageOpen className="h-9 w-9 text-muted-foreground/60" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => toggleCompare(p)}
                  aria-pressed={selected}
                  aria-label={t('mp.compare')}
                  className={cn(
                    'absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full border shadow-sm transition-colors',
                    selected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background/90 text-muted-foreground hover:text-foreground'
                  )}
                >
                  {selected ? <Check className="h-4 w-4" /> : <Scale className="h-4 w-4" />}
                </button>
                {discounted && (
                  <Badge className="absolute left-2 top-2 bg-gold-400 text-gold-900">
                    {t('mp.basket.discount')}
                  </Badge>
                )}
              </div>

              <CardContent className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{p.name}</p>
                    {p.brand && <p className="truncate text-xs text-muted-foreground">{p.brand}</p>}
                  </div>
                  <Badge variant="success" className="shrink-0 gap-1">
                    <Check className="h-3 w-3" aria-hidden />
                    {t('mp.verified')}
                  </Badge>
                </div>

                <div className="flex items-baseline gap-1.5">
                  <span className="font-display text-lg font-bold">{formatMoney(price, p.currency)}</span>
                  <span className="text-xs text-muted-foreground">
                    {t('mp.perUnit', { unit: p.unit })}
                  </span>
                  {discounted && (
                    <span className="text-xs text-muted-foreground line-through">
                      {formatMoney(Number(p.unit_price), p.currency)}
                    </span>
                  )}
                </div>

                {isLivestockCategory(p.category) && <Badge variant="outline">{t('mp.livestock.collectionOnly')}</Badge>}
                {p.pack_size != null && (
                  <p className="text-xs text-muted-foreground">
                    {t('mp.packSize')}: {formatQuantity(p.pack_size)} {p.pack_size_unit ?? ''}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium',
                      state === 'out' && 'border-danger-500/25 bg-danger-50 text-danger-700',
                      state === 'low' && 'border-gold-500/30 bg-gold-50 text-gold-700',
                      state === 'ok' && 'border-leaf-200 bg-leaf-50 text-leaf-700'
                    )}
                  >
                    {state === 'out'
                      ? t('mp.outOfStock')
                      : state === 'low'
                        ? t('mp.lowStock')
                        : t('mp.inStock')}
                  </span>
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <MapPin className="h-3 w-3" aria-hidden />
                    {p.supplier_county ?? p.supplier_town ?? '—'}
                  </span>
                </div>

                <p className="truncate text-xs text-muted-foreground">{p.supplier_name}</p>

                {p.supplier_rating_count > 0 && (
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Star className="h-3 w-3 fill-gold-400 text-gold-400" aria-hidden />
                    <span className="font-medium tabular-nums">
                      {formatRating(p.supplier_rating_avg, p.supplier_rating_count)}
                    </span>
                    <span>
                      {p.supplier_rating_count === 1
                        ? t('mp.review.countOne', { count: p.supplier_rating_count })
                        : t('mp.review.countMany', { count: p.supplier_rating_count })}
                    </span>
                  </p>
                )}

                <div className="space-y-2 pt-0.5">
                  <QuantityPicker
                    min={bounds.min}
                    max={bounds.max}
                    step={bounds.step}
                    unit={p.unit}
                    unitPrice={price}
                    currency={p.currency}
                    inBasket={inBasket}
                    disabled={state === 'out'}
                    onConfirm={(qty) => handleAdd(p, qty)}
                  />
                  <ContactSupplierButton productId={p.id} productName={p.name}/>
                  <Link href={`/app/marketplace/supplier/${p.supplier_id}`}>
                    <Button size="sm" variant="outline" className="w-full">{t('mp.viewSupplier')}</Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {products.length > 0 && !exhausted && (
        <div className="flex justify-center pb-2">
          <Button
            variant="outline"
            disabled={loading}
            onClick={() => {
              const next = page + 1;
              setPage(next);
              load(next * PAGE_SIZE);
            }}
          >
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {loading ? t('mp.loadingMore') : t('mp.loadMore')}
          </Button>
        </div>
      )}

      {pendingConflict && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setPendingConflict(null)}
          />
          <Card className="relative w-full max-w-md">
            <CardContent className="space-y-4 p-5">
              <div>
                <p className="font-semibold">{t('mp.basket.singleSupplier')}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('mp.basket.replacePrompt', {
                    supplier: pendingConflict.product.supplier_name ?? '',
                  })}
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setPendingConflict(null)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  onClick={() => {
                    const p = pendingConflict.product;
                    replaceBasket(
                      {
                        productId: p.id,
                        supplierId: p.supplier_id,
                        supplierName: p.supplier_name ?? '',
                        name: p.name,
                        unit: p.unit,
                        packSize: p.pack_size,
                        unitPrice: Number(p.effective_price),
                        imagePath: p.image_path,
                        minOrderQty: p.min_order_qty,
                        maxOrderQty: p.max_order_qty,
                        stockAvailable: p.stock_available,
                        currency: p.currency,
                      },
                      pendingConflict.quantity
                    );
                    setPendingConflict(null);
                    toast.success(t('mp.added'));
                  }}
                >
                  {t('mp.basket.replace')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {compareOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-2 sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setCompareOpen(false)} />
          <Card className="relative max-h-[calc(100dvh-1rem)] w-full max-w-3xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-border p-4">
              <div>
                <p className="font-semibold">{t('mp.compareTitle')}</p>
                <p className="text-xs text-muted-foreground">{t('mp.compareHint')}</p>
              </div>
              <button
                onClick={() => setCompareOpen(false)}
                aria-label={t('common.close')}
                className="flex h-9 w-9 items-center justify-center rounded-tile transition-colors hover:bg-muted"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="overflow-auto p-4">
              {compare.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{t('mp.compareEmpty')}</p>
              ) : (
                <table className="min-w-[34rem] w-full text-sm">
                  <thead>
                    <tr>
                      <th className="w-28 pb-2 text-left text-xs font-medium text-muted-foreground">
                        {t('mp.compareAttribute')}
                      </th>
                      {compare.map((p) => (
                        <th key={p.id} className="pb-2 text-left align-bottom">
                          <span className="block font-semibold">{p.name}</span>
                          <span className="block text-xs font-normal text-muted-foreground">
                            {p.supplier_name}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {[
                      { label: t('mp.price'), value: (p: CatalogueProduct) => formatMoney(Number(p.effective_price), p.currency) },
                      { label: t('mp.brand'), value: (p: CatalogueProduct) => p.brand || '—' },
                      { label: t('mp.packSize'), value: (p: CatalogueProduct) => p.pack_size != null ? `${formatQuantity(p.pack_size)} ${p.pack_size_unit ?? ''}` : '—' },
                      { label: t('mp.unit'), value: (p: CatalogueProduct) => p.unit },
                      { label: t('mp.availability'), value: (p: CatalogueProduct) => formatQuantity(p.stock_available) },
                      { label: t('mp.supplierLocation'), value: (p: CatalogueProduct) => p.supplier_county ?? p.supplier_town ?? '—' },
                      { label: t('mp.minOrder'), value: (p: CatalogueProduct) => (p.min_order_qty ? formatQuantity(p.min_order_qty) : '—') },
                      { label: t('mp.rating'), value: (p: CatalogueProduct) => p.supplier_rating_count > 0 ? `${formatRating(p.supplier_rating_avg, p.supplier_rating_count)} (${p.supplier_rating_count})` : t('mp.notRated') },
                    ].map((row) => (
                      <tr key={row.label}>
                        <td className="py-2 text-xs text-muted-foreground">{row.label}</td>
                        {compare.map((p) => (
                          <td key={p.id} className="py-2 pr-3">{row.value(p)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="flex flex-col gap-2 border-t border-border p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
              <Button variant="ghost" className="w-full sm:w-auto" onClick={() => setCompare([])}>{t('mp.clearCompare')}</Button>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {compare.length} {t('mp.of')} {COMPARE_LIMIT}
                </span>
                <Button variant="outline" className="w-full sm:w-auto" onClick={() => setCompareOpen(false)}>{t('common.close')}</Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
