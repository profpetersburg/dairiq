'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { SupplierContext, useSupplier, useSupplierRecord } from '@/lib/use-supplier';
import { SupplierOrdersContext, useSupplierOrders } from '@/components/supplier/use-supplier-data';
import { PortalError, PortalLoading, PortalOffline, PortalOnboarding } from '@/components/supplier/portal-state';
import { OrderDecision } from '@/components/supplier/order-decision';
import { Button } from '@/components/ui/button';
import { timeout } from '@/components/driver/journey';

function OrdersProvider({ children }: { children: ReactNode }) {
  const { supplier } = useSupplier();
  const orders = useSupplierOrders(supplier?.id);
  return (
    <SupplierOrdersContext.Provider value={orders}>
      {!orders.online && <div className="mb-4"><PortalOffline /></div>}
      {children}
      {supplier?.status === 'APPROVED' && <OrderDecision />}
    </SupplierOrdersContext.Provider>
  );
}

function SupplierWorkspace({ children }: { children: ReactNode }) {
  const record = useSupplierRecord();
  const pathname = usePathname();
  const { signOut } = useAuth();
  const { t } = usePreferences();
  const recover = async () => {
    try { await timeout(signOut(), 4000); }
    finally { window.location.assign('/signin'); }
  };
  if (record.state === 'loading') return <PortalLoading />;
  if (record.state === 'expired') return (
    <section role="alert" className="mx-auto max-w-lg space-y-4 rounded-[20px] border border-border bg-card p-6">
      <h1 className="text-xl font-semibold">{t('mp.sui.expired')}</h1>
      <p className="text-sm text-muted-foreground">{t('mp.sui.expiredHint')}</p>
      <Button className="min-h-11 rounded-full" onClick={() => { void recover().catch(() => undefined); }}>{t('mp.sui.signIn')}</Button>
    </section>
  );
  if (record.failed && !record.supplier) return <PortalError retry={record.reload} />;
  if (record.state === 'none' && pathname !== '/app/supplier/onboarding') return <PortalOnboarding />;
  return (
    <SupplierContext.Provider value={record}>
      {record.failed && <div className="mb-4"><PortalError retry={record.reload} stale /></div>}
      <OrdersProvider>{children}</OrdersProvider>
    </SupplierContext.Provider>
  );
}

export default function SupplierLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (!user?.id) return <PortalLoading />;
  return <SupplierWorkspace key={user.id}>{children}</SupplierWorkspace>;
}
