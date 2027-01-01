type RenewalPlan = { id: string; monthly_price: number | string | null; annual_price: number | string | null };
type ExistingSubscription = {
  plan_id?: string | null;
  pending_plan_id?: string | null;
  pending_change_requested_at?: string | null;
  paid_through_at?: string | null;
  renews_at?: string | null;
};

function isFreePlan(plan: RenewalPlan): boolean {
  return plan.monthly_price !== null && plan.annual_price !== null
    && Number(plan.monthly_price) === 0 && Number(plan.annual_price) === 0;
}

// Only the current free tier or an exact scheduled and due downgrade may be
// presented to a restricted account. The database remains authoritative.
export function availableRenewalPlans<T extends RenewalPlan>(
  plans: T[],
  subscription: ExistingSubscription | null | undefined,
  restricted: boolean,
  now: number = Date.now(),
): T[] {
  if (!restricted) return plans;
  const dueAt = subscription?.paid_through_at || subscription?.renews_at;
  const pendingDue = Boolean(subscription?.pending_change_requested_at && dueAt && Date.parse(dueAt) <= now);
  return plans.filter(plan =>
    Number(plan.monthly_price) > 0 || Number(plan.annual_price) > 0 ||
    (isFreePlan(plan) && (
      plan.id === subscription?.plan_id ||
      (pendingDue && plan.id === subscription?.pending_plan_id)
    ))
  );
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
