'use client';

import Link from 'next/link';
import {
  ArrowRight, BadgeCheck, Bell, ChevronRight, Clock, Package, ShoppingCart,
  Star, Tag, Truck, Users, Wallet, MessageCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { useEnquiryUnread } from '@/lib/use-enquiry-unread';
import { useSupplierData } from '@/components/supplier/use-supplier-data';
import { PortalError, PortalLoading } from '@/components/supplier/portal-state';
import { summarizeDashboard } from '@/components/supplier/order-workflow';
import { formatMoney, formatDate, orderStatusTone, supplierStatusTone, effectiveCommissionPct, type Supplier } from '@/lib/marketplace';

const base = '/app/supplier';
const card = 'rounded-[20px] border border-border bg-card p-4 shadow-sm sm:p-5';

function StatusPanel({ supplier }: { supplier: Supplier }) {
  const { t } = usePreferences();
  const status = supplier.status;
  if (status === 'APPROVED') return null;
  const key = status === 'DRAFT' ? 'getStarted' : status === 'PENDING_VERIFICATION' ? 'pending' : status.toLowerCase();
  return (
    <div role="status" className={`${card} space-y-3`}>
      <div className="flex items-center gap-2 font-semibold"><Clock className="h-5 w-5 text-primary" aria-hidden />{t(`mp.sup.${key}Title`)}</div>
      <p className="text-sm text-muted-foreground">{t(`mp.sup.${key}Body`)}</p>
      {supplier.status_reason && <p className="text-sm">{supplier.status_reason}</p>}
      {['DRAFT', 'REJECTED', 'EXPIRED'].includes(status) && <Button asChild className="min-h-11 rounded-full"><Link href={`${base}/onboarding`}>{t('mp.sup.resumeApplication')}<ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Link></Button>}
    </div>
  );
}

function Dashboard({ supplier }: { supplier: Supplier }) {
  const { t } = usePreferences();
  const { orders: orderSection, catalogue, balance, commission } = useSupplierData(supplier.id);
  const unreadEnquiries = useEnquiryUnread('SUPPLIER',supplier.id);
  const orders = orderSection.data;
  const failed = orderSection.failed;
  const currency = orders?.[0]?.currency ?? balance.data?.currency ?? 'KES';
  const summary = orders && summarizeDashboard(orders);
  const days = summary?.days ?? [];
  const max = Math.max(1, ...days.map(day => day.value));
  const today = days[6];
  const newOrders = summary?.newOrders;
  const inProgress = summary?.inProgress;
  const lowStock = catalogue.data?.filter(product => Number(product.stock_available) <= Number(product.low_stock_threshold ?? 0)).length;
  const refunds = summary?.refunds;
  const rate = effectiveCommissionPct(supplier, commission.data ?? []);
  const sectionErrors = [catalogue, orderSection, balance, commission].filter(section => section.failed);
  return (
    <>
      {sectionErrors.length > 0 && <PortalError stale={Boolean(orders)} retry={() => { sectionErrors.forEach(section => void section.reload()); }} />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-[20px] bg-primary p-5 text-primary-foreground shadow-sm sm:col-span-2 lg:col-span-1">
          <p className="text-sm font-medium opacity-90">{t('mp.sui.salesToday')}</p>
          <p className="mt-2 font-display text-3xl font-bold tabular-nums">{today ? formatMoney(today.value, currency) : '—'}</p>
          <p className="mt-2 text-xs opacity-90">{t('mp.sui.salesBasis')}</p>
        </div>
        <Link href={`${base}/orders`} className={`${card} flex items-center justify-between gap-3 hover:border-primary/50`}>
          <div><p className="text-sm text-muted-foreground">{t('mp.sup.pendingOrdersCount')}</p><p className="mt-1 font-display text-3xl font-bold tabular-nums">{summary?.pending ?? '—'}</p></div>
          <span className="grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary"><ShoppingCart className="h-6 w-6" aria-hidden /></span>
        </Link>
        <Link href={`${base}/payouts`} className={`${card} flex items-center justify-between gap-3 hover:border-primary/50`}>
          <div><p className="text-sm text-muted-foreground">{t('mp.pay.availableBalance')}</p><p className="mt-1 font-display text-2xl font-bold tabular-nums">{balance.data != null ? formatMoney(balance.data.available, balance.data.currency) : '—'}</p></div>
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Wallet className="h-6 w-6" aria-hidden /></span>
        </Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <h2 className="mb-3 font-display text-lg font-bold">{t('mp.sui.needsAction')}</h2>
          <div className="divide-y divide-border">
            {[
              { label: 'mp.enquiry.unread', value: unreadEnquiries, href: 'messages', icon: MessageCircle },
              { label: 'mp.sui.newOrder', value: newOrders, href: 'orders', icon: Bell },
              { label: 'mp.sui.tabs.progress', value: inProgress, href: 'orders', icon: ShoppingCart },
              { label: 'mp.sup.lowStockItems', value: lowStock, href: 'products', icon: Package },
              { label: 'mp.sui.refundReview', value: refunds, href: 'orders', icon: Wallet },
            ].map(item => (
              <Link key={item.label} href={`${base}/${item.href}`} className="flex min-h-14 items-center gap-3 py-2">
                <item.icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                <span className="flex-1 text-sm font-medium">{t(item.label)}</span>
                <span className="rounded-full bg-muted px-3 py-1 text-sm font-bold tabular-nums">{item.value ?? '—'}</span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
              </Link>
            ))}
          </div>
        </section>
        <section className={card}>
          <h2 className="font-display text-lg font-bold">{t('mp.sui.weekSales')}</h2>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">{summary ? formatMoney(summary.weekTotal, currency) : '—'}</p>
          {orders ? (
            <ol className="mt-4 space-y-2">
              {days.map((day, index) => <li key={day.key} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-2">
                <span className={`text-xs tabular-nums ${index === 6 ? 'font-semibold' : 'text-muted-foreground'}`}>{day.key.slice(8)}/{day.key.slice(5, 7)}</span>
                <div aria-hidden className="h-3 overflow-hidden rounded-full bg-muted">
                  <div className={`h-full rounded-full ${index === 6 ? 'bg-primary' : 'bg-primary/50'}`} style={{ width: `${day.value / max * 100}%` }} />
                </div>
                <span className="text-right text-xs font-medium tabular-nums">{formatMoney(day.value, currency)}</span>
              </li>)}
            </ol>
          ) : <div className="py-5 text-sm text-muted-foreground">{failed ? '—' : <PortalLoading />}</div>}
          <p className="mt-3 text-xs text-muted-foreground">{t('mp.sui.salesBasis')}</p>
        </section>
      </div>
      <section className={card}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold">{t('mp.sup.recentOrders')}</h2>
          <Button asChild variant="ghost" className="min-h-11 rounded-full"><Link href={`${base}/orders`}>{t('common.all')}<ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Link></Button>
        </div>
        {!orders && !failed && <PortalLoading />}
        {orders?.length === 0 && !failed && <p className="py-5 text-center text-sm text-muted-foreground">{t('mp.sup.noOrders')}</p>}
        <div className="divide-y divide-border">
          {orders?.slice(0, 5).map(order => (
            <Link key={order.id} href={`${base}/orders/${order.id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-2 py-3 hover:text-primary">
              <div><p className="font-semibold text-sm">{order.order_number}</p><p className="text-xs text-muted-foreground">{formatDate(order.created_at)}</p></div>
              <div className="text-right"><p className="text-sm font-semibold tabular-nums">{formatMoney(order.supplier_payable, order.currency)}</p><Badge variant="outline" className={orderStatusTone(order.status)}>{t(`mp.status.${order.status}`)}</Badge></div>
            </Link>
          ))}
        </div>
      </section>
      <section className={card}>
        <h2 className="font-display text-lg font-bold">{t('mp.sup.commercialTerms')}</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ['mp.sup.grossSales', summary?.gross],
            ['mp.sup.commissionPaid', summary?.commission],
            ['mp.sup.netPayable', summary?.net],
          ].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{t(String(label))}</dt><dd className="font-semibold tabular-nums">{typeof value === 'number' ? formatMoney(value, currency) : '—'}</dd></div>)}
        </dl>
        <div className="mt-3 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">{t('mp.sup.commissionRate')}</p>
          <p className="text-lg font-semibold tabular-nums">{rate == null ? '—' : `${rate.toFixed(2)}%`}</p>
          <p className="text-xs text-muted-foreground">{t('mp.sup.commissionRateHint')}</p>
        </div>
        {supplier.terms_accepted_at && <p className="mt-3 text-xs text-muted-foreground">{t('mp.sup.termsAccepted', { date: formatDate(supplier.terms_accepted_at) })}</p>}
      </section>
    </>
  );
}

export default function SupplierPortalPage() {
  const { supplier } = useSupplier();
  const { t } = usePreferences();
  if (!supplier) return null;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm font-medium text-primary">{t('mp.sup.title')}</p><h1 className="mt-1 font-display text-2xl font-bold sm:text-3xl">{supplier.trading_name || supplier.legal_name}</h1></div>
        <Badge variant="outline" className={supplierStatusTone(supplier.status)}>{t(`mp.supStatus.${supplier.status}`)}</Badge>
      </header>
      <StatusPanel supplier={supplier} />
      {supplier.status === 'APPROVED' && <Dashboard supplier={supplier} />}
      <section className={card}>
        <h2 className="mb-2 font-display text-lg font-bold">{t('mp.sup.quickLinks')}</h2>
        <div className="grid gap-1 sm:grid-cols-2">
          {([
            ['orders', 'nav.supplierOrders', ShoppingCart], ['products', 'nav.supplierProducts', Package],
            ['payouts', 'nav.supplierPayouts', Wallet], ['delivery', 'nav.supplierDelivery', Truck],
            ['drivers', 'nav.supplierDrivers', Users], ['reviews', 'nav.supplierReviews', Star],
            ['promotions', 'nav.supplierPromotions', Tag], ['alerts', 'mp.sui.alerts', Bell],
            ['onboarding', 'nav.supplierKyc', BadgeCheck],
          ] as const).map(([path, key, MenuIcon]) => {
            return <Link key={String(path)} href={`${base}/${path}`} className="flex min-h-14 items-center gap-3 rounded-xl px-2 text-sm font-medium hover:bg-muted"><MenuIcon className="h-5 w-5 text-primary" aria-hidden /><span className="flex-1">{t(String(key))}</span><ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden /></Link>;
          })}
        </div>
      </section>
    </div>
  );
}
