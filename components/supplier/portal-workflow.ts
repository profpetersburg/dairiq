import type { MarketplaceOrder } from '@/lib/marketplace';

export type SupplierState = 'loading' | 'ready' | 'none' | 'failed' | 'expired';

export function supplierView(state: SupplierState, hasSupplier: boolean, onboarding: boolean) {
  if (state === 'expired') return 'expired';
  if (state === 'loading') return 'loading';
  if (state === 'failed' && !hasSupplier) return 'failed';
  if (state === 'none' && !onboarding) return 'onboarding';
  return 'workspace';
}

export function decisionBlocked(online: boolean, busy: boolean, failed: boolean) {
  return !online || busy || failed;
}

export function pendingOrders(orders: MarketplaceOrder[]) {
  return orders.filter(order => order.status === 'PAID')
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}
