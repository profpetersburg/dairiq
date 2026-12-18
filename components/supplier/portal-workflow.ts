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

export function validPickupLocation(lat: number | null, lng: number | null) {
  return lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

export function validPayoutAmount(amount: number, available: number) {
  return Number.isFinite(amount) && Number.isFinite(available) && amount > 0
    && amount <= available && Math.abs(amount * 100 - Math.round(amount * 100)) <= 0.000001;
}
