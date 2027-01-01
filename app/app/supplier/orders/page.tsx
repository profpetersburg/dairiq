'use client';

import { useMemo, useState } from 'react';
import { PackageOpen, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { usePreferences } from '@/lib/preferences-context';
import { PushNotifications } from '@/components/driver/push-notifications';
import { useOrderData } from '@/components/supplier/use-supplier-data';
import { PortalError, PortalLoading } from '@/components/supplier/portal-state';
import { OrderCard } from '@/components/supplier/order-card';
import { orderTab, orderTabs, type OrderTab } from '@/components/supplier/order-workflow';

export default function SupplierOrdersPage() {
  const { t } = usePreferences();
  const { data, failed, reload } = useOrderData();
  const [selected, setSelected] = useState<OrderTab | null>(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(20);
  const counts = useMemo(() => {
    const totals = { new: 0, progress: 0, handover: 0, done: 0, other: 0 };
    for (const order of data?.orders ?? []) totals[orderTab(order.status, Boolean(order.livestock_reserved_until))]++;
    return totals;
  }, [data]);
  const tab = selected ?? (counts.new ? 'new' : 'progress');
  const orders = (data?.orders ?? []).filter(order => {
    if (orderTab(order.status, Boolean(order.livestock_reserved_until)) !== tab) return false;
    const term = query.trim().toLowerCase();
    return !term || order.order_number.toLowerCase().includes(term)
      || data?.items.some(line => line.order_id === order.id && line.product_name.toLowerCase().includes(term));
  });

  return (
    <section className="mx-auto max-w-4xl space-y-5">
      <PageHeader title={t('mp.sord.title')} description={t('mp.sord.subtitle')} />
      <PushNotifications audience="supplier" />
      {failed && <PortalError retry={reload} stale={Boolean(data)} />}
      {!data && !failed && <PortalLoading />}
      {data && <>
        <div className="flex gap-2 overflow-x-auto pb-2" role="group" aria-label={t('mp.sord.title')}>
          {orderTabs.map(value => (
            <Button key={value} aria-pressed={tab === value} variant={tab === value ? 'default' : 'outline'} className="min-h-11 shrink-0 rounded-full" onClick={() => { setSelected(value); setLimit(20); }}>
              {t(`mp.sui.tabs.${value}`)} <span className="ml-1.5 rounded-full bg-background/20 px-1.5 tabular-nums">{counts[value]}</span>
            </Button>
          ))}
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input value={query} onChange={event => { setQuery(event.target.value); setLimit(20); }} placeholder={t('mp.sui.searchOrders')} aria-label={t('mp.sui.searchOrders')} className="min-h-11 rounded-full pl-10" />
        </div>
        {orders.length === 0 && !failed && <EmptyState icon={PackageOpen} title={t('mp.sui.noMatchingOrders')} description={t('mp.sord.emptyHint')} bordered={false} className="py-12" />}
        <div className="grid gap-4 lg:grid-cols-2">
          {orders.slice(0, limit).map(order => <OrderCard key={order.id} order={order} />)}
        </div>
        {orders.length > limit && <Button variant="outline" className="min-h-11 w-full rounded-full" onClick={() => setLimit(value => value + 20)}>{t('mp.sui.showMore')}</Button>}
      </>}
    </section>
  );
}
