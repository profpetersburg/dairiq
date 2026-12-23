'use client';

import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { SupplierContext, useSupplier, useSupplierRecord } from '@/lib/use-supplier';
import { SupplierOrdersContext, useSupplierOrders } from '@/components/supplier/use-supplier-data';
import { PortalError, PortalLoading, PortalOffline } from '@/components/supplier/portal-state';
import { OrderDecision } from '@/components/supplier/order-decision';
import { Button } from '@/components/ui/button';
import { supplierView } from '@/components/supplier/portal-workflow';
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
  const router = useRouter();
  const { signOut } = useAuth();
  const { t } = usePreferences();
  const recover = async () => {
    try { await timeout(signOut(), 4000); }
    finally { window.location.assign('/signin'); }
  };
  const applicantRoute = pathname === '/app/supplier/onboarding' || pathname === '/app/supplier/settings';
  const approved = record.supplier?.status === 'APPROVED';
  const view = supplierView(record.state, Boolean(record.supplier), applicantRoute);
  const redirect = (view === 'onboarding' || (view === 'workspace' && !approved && !applicantRoute));
  useEffect(()=>{if(redirect)router.replace('/app/supplier/onboarding')},[redirect,router]);
  if (view === 'loading') return <PortalLoading />;
  if (view === 'expired') return (
    <section role="alert" className="mx-auto max-w-lg space-y-4 rounded-[20px] border border-border bg-card p-6">
      <h1 className="text-xl font-semibold">{t('mp.sui.expired')}</h1>
      <p className="text-sm text-muted-foreground">{t('mp.sui.expiredHint')}</p>
      <Button className="min-h-11 rounded-full" onClick={() => { void recover().catch(() => undefined); }}>{t('mp.sui.signIn')}</Button>
    </section>
  );
  if (view === 'failed') return <PortalError retry={record.reload} />;
  if (redirect) return <PortalLoading />;
  return (
    <SupplierContext.Provider value={record}>
      {record.failed && <div className="mb-4"><PortalError retry={record.reload} stale /></div>}
      {approved && !applicantRoute ? <OrdersProvider>{children}</OrdersProvider> : children}
    </SupplierContext.Provider>
  );
}

export default function SupplierLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (!user?.id) return <PortalLoading />;
  return <SupplierWorkspace key={user.id}>{children}</SupplierWorkspace>;
}
