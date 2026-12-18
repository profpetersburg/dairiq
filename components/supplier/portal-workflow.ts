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

export type StockMode = 'add' | 'remove' | 'set';

export function adjustedQuantity(mode: StockMode, current: number, input: string, reserved: number) {
  if (!input.trim()) return null;
  const number = Number(input);
  if (![current, number, reserved].every(Number.isFinite) || number < 0 || (mode !== 'set' && number === 0)) return null;
  const next = mode === 'add' ? current + number : mode === 'remove' ? current - number : number;
  return next >= Math.max(0, reserved) ? Math.round(next * 1000000) / 1000000 : null;
}

// Only use the buyer's explicit order contact; never substitute a supplier
// or driver number, including on legacy orders without a recorded phone.
export function buyerCallHref(phone: string | null | undefined) {
  const value = phone?.trim();
  if (!value || !/^\+?[\d\s()-]{7,20}$/.test(value)) return null;
  const normalized = value.replace(/[\s()-]/g, '');
  return /^\+?\d{7,15}$/.test(normalized) ? `tel:${normalized}` : null;
}
