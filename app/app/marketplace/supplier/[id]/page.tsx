'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, Store, MapPin, Check, PackageOpen, Loader2, AlertTriangle,
  Star, CornerDownRight,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useBasket } from '@/lib/marketplace-basket';
import {
  browseProducts, formatMoney, formatQuantity, formatDate, orderBounds, productImageUrl,
  stockState, fetchPublicRatings, formatRating, starStates,
  type CatalogueProduct, type PublicRating,
} from '@/lib/marketplace';
import { ContactSupplierButton } from '@/components/marketplace/contact-supplier-button';
import { QuantityPicker } from '@/components/marketplace/quantity-picker';
import { cn } from '@/lib/utils';

/** Read-only star row, built from the shared starStates helper. */
function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('flex items-center gap-0.5', className)} aria-label={String(value)}>
      {starStates(value).map((state, i) => (
        <Star
          key={i}
          className={cn(
            'h-3.5 w-3.5',
            state === 'full' ? 'fill-warning text-warning' : 'text-muted-foreground/40'
          )}
        />
      ))}
    </span>
  );
}

type PublicSupplier = {
  id: string;
  trading_name: string | null;
  legal_name: string;
  supplier_type: string;
  county: string | null;
  town: string | null;
  status: string;
  is_approved: boolean;
};

