'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Store, Loader2, AlertTriangle, ArrowRight, Package, ShoppingCart,
  TrendingUp, Wallet, BadgeCheck, Clock, Ban, CalendarX, Plus, Truck, Tag, Star, Users,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { StatTile } from '@/components/ui/stat-tile';
import { EmptyState } from '@/components/ui/empty-state';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierOrders, fetchSupplierSettlements, fetchSupplierCatalogue,
  fetchSupplierDashboardStats,
  formatMoney, formatDate, orderStatusTone, supplierStatusTone,
  type MarketplaceOrder, type Settlement, type SupplierProduct, type CommissionConfig,
  type SupplierDashboardStats,
  effectiveCommissionPct,
} from '@/lib/marketplace';

export default function SupplierPortalPage() {
  const { t } = usePreferences();
  const { supplier, loading, failed } = useSupplier();

  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [products, setProducts] = useState<SupplierProduct[]>([]);
  const [configs, setConfigs] = useState<CommissionConfig[]>([]);
  const [dashStats, setDashStats] = useState<SupplierDashboardStats | null>(null);
  const [dataLoading, setDataLoading] = useState(false);

  useEffect(() => {
    if (!supplier) return;
    let cancelled = false;
    (async () => {
      setDataLoading(true);
      try {
        const [o, s, p, c, ds] = await Promise.all([
          fetchSupplierOrders(supplier.id),
          fetchSupplierSettlements(supplier.id),
          fetchSupplierCatalogue(),
          supabase.from('marketplace_commission_configs').select('*').is('supplier_id', null),
          fetchSupplierDashboardStats(),
        ]);
        if (cancelled) return;
        setOrders(o);
        setSettlements(s);
        setProducts(p);
        setConfigs((c.data ?? []) as CommissionConfig[]);
        setDashStats(ds);
      } catch {
        if (!cancelled) {
          setOrders([]);
          setSettlements([]);
          setProducts([]);
          setDataLoading(false);
        }
      }
      if (!cancelled) setDataLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [supplier]);

  const stats = useMemo(() => {
    const lowStock = products.filter(
      (p) =>
        p.stock_available <= 0 ||
        (p.low_stock_threshold != null && p.stock_available <= p.low_stock_threshold)
    ).length;
    const awaitingAction = orders.filter((o) =>
      ['PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY'].includes(o.status)
    ).length;
    if (dashStats) {
      return {
        grossSales: dashStats.gross_sales,
        commission: dashStats.commission_paid,
        payable: dashStats.net_payable,
        orderCount: dashStats.total_orders,
        pendingOrders: dashStats.pending_orders,
        completedOrders: dashStats.completed_orders,
        awaitingAction,
        lowStock,
        currency: dashStats.currency,
      };
    }
    const paid = orders.filter((o) => o.status !== 'PENDING_PAYMENT' && o.status !== 'CANCELLED');
    return {
      grossSales: paid.reduce((sum, o) => sum + Number(o.total_amount), 0),
      commission: paid.reduce((sum, o) => sum + Number(o.commission_amount), 0),
      payable: paid.reduce((sum, o) => sum + Number(o.supplier_payable), 0),
      orderCount: orders.length,
      pendingOrders: orders.filter((o) => o.status === 'PENDING_PAYMENT').length,
      completedOrders: orders.filter((o) => o.status === 'DELIVERED').length,
      awaitingAction,
      lowStock,
      currency: orders[0]?.currency ?? 'KES',
    };
  }, [orders, products, dashStats]);

  const commissionPct = effectiveCommissionPct(supplier, configs);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  if (failed) {
    return (
      <Card className="mx-auto max-w-2xl border-danger-500/25 bg-danger-50" role="alert">
        <CardContent className="flex items-center gap-3 p-4">
          <AlertTriangle className="h-5 w-5 shrink-0 text-danger-600" aria-hidden />
          <p className="flex-1 text-sm text-danger-700">{t('mp.loadFailed')}</p>
        </CardContent>
      </Card>
    );
  }

  if (!supplier) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader title={t('mp.sup.title')} />
        <Card>
          <CardContent className="space-y-4 py-10 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50">
              <Store className="h-7 w-7 text-brand-700" aria-hidden />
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
                <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden />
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
        tone: 'border-gold-500/30 bg-gold-50',
        iconTone: 'text-gold-700',
        title: t('mp.sup.getStartedTitle'),
        body: t('mp.sup.getStartedBody'),
        action: { href: '/app/supplier/onboarding', label: t('mp.sup.resumeApplication') },
      };
    }
    if (supplier.status === 'PENDING_VERIFICATION') {
      return {
        icon: Clock,
        tone: 'border-gold-500/30 bg-gold-50',
        iconTone: 'text-gold-700',
        title: t('mp.sup.pendingTitle'),
        body: t('mp.sup.pendingBody'),
        action: null,
      };
    }
    if (supplier.status === 'REJECTED') {
      return {
        icon: Ban,
        tone: 'border-danger-500/25 bg-danger-50',
        iconTone: 'text-danger-600',
        title: t('mp.sup.rejectedTitle'),
        body: t('mp.sup.rejectedBody'),
        action: { href: '/app/supplier/onboarding', label: t('mp.sup.resumeApplication') },
      };
    }
    if (supplier.status === 'SUSPENDED') {
      return {
        icon: Ban,
        tone: 'border-danger-500/25 bg-danger-50',
        iconTone: 'text-danger-600',
        title: t('mp.sup.suspendedTitle'),
        body: t('mp.sup.suspendedBody'),
        action: null,
      };
    }
    if (supplier.status === 'EXPIRED') {
      return {
        icon: CalendarX,
        tone: 'border-gold-500/30 bg-gold-50',
        iconTone: 'text-gold-700',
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
    <div className="mx-auto max-w-[90rem] space-y-6">
      <PageHeader
        title={t('mp.sup.title')}
        description={supplier.trading_name || supplier.legal_name}
        actions={
          <Badge variant="outline" className={supplierStatusTone(supplier.status)}>
            {t(`mp.supStatus.${supplier.status}`)}
          </Badge>
        }
      />

      {banner && BannerIcon && (
        <Card className={banner.tone} role="status">
          <CardContent className="flex flex-wrap items-start gap-3 p-4">
            <BannerIcon className={`mt-0.5 h-5 w-5 shrink-0 ${banner.iconTone}`} aria-hidden />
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
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden />
                </Button>
              </Link>
            )}
          </CardContent>
        </Card>
      )}

      {supplier.status === 'APPROVED' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label={t('mp.sup.grossSales')} value={dataLoading ? '—' : formatMoney(stats.grossSales, stats.currency)} icon={TrendingUp} tone="primary" />
            <StatTile label={t('mp.sup.commissionPaid')} value={dataLoading ? '—' : formatMoney(stats.commission, stats.currency)} icon={Wallet} tone="accent" />
            <StatTile label={t('mp.sup.netPayable')} value={dataLoading ? '—' : formatMoney(stats.payable, stats.currency)} icon={Wallet} tone="success" />
            <StatTile label={t('mp.sup.ordersCount')} value={dataLoading ? '—' : stats.orderCount} icon={ShoppingCart} tone="info" />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatTile label={t('mp.sup.pendingOrdersCount')} value={dataLoading ? '—' : stats.pendingOrders} icon={Clock} tone="accent" />
            <StatTile label={t('mp.sup.completedOrdersCount')} value={dataLoading ? '—' : stats.completedOrders} icon={BadgeCheck} tone="success" />
            <StatTile label={t('mp.sup.lowStockItems')} value={dataLoading ? '—' : stats.lowStock} icon={Package} tone="warning" />
          </div>

          {stats.awaitingAction > 0 && (
            <Card className="border-brand-200 bg-brand-50">
              <CardContent className="flex items-center gap-3 p-4">
                <ShoppingCart className="h-5 w-5 shrink-0 text-brand-700" aria-hidden />
                <p className="flex-1 text-sm">
                  <span className="font-semibold" data-numeric>{stats.awaitingAction}</span>{' '}
                  {t('mp.sup.pendingOrders')}
                </p>
                <Link href="/app/supplier/orders">
                  <Button size="sm" variant="outline">{t('common.edit')}</Button>
                </Link>
              </CardContent>
            </Card>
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
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/70 p-3.5 transition-colors hover:border-primary/20 hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium" data-numeric>{order.order_number}</p>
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
                <BadgeCheck className="h-4 w-4 text-primary" aria-hidden />
                {t('mp.sup.commercialTerms')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">{t('mp.sup.commissionRate')}</p>
                <p className="font-display text-2xl font-bold" data-numeric>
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
                { href: '/app/supplier/drivers', label: t('nav.supplierDrivers'), icon: Users },
                { href: '/app/supplier/onboarding', label: t('nav.supplierKyc'), icon: BadgeCheck },
              ].map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex min-h-touch items-center gap-2.5 rounded-tile px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <link.icon className="h-4 w-4" aria-hidden />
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
