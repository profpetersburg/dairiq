'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Store, Loader2, AlertTriangle, ArrowRight, Package, ShoppingCart,
  TrendingUp, Wallet, BadgeCheck, Clock, Ban, CalendarX, Plus, Truck, Tag, Star,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierOrders, fetchSupplierSettlements, fetchSupplierCatalogue,
  formatMoney, formatDate, orderStatusTone, supplierStatusTone,
  type MarketplaceOrder, type Settlement, type SupplierProduct, type CommissionConfig,
  effectiveCommissionPct,
} from '@/lib/marketplace';

export default function SupplierPortalPage() {
  const { t } = usePreferences();
  const { supplier, loading, failed } = useSupplier();

  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [products, setProducts] = useState<SupplierProduct[]>([]);
  const [configs, setConfigs] = useState<CommissionConfig[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  useEffect(() => {
    if (!supplier) return;
    let cancelled = false;
    (async () => {
      setDataLoading(true);
      try {
        const [o, s, p, c] = await Promise.all([
          fetchSupplierOrders(supplier.id),
          fetchSupplierSettlements(supplier.id),
          fetchSupplierCatalogue(),
          supabase.from('marketplace_commission_configs').select('*').is('supplier_id', null),
        ]);
        if (cancelled) return;
        setOrders(o);
        setSettlements(s);
        setProducts(p);
        setConfigs((c.data ?? []) as CommissionConfig[]);
      } catch {
        if (!cancelled) {
          setOrders([]);
          setSettlements([]);
          setProducts([]);
        }
      }
      if (!cancelled) setDataLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [supplier]);

  const stats = useMemo(() => {
    const paid = orders.filter((o) => o.status !== 'PENDING_PAYMENT' && o.status !== 'CANCELLED');
    return {
      grossSales: paid.reduce((sum, o) => sum + Number(o.total_amount), 0),
      commission: paid.reduce((sum, o) => sum + Number(o.commission_amount), 0),
      payable: paid.reduce((sum, o) => sum + Number(o.supplier_payable), 0),
      orderCount: orders.length,
      awaitingAction: orders.filter((o) =>
        ['PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY'].includes(o.status)
      ).length,
      lowStock: products.filter(
        (p) =>
          p.stock_available <= 0 ||
          (p.low_stock_threshold != null && p.stock_available <= p.low_stock_threshold)
      ).length,
    };
  }, [orders, products]);

  const commissionPct = effectiveCommissionPct(supplier, configs);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed) {
    return (
      <Card className="mx-auto max-w-2xl border-destructive/30 bg-destructive/5">
        <CardContent className="flex items-center gap-3 p-4">
          <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
          <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
        </CardContent>
      </Card>
    );
  }

  if (!supplier) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Store className="h-6 w-6 text-primary" />
          {t('mp.sup.title')}
        </h1>
        <Card>
          <CardContent className="space-y-4 py-10 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
              <Store className="h-7 w-7 text-primary" />
            </div>
            <div>
              <p className="font-display text-lg font-semibold">{t('mp.sup.getStartedTitle')}</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                {t('mp.sup.getStartedBody')}
              </p>
            </div>
            <Link href="/app/supplier/onboarding">
              <Button className="mt-1">
                {t('mp.sup.startApplication')}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const statusBanner = () => {
    if (supplier.status === 'DRAFT') {
      return {
        icon: Clock,
        tone: 'border-warning/30 bg-warning/5',
        iconTone: 'text-warning',
        title: t('mp.sup.getStartedTitle'),
        body: t('mp.sup.getStartedBody'),
        action: { href: '/app/supplier/onboarding', label: t('mp.sup.resumeApplication') },
      };
    }
    if (supplier.status === 'PENDING_VERIFICATION') {
      return {
        icon: Clock,
        tone: 'border-warning/30 bg-warning/5',
        iconTone: 'text-warning',
        title: t('mp.sup.pendingTitle'),
        body: t('mp.sup.pendingBody'),
        action: null,
      };
    }
    if (supplier.status === 'REJECTED') {
      return {
        icon: Ban,
        tone: 'border-destructive/30 bg-destructive/5',
        iconTone: 'text-destructive',
        title: t('mp.sup.rejectedTitle'),
        body: t('mp.sup.rejectedBody'),
        action: { href: '/app/supplier/onboarding', label: t('mp.sup.resumeApplication') },
      };
    }
    if (supplier.status === 'SUSPENDED') {
      return {
        icon: Ban,
        tone: 'border-destructive/30 bg-destructive/5',
        iconTone: 'text-destructive',
        title: t('mp.sup.suspendedTitle'),
        body: t('mp.sup.suspendedBody'),
        action: null,
      };
    }
    if (supplier.status === 'EXPIRED') {
      return {
        icon: CalendarX,
        tone: 'border-warning/30 bg-warning/5',
        iconTone: 'text-warning',
        title: t('mp.sup.expiredTitle'),
        body: t('mp.sup.expiredBody'),
        action: { href: '/app/supplier/onboarding', label: t('mp.sup.resumeApplication') },
      };
    }
    return null;
  };

  const banner = statusBanner();
  const BannerIcon = banner?.icon;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Store className="h-6 w-6 text-primary" />
            {t('mp.sup.title')}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {supplier.trading_name || supplier.legal_name}
          </p>
        </div>
        <Badge variant="outline" className={supplierStatusTone(supplier.status)}>
          {t(`mp.supStatus.${supplier.status}`)}
        </Badge>
      </div>

      {banner && BannerIcon && (
        <Card className={banner.tone}>
          <CardContent className="flex flex-wrap items-start gap-3 p-4">
            <BannerIcon className={`mt-0.5 h-5 w-5 shrink-0 ${banner.iconTone}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{banner.title}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">{banner.body}</p>
              {supplier.status === 'REJECTED' && supplier.status_reason && (
                <p className="mt-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs">
                  {t('mp.sup.reason')}: {supplier.status_reason}
                </p>
              )}
            </div>
            {banner.action && (
              <Link href={banner.action.href}>
                <Button size="sm" variant="outline">
                  {banner.action.label}
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </Link>
            )}
          </CardContent>
        </Card>
      )}

      {supplier.status === 'APPROVED' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: t('mp.sup.grossSales'), value: formatMoney(stats.grossSales), icon: TrendingUp },
              { label: t('mp.sup.commissionPaid'), value: formatMoney(stats.commission), icon: Wallet },
              { label: t('mp.sup.netPayable'), value: formatMoney(stats.payable), icon: Wallet },
              { label: t('mp.sup.ordersCount'), value: String(stats.orderCount), icon: ShoppingCart },
            ].map((stat) => (
              <Card key={stat.label}>
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <stat.icon className="h-3.5 w-3.5" />
                    {stat.label}
                  </div>
                  <p className="mt-1.5 font-display text-xl font-bold tabular-nums">
                    {dataLoading ? '—' : stat.value}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          {(stats.awaitingAction > 0 || stats.lowStock > 0) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {stats.awaitingAction > 0 && (
                <Card className="border-primary/20 bg-primary/5">
                  <CardContent className="flex items-center gap-3 p-4">
                    <ShoppingCart className="h-5 w-5 shrink-0 text-primary" />
                    <p className="flex-1 text-sm">
                      <span className="font-semibold">{stats.awaitingAction}</span>{' '}
                      {t('mp.sup.pendingOrders')}
                    </p>
                    <Link href="/app/supplier/orders">
                      <Button size="sm" variant="outline">{t('common.edit')}</Button>
                    </Link>
                  </CardContent>
                </Card>
              )}
              {stats.lowStock > 0 && (
                <Card className="border-warning/20 bg-warning/5">
                  <CardContent className="flex items-center gap-3 p-4">
                    <Package className="h-5 w-5 shrink-0 text-warning" />
                    <p className="flex-1 text-sm">
                      <span className="font-semibold">{stats.lowStock}</span>{' '}
                      {t('mp.sup.lowStockItems')}
                    </p>
                    <Link href="/app/supplier/products">
                      <Button size="sm" variant="outline">{t('common.edit')}</Button>
                    </Link>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base">{t('mp.sup.recentOrders')}</CardTitle>
              <Link href="/app/supplier/orders">
                <Button variant="ghost" size="sm">{t('common.all')}</Button>
              </Link>
            </CardHeader>
            <CardContent className="space-y-2">
              {orders.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {t('mp.sup.noOrders')}
                </p>
              ) : (
                orders.slice(0, 5).map((order) => (
                  <Link
                    key={order.id}
                    href={`/app/supplier/orders/${order.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-muted/50"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium">{order.order_number}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(order.created_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium tabular-nums">
                        {formatMoney(order.supplier_payable, order.currency)}
                      </span>
                      <Badge variant="outline" className={`text-xs ${orderStatusTone(order.status)}`}>
                        {t(`mp.status.${order.status}`)}
                      </Badge>
                    </div>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <BadgeCheck className="h-4 w-4 text-primary" />
                {t('mp.sup.commercialTerms')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">{t('mp.sup.commissionRate')}</p>
                <p className="font-display text-2xl font-bold">
                  {commissionPct == null ? '—' : `${commissionPct.toFixed(2)}%`}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{t('mp.sup.commissionRateHint')}</p>
              </div>
              {supplier.terms_accepted_at && (
                <p className="border-t border-border pt-3 text-xs text-muted-foreground">
                  {t('mp.sup.termsAccepted', { date: formatDate(supplier.terms_accepted_at) })}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.sup.quickLinks')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              {[
                { href: '/app/supplier/products', label: t('nav.supplierProducts'), icon: Package },
                { href: '/app/supplier/orders', label: t('nav.supplierOrders'), icon: ShoppingCart },
                { href: '/app/supplier/promotions', label: t('nav.supplierPromotions'), icon: Tag },
                { href: '/app/supplier/reviews', label: t('nav.supplierReviews'), icon: Star },
                { href: '/app/supplier/payouts', label: t('nav.supplierPayouts'), icon: Wallet },
                { href: '/app/supplier/delivery', label: t('nav.supplierDelivery'), icon: Truck },
                { href: '/app/supplier/onboarding', label: t('nav.supplierKyc'), icon: BadgeCheck },
              ].map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <link.icon className="h-4 w-4" />
                  {link.label}
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
