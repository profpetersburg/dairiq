export type RenewalPlan = { id: string; monthly_price: number | string | null; annual_price: number | string | null; entitlements?: Record<string, { enabled?: boolean; limit?: number | string | null }> | null };
type ExistingSubscription = { plan_id?: string | null; status?: string; billing_cycle?: string; paid_through_at?: string | null };
export function planHerdLimit(plan: RenewalPlan | null | undefined): number | null {
  const entry = plan?.entitlements?.max_animals ?? plan?.entitlements?.animals;
  if (!entry || entry.enabled !== true || entry.limit === null || entry.limit === undefined || !/^(?:-1|[0-9]{1,9})$/.test(String(entry.limit))) return null;
  return Number(entry.limit);
}
export function planFarmLimit(plan: RenewalPlan | null | undefined): number {
  const e=plan?.entitlements?.max_farms ?? plan?.entitlements?.maxf_arms ?? plan?.entitlements?.farm ?? plan?.entitlements?.farms ?? plan?.entitlements?.multi_farm;
  return e?.enabled===true && e.limit!==null && e.limit!==undefined && /^(?:-1|[0-9]{1,9})$/.test(String(e.limit)) ? Number(e.limit) : 1;
}
export function planFarmEligibility(plan: RenewalPlan | undefined, activeFarms: number | null): boolean {
  const limit=planFarmLimit(plan);
  return !!plan && activeFarms!==null && Number.isSafeInteger(activeFarms) && activeFarms>=0 && (limit===-1||activeFarms<=limit);
}
export function planHerdEligibility(plan: RenewalPlan | undefined, activeAnimals: number | null): boolean {
  const limit = planHerdLimit(plan);
  return activeAnimals !== null && Number.isSafeInteger(activeAnimals) && activeAnimals >= 0 && limit !== null && (limit === -1 || activeAnimals <= limit);
}
export function planChangeNeedsSchedule(target: RenewalPlan, current: RenewalPlan | undefined, subscription: ExistingSubscription | null, cycle: string, now = Date.now()): boolean {
  if (!current || !subscription || target.id === current.id || !['ACTIVE','CANCELLED'].includes(subscription.status || '') || !subscription.paid_through_at || Date.parse(subscription.paid_through_at) <= now) return false;
  if (!(Number(current.monthly_price) > 0 || Number(current.annual_price) > 0)) return false;
  const targetLimit = planHerdLimit(target), currentLimit = planHerdLimit(current);
  if (targetLimit === null || currentLimit === null) return false;
  const lowerFarmCapacity=planFarmLimit(target)!==-1 && (planFarmLimit(current)===-1||planFarmLimit(target)<planFarmLimit(current));
  const lowerCapacity = targetLimit !== -1 && (currentLimit === -1 || targetLimit < currentLimit);
  const currentPrice = subscription.billing_cycle === 'annual' ? Number(current.annual_price) / 12 : Number(current.monthly_price);
  const targetPrice = cycle === 'annual' ? Number(target.annual_price) / 12 : Number(target.monthly_price);
  return lowerFarmCapacity || lowerCapacity || (targetLimit === currentLimit && targetPrice < currentPrice) || (Number(target.monthly_price) === 0 && Number(target.annual_price) === 0);
}
// Exempt the partner workspace itself, never a farm merely because its owner is also a partner.
export function isSubscriptionExemptPartnerRoute(pathname: string, roles: { supplier: boolean; driver: boolean; vet: boolean }): boolean {
  const within = (root: string) => pathname === root || pathname.startsWith(root + '/');
  return (roles.supplier && within('/app/supplier')) || (roles.driver && within('/app/driver')) || (roles.vet && within('/app/vet'));
}

// PostgREST returns HTTP 200 for both successful and rejected JSON RPC results.
// Never announce activation for anything except an explicit success response.
export function freeActivationError(data: unknown, error: unknown, fallback: string): string | null {
  const response = data && typeof data === 'object' ? data as { success?: unknown; error?: unknown } : null;
  if (!error && response?.success === true) return null;
  const transportMessage = error && typeof error === 'object' ? (error as { message?: unknown }).message : error;
  if (typeof transportMessage === 'string' && transportMessage.trim()) return transportMessage;
  if (typeof response?.error === 'string' && response.error.trim()) return response.error;
  return fallback;
}
