import type { DriverQueueItem, DeliveryHistoryItem } from '@/lib/marketplace';
export type DriverAction = 'ACCEPT' | 'DECLINE' | 'START' | 'ARRIVE' | 'PICKUP' | 'COMPLETE' | 'FAIL';
export const isActive = (item: DriverQueueItem) => ['ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(item.assignment_status);
export const isOffered = (item: DriverQueueItem) => item.assignment_status === 'ASSIGNED' && item.journey_stage === 'OFFERED';
export function offerSeconds(item: DriverQueueItem, now: number) {
  // The server deadline is authoritative; manual assignments without one do not get a fake expiry.
  return item.response_expires_at ? Math.max(0, Math.ceil((Date.parse(item.response_expires_at) - now) / 1000)) : null;
}
export function nextAction(item: DriverQueueItem): { action: DriverAction | null; label: string; step: number } {
  switch (item.journey_stage) {
    case 'TO_SUPPLIER': return item.assignment_status === 'ACCEPTED' ? { action: 'START', label: 'start', step: 0 } : { action: 'ARRIVE', label: 'arriveSupplier', step: 1 };
    case 'AT_SUPPLIER': return item.order_status === 'DISPATCHED' ? { action: 'PICKUP', label: 'collect', step: 2 } : { action: null, label: 'waitingSupplier', step: 2 };
    case 'TO_BUYER': return { action: 'ARRIVE', label: 'arriveBuyer', step: 3 };
    case 'AT_BUYER': return { action: 'COMPLETE', label: 'completeJob', step: 4 };
    default: return { action: null, label: 'waiting', step: 0 };
  }
}
export function completionNeedsProof(item: DriverQueueItem, required: boolean | undefined, proofRecorded: boolean) {
  return nextAction(item).action === 'COMPLETE' && required !== false && !(item.has_proof || proofRecorded);
}
export function slideConfirmed(distance: number, usable: number) { return usable > 0 && distance / usable >= 0.85; }
export function sessionExpired(error: unknown) {
  const e = error as { message?: string; code?: string; status?: number } | null;
  return /working.day session has expired|session has expired|session expired|jwt expired|session_not_found|auth session missing/i.test(e?.message ?? '') || e?.code === 'PGRST301';
}
const kenyaDay = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
export function weekStats(history: DeliveryHistoryItem[], now = new Date()) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getTime() - (6-i)*86400000);
    return { date, key: kenyaDay(date), net: 0, gross: 0, commission: 0, count: 0 };
  });
  for (const row of history) {
    if (row.assignment_status !== 'COMPLETED' || !row.completed_at) continue;
    const day = days.find(d => d.key === kenyaDay(new Date(row.completed_at!)));
    if (day) { day.net += Number(row.net_earnings) || 0; day.gross += Number(row.fee_to_driver) || 0; day.commission += Number(row.driver_commission_amount) || 0; day.count++; }
  }
  return { days, today: days[6], week: days.reduce((a,b) => ({net:a.net+b.net, gross:a.gross+b.gross, commission:a.commission+b.commission,count:a.count+b.count}),{net:0,gross:0,commission:0,count:0}) };
}
export function timeout<T>(promise: PromiseLike<T>, ms = 18000): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('request timeout')), ms);
    Promise.resolve(promise).then(v => { clearTimeout(id); resolve(v); }, e => { clearTimeout(id); reject(e); });
  });
}