export default function SupplierProfilePage() {
  const params = useParams<{ id: string }>();
  const supplierId = params?.id;
  const { t } = usePreferences();
  const { addItem, replaceBasket, basket } = useBasket();

  const [supplier, setSupplier] = useState<PublicSupplier | null>(null);
  const [products, setProducts] = useState<CatalogueProduct[]>([]);
  const [ratings, setRatings] = useState<PublicRating[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [conflict, setConflict] = useState<{ product: CatalogueProduct; quantity: number } | null>(null);

  const load = useCallback(async () => {
    if (!supplierId) return;
    setLoading(true);
    setFailed(false);
    try {
      const [{ data: sup, error: supErr }, rows, reviews] = await Promise.all([
        supabase.rpc('marketplace_public_supplier', { p_supplier_id: supplierId }),
        browseProducts({ supplierId, limit: 60 }),
        fetchPublicRatings(supplierId, 20),
      ]);
      if (supErr) throw supErr;
      const record = (sup as PublicSupplier[] | null)?.[0] ?? null;
      setSupplier(record);
      setProducts(rows);
      setRatings(reviews);
    } catch {
      setFailed(true);
      setSupplier(null);
      setProducts([]);
      setRatings([]);
    }
    setLoading(false);
  }, [supplierId]);

  useEffect(() => {
    load();
  }, [load]);

  const addToBasket = (p: CatalogueProduct, quantity: number) => {
    const line = {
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
    };
    if (addItem(line, quantity) === 'supplier-conflict') {
      setConflict({ product: p, quantity });
      return;
    }
    toast.success(t('mp.added'));
  };

  const displayName = supplier?.trading_name || supplier?.legal_name || '';

  // Use the DB aggregate (same source as the marketplace listing) for the headline number,
  // so the profile never disagrees with the listing page. The `ratings` array is still
  // used for the review list below — it is a capped slice, not the full set.
  const aggregate = products[0];
  const ratingAvg = aggregate?.supplier_rating_avg ?? null;
  const ratingCount = aggregate?.supplier_rating_count ?? 0;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link href="/app/marketplace">
        <Button variant="ghost" size="sm" className="-ml-2 gap-1.5">
          <ArrowLeft className="h-4 w-4" />
          {t('mp.backToMarketplace')}
        </Button>
      </Link>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : failed ? (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      ) : !supplier ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <Store className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">{t('mp.productNotFound')}</p>
            <p className="text-sm text-muted-foreground">{t('mp.productNotFoundHint')}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-start gap-4 p-5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-xl font-bold text-primary">
                {displayName?.[0]?.toUpperCase() ?? 'S'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-xl font-bold">{displayName}</h1>
                  {supplier.is_approved && (
                    <Badge variant="outline" className="gap-1 border-success/30 text-success">
                      <Check className="h-3 w-3" />
                      {t('mp.approvedSupplier')}
                    </Badge>
                  )}
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {[supplier.town, supplier.county].filter(Boolean).join(', ') || '—'}
                  </span>
                  <span>
                    {supplier.supplier_type === 'BUSINESS' ? t('mp.onb.business') : t('mp.onb.individual')}
                  </span>
                </p>
                <div className="mt-2 flex items-center gap-2">
                  {ratingAvg != null && ratingCount > 0 ? (
                    <>
                      <Stars value={ratingAvg} />
                      <span className="text-sm font-semibold tabular-nums">
                        {formatRating(ratingAvg, ratingCount)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {ratingCount === 1
                          ? t('mp.review.countOne', { count: ratingCount })
                          : t('mp.review.countMany', { count: ratingCount })}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t('mp.notRated')}</span>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <h2 className="font-display text-lg font-semibold">{t('mp.supplierCatalogue')}</h2>

          {products.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
                <PackageOpen className="h-9 w-9 text-muted-foreground" />
                <p className="font-medium">{t('mp.noProducts')}</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((p) => {
                const image = productImageUrl(p.image_path);
                const state = stockState(p);
                const price = Number(p.effective_price);
                const discounted = price < Number(p.unit_price);
                const bounds = orderBounds(p);
                const inBasket = basket?.lines.find((l) => l.productId === p.id)?.quantity ?? 0;
                return (
                  <Card key={p.id} className="group overflow-hidden transition-shadow hover:shadow-md">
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
                    </div>
                    <CardContent className="space-y-2.5 p-4">
                      <div>
                        <p className="truncate text-sm font-semibold">{p.name}</p>
                        {p.brand && <p className="truncate text-xs text-muted-foreground">{p.brand}</p>}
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
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5',
                            state === 'out' && 'border-destructive/20 bg-destructive/5 text-destructive',
                            state === 'low' && 'border-warning/20 bg-warning/5 text-warning',
                            state === 'ok' && 'border-success/20 bg-success/5 text-success'
                          )}
                        >
                          {state === 'out' ? t('mp.outOfStock') : state === 'low' ? t('mp.lowStock') : t('mp.inStock')}
                        </span>
                        {p.pack_size != null && (
                          <span className="text-muted-foreground">
                            {formatQuantity(p.pack_size)} {p.pack_size_unit ?? ''}
                          </span>
                        )}
                      </div>
                      <QuantityPicker
                        min={bounds.min}
                        max={bounds.max}
                        step={bounds.step}
                        unit={p.unit}
                        unitPrice={price}
                        currency={p.currency}
                        inBasket={inBasket}
                        disabled={state === 'out'}
                        onConfirm={(qty) => addToBasket(p, qty)}
                      />
                      <ContactSupplierButton productId={p.id} productName={p.name}/>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          <h2 className="font-display text-lg font-semibold">{t('mp.review.reviewsTitle')}</h2>

          {ratings.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
                <Star className="h-9 w-9 text-muted-foreground" />
                <p className="font-medium">{t('mp.review.none')}</p>
                <p className="max-w-md text-sm text-muted-foreground">{t('mp.review.noneHint')}</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {ratings.map((r) => (
                <Card key={r.id}>
                  <CardContent className="space-y-2.5 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Stars value={r.rating} />
                      {r.title && <p className="text-sm font-semibold">{r.title}</p>}
                      <Badge variant="outline" className="gap-1 border-success/30 text-xs text-success">
                        <Check className="h-3 w-3" />
                        {t('mp.review.verified')}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {r.reviewer_label} · {formatDate(r.created_at)}
                    </p>
                    {r.comment && <p className="text-sm text-muted-foreground">{r.comment}</p>}
                    {r.delivery_rating != null && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-muted-foreground">
                          {t('mp.review.deliveryAverage')}
                        </span>
                        <Stars value={r.delivery_rating} />
                      </div>
                    )}
                    {r.supplier_reply && (
                      <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2">
                        <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
                          <CornerDownRight className="h-3 w-3" />
                          {t('mp.review.supplierReply')}
                        </p>
                        <p className="mt-1 text-sm">{r.supplier_reply}</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <p className="pb-2 text-center text-xs text-muted-foreground">
            {t('mp.supplierSince', { date: formatDate(products[0]?.supplier_since ?? null) })}
          </p>
        </>
      )}

      {conflict && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setConflict(null)} />
          <Card className="relative w-full max-w-md">
            <CardContent className="space-y-4 p-5">
              <div>
                <p className="font-semibold">{t('mp.basket.singleSupplier')}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('mp.basket.replacePrompt', { supplier: conflict.product.supplier_name ?? '' })}
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setConflict(null)}>{t('common.cancel')}</Button>
                <Button
                  onClick={() => {
                    const p = conflict.product;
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
                      conflict.quantity
                    );
                    setConflict(null);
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
    </div>
  );
}
