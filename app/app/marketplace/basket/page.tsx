'use client';

import Link from 'next/link';
import { Trash2, Minus, Plus, ArrowRight, PackageOpen } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { usePreferences } from '@/lib/preferences-context';
import { useBasket } from '@/lib/marketplace-basket';
import { isLivestockUnit } from '@/lib/marketplace-livestock';
import { formatMoney, formatQuantity, productImageUrl } from '@/lib/marketplace';

export default function BasketPage() {
  const { t } = usePreferences();
  const { basket, subtotal, setQuantity, removeItem, clearBasket } = useBasket();

  if (!basket || basket.lines.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <PageHeader title={t('mp.basket.title')} />
        <EmptyState
          icon={PackageOpen}
          title={t('mp.basket.empty')}
          description={t('mp.basket.emptyHint')}
          action={
            <Link href="/app/marketplace">
              <Button>{t('mp.basket.continueShopping')}</Button>
            </Link>
          }
          bordered={false}
          className="py-14"
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title={t('mp.basket.title')}
        description={t('mp.basket.subtitle')}
        actions={
          <Button variant="ghost" size="sm" onClick={clearBasket}>
            <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
            {t('mp.basket.clear')}
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-tile border border-brand-200 bg-brand-50 px-3 py-2 text-sm">
            <span className="font-medium text-brand-700">{basket.supplierName}</span>
            <span className="text-xs text-muted-foreground">— {t('mp.basket.singleSupplier')}</span>
          </div>

          {basket.lines.some(line => isLivestockUnit(line.unit)) && <p className="rounded-tile border bg-muted p-3 text-sm">{t('mp.livestock.collectionOnly')}</p>}
          {basket.lines.map((line) => {
            const image = productImageUrl(line.imagePath);
            const min = line.minOrderQty && line.minOrderQty > 0 ? line.minOrderQty : 1;
            const max = Math.min(
              line.maxOrderQty && line.maxOrderQty > 0 ? line.maxOrderQty : Infinity,
              line.stockAvailable > 0 ? line.stockAvailable : Infinity
            );
            return (
              <Card key={line.productId}>
                <CardContent className="flex min-w-0 gap-3 p-3">
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-tile bg-muted">
                    {image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={image} alt={line.name} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <PackageOpen className="h-7 w-7 text-muted-foreground/60" />
                      </div>
                    )}
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{line.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatMoney(line.unitPrice, line.currency)} {t('mp.perUnit', { unit: line.unit })}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-9 w-9 shrink-0 p-0 text-muted-foreground hover:bg-danger-50 hover:text-danger-700"
                        aria-label={t('mp.basket.remove')}
                        onClick={() => removeItem(line.productId)}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 w-9 p-0"
                          aria-label={t('mp.basket.remove')}
                          disabled={line.quantity <= min}
                          onClick={() => setQuantity(line.productId, line.quantity - 1)}
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                        <span className="min-w-10 text-center text-sm font-medium tabular-nums">
                          {formatQuantity(line.quantity)}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 w-9 p-0"
                          aria-label={t('mp.addToBasket')}
                          disabled={line.quantity >= max}
                          onClick={() => setQuantity(line.productId, line.quantity + 1)}
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      </div>
                      <span className="font-display text-sm font-bold" data-numeric>
                        {formatMoney(line.unitPrice * line.quantity, line.currency)}
                      </span>
                    </div>

                    {line.stockAvailable > 0 && line.quantity >= line.stockAvailable && (
                      <p className="text-xs text-gold-700">
                        {t('mp.checkout.stockShort', { count: formatQuantity(line.stockAvailable) })}
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <div>
          <Card className="lg:sticky lg:top-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.checkout.summaryTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.basket.subtotal')}</span>
                  <span className="font-medium tabular-nums">{formatMoney(subtotal, basket.currency)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.basket.delivery')}</span>
                  <span className="text-xs text-muted-foreground">{t('mp.checkout.feePending')}</span>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="font-semibold">{t('mp.basket.total')}</span>
                  <span className="font-display text-lg font-bold tabular-nums" data-numeric>{formatMoney(subtotal, basket.currency)}</span>
                </div>
              </div>

              <Badge variant="secondary" className="w-full justify-center py-1.5 text-xs font-normal">
                {t('mp.checkout.feePending')}
              </Badge>

              <Link href="/app/marketplace/checkout" className="block">
                <Button className="w-full">
                  {t('mp.basket.checkout')}
                  <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden />
                </Button>
              </Link>

              <Link href="/app/marketplace" className="block">
                <Button variant="ghost" className="w-full">{t('mp.basket.continueShopping')}</Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
