import type { MarketplaceOrder, OrderStatus } from '@/lib/marketplace';

export const orderTabs = ['new', 'progress', 'handover', 'done', 'other'] as const;
export type OrderTab = typeof orderTabs[number];

export function orderTab(status: OrderStatus): OrderTab {
  switch (status) {
    case 'PAID': return 'new';
    case 'ACCEPTED':
    case 'PREPARING': return 'progress';
    case 'DISPATCHED':
    case 'OUT_FOR_DELIVERY': return 'handover';
    case 'DELIVERED':
    case 'CANCELLED':
    case 'REFUNDED': return 'done';
    default: return 'other';
  }
}

export function orderStep(status: OrderStatus): number {
  switch (status) {
    case 'PAID': return 0;
    case 'ACCEPTED': return 1;
    case 'PREPARING': return 2;
    case 'DISPATCHED': return 3;
    case 'OUT_FOR_DELIVERY':
    case 'DELIVERED': return 4;
    default: return -1;
  }
}

// Match the existing supplier transitions; driver handover is not delivery confirmation.
export function nextSupplierStatus(status: OrderStatus): OrderStatus | null {
  switch (status) {
    case 'PAID': return 'ACCEPTED';
    case 'ACCEPTED': return 'PREPARING';
    case 'PREPARING': return 'DISPATCHED';
    default: return null;
  }
}

export function canReject(status: OrderStatus): boolean {
  return ['PAID', 'ACCEPTED', 'PREPARING'].includes(status);
}

// The existing supplier detail action also permits cancellation after readiness.
export function canCancelOrder(status: OrderStatus): boolean {
  return canReject(status) || status === 'DISPATCHED';
}

export function mergeOrders(current: MarketplaceOrder[], updated: MarketplaceOrder[]) {
  const records = new Map(current.map(order => [order.id, order]));
  for (const order of updated) {
    const previous = records.get(order.id);
    if (!previous || Date.parse(order.updated_at) >= Date.parse(previous.updated_at)) {
      records.set(order.id, order);
    }
  }
  return Array.from(records.values()).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export function kenyaDay(value: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(value);
}

export function salesWeek(orders: MarketplaceOrder[], now = new Date()) {
  const valid = ['PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED'];
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getTime() - (6 - index) * 86400000);
    const key = kenyaDay(date);
    const value = orders.filter(order => valid.includes(order.status) && kenyaDay(new Date(order.created_at)) === key)
      .reduce((total, order) => total + (Number(order.supplier_payable) || 0), 0);
    return { date, key, value };
  });
}
