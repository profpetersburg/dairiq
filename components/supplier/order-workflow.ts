import type { MarketplaceOrder, OrderStatus } from '@/lib/marketplace';

export const orderTabs = ['new', 'progress', 'handover', 'done', 'other'] as const;
export type OrderTab = typeof orderTabs[number];

export function orderTab(status: OrderStatus, livestockReservation = false): OrderTab {
  if (status === 'PENDING_PAYMENT' && livestockReservation) return 'new';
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

// Use explicit date parts, not locale-specific formatted strings, for calendar keys.
const kenyaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function kenyaDay(value: Date) {
  const parts = kenyaDate.formatToParts(value);
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export type DashboardOrder = Pick<MarketplaceOrder,
  'id' | 'order_number' | 'status' | 'currency' | 'subtotal' | 'commission_amount' |
  'supplier_payable' | 'created_at' | 'livestock_reserved_until'>;
type SalesOrder = Pick<DashboardOrder, 'status' | 'created_at' | 'supplier_payable'>;

const salesStatuses: ReadonlySet<OrderStatus> = new Set<OrderStatus>([
  'PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED',
]);

function amount(value: number | string) {
  return Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : 0;
}

export function salesWeek(orders: SalesOrder[], now = new Date()) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getTime() - (6 - index) * 86400000);
    return { date, key: kenyaDay(date), value: 0 };
  });
  const byDay = new Map(days.map(day => [day.key, day]));
  for (const order of orders) {
    if (!salesStatuses.has(order.status)) continue;
    const created = new Date(order.created_at);
    if (!Number.isFinite(created.getTime()) || created > now) continue;
    const day = byDay.get(kenyaDay(created));
    if (day) day.value += amount(order.supplier_payable);
  }
  return days.map(day => ({ ...day, value: day.value / 100 }));
}

export function summarizeDashboard(orders: DashboardOrder[], now = new Date()) {
  let gross = 0, commission = 0, net = 0, newOrders = 0, inProgress = 0, pending = 0, refunds = 0;
  for (const order of orders) {
    if (salesStatuses.has(order.status)) {
      gross += amount(order.subtotal);
      commission += amount(order.commission_amount);
      net += amount(order.supplier_payable);
      if (order.status !== 'DELIVERED') pending++;
    }
    if (order.status === 'PAID') newOrders++;
    if (order.status === 'PENDING_PAYMENT' && order.livestock_reserved_until) { newOrders++; pending++; }
    if (order.status === 'ACCEPTED' || order.status === 'PREPARING') inProgress++;
    if (order.status === 'REFUND_PENDING' || order.status === 'DISPUTED') refunds++;
  }
  const days = salesWeek(orders, now);
  return {
    gross: gross / 100, commission: commission / 100, net: net / 100,
    newOrders, inProgress, pending, refunds, days,
    weekTotal: days.reduce((sum, day) => sum + amount(day.value), 0) / 100,
  };
}

// Keep dashboard totals independent of the PostgREST default row cap.
// A stable ID cursor also avoids offset-page shifts caused by newly inserted orders.
export async function readDashboardPages<T extends { id: string }>(
  fetchPage: (after: string | undefined, pageSize: number) => Promise<T[]>,
  pageSize = 500,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await fetchPage(cursor, pageSize);
    rows.push(...page);
    if (page.length === 0) return rows;
    const next = page[page.length - 1].id;
    if (cursor === next) throw new Error('Dashboard pagination did not advance');
    cursor = next;
    // Continue until an empty page: a server row cap can be smaller than pageSize.
  }
}
