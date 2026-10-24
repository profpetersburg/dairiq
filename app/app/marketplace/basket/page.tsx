'use client';

import Link from 'next/link';
import { ShoppingBasket, Trash2, Minus, Plus, ArrowRight, PackageOpen } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { usePreferences } from '@/lib/preferences-context';
import { useBasket } from '@/lib/marketplace-basket';
import { formatMoney, formatQuantity, productImageUrl } from '@/lib/marketplace';

export default function BasketPage() {
  const { t } = usePreferences();
  const { basket, subtotal, setQuantity, removeItem, clearBasket } = useBasket();

  if (!basket || basket.lines.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <ShoppingBasket className="h-6 w-6 text-primary" />
          {t('mp.basket.title')}
        </h1>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <PackageOpen className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">{t('mp.basket.empty')}</p>
            <p className="text-sm text-muted-foreground">{t('mp.basket.emptyHint')}</p>
            <Link href="/app/marketplace">
              <Button className="mt-1">{t('mp.basket.continueShopping')}</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <ShoppingBasket className="h-6 w-6 text-primary" />
            {t('mp.basket.title')}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.basket.subtitle')}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={clearBasket}>
          <Trash2 className="mr-1.5 h-4 w-4" />
          {t('mp.basket.clear')}
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
            <span className="font-medium text-primary">{basket.supplierName}</span>
            <span className="text-xs text-muted-foreground">— {t('mp.basket.singleSupplier')}</span>
          </div>

          {basket.lines.map((line) => {
            const image = productImageUrl(line.imagePath);
            const min = line.minOrderQty && line.minOrderQty > 0 ? line.minOrderQty : 1;
            const max = Math.min(
              line.maxOrderQty && line.maxOrderQty > 0 ? line.maxOrderQty : Infinity,
              line.stockAvailable > 0 ? line.stockAvailable : Infinity
            );
            return (
              <Card key={line.productId}>
                <CardContent className="flex gap-3 p-3">
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-muted">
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
                          {formatMoney(line.unitPrice)} {t('mp.perUnit', { unit: line.unit })}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 shrink-0 p-0 text-muted-foreground hover:text-destructive"
                        aria-label={t('mp.basket.remove')}
                        onClick={() => removeItem(line.productId)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 w-8 p-0"
                          aria-label={t('mp.basket.remove')}
                          disabled={line.quantity <= min}
                          onClick={() => setQuantity(line.productId, line.quantity - 1)}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <span className="min-w-10 text-center text-sm font-medium tabular-nums">
                          {formatQuantity(line.quantity)}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 w-8 p-0"
                          aria-label={t('mp.addToBasket')}
                          disabled={line.quantity >= max}
                          onClick={() => setQuantity(line.productId, line.quantity + 1)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <span className="font-display text-sm font-bold">
                        {formatMoney(line.unitPrice * line.quantity)}
                      </span>
                    </div>

                    {line.stockAvailable > 0 && line.quantity >= line.stockAvailable && (
                      <p className="text-xs text-warning">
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
                  <span className="font-medium tabular-nums">{formatMoney(subtotal)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.basket.delivery')}</span>
                  <span className="text-xs text-muted-foreground">{t('mp.checkout.feePending')}</span>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="font-semibold">{t('mp.basket.total')}</span>
                  <span className="font-display text-lg font-bold tabular-nums">{formatMoney(subtotal)}</span>
                </div>
              </div>

              <Badge variant="secondary" className="w-full justify-center py-1.5 text-xs font-normal">
                {t('mp.checkout.feePending')}
              </Badge>

              <Link href="/app/marketplace/checkout" className="block">
                <Button className="w-full">
                  {t('mp.basket.checkout')}
                  <ArrowRight className="ml-1.5 h-4 w-4" />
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
