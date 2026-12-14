import { supabase } from '@/lib/supabase';

export type EntitlementDecision = {
  allowed: boolean;
  enabled?: boolean;
  unlimited?: boolean;
  limit?: number | null;
  used?: number | null;
  remaining?: number | null;
  period?: string;
  reason?: string | null;
};

export type SubscriptionEntitlements = {
  has_subscription: boolean;
  has_access: boolean;
  status: string;
  plan_id?: string;
  plan_name?: string;
  entitlements: Record<string, {
    enabled?: boolean;
    limit?: number | null;
    unit?: string;
    period?: string;
    [key: string]: unknown;
  }>;
};

/** Return the active organisation plan's complete entitlement map. */
export async function getSubscriptionEntitlements(orgId: string) {
  const { data, error } = await supabase.rpc('get_org_subscription_entitlements', {
    p_org_id: orgId,
  });
  if (error) throw error;
  return data as SubscriptionEntitlements;
}

/**
 * Evaluate a feature or a structural limit. Supply currentUsage when checking
 * a count-based entitlement such as max_animals, max_farms or staff_seats.
 */
export async function evaluateSubscriptionEntitlement(
  orgId: string,
  entitlementKey: string,
  currentUsage?: number,
) {
  const { data, error } = await supabase.rpc('evaluate_org_entitlement', {
    p_org_id: orgId,
    p_entitlement_key: entitlementKey,
    p_current_usage: currentUsage ?? null,
  });
  if (error) throw error;
  return data as EntitlementDecision;
}

/**
 * Atomically consume a metered entitlement (for example AI requests or report
 * exports). The database applies the plan limit and billing period.
 */
export async function consumeSubscriptionEntitlement(
  orgId: string,
  entitlementKey: string,
  units = 1,
) {
  const { data, error } = await supabase.rpc('consume_org_entitlement', {
    p_org_id: orgId,
    p_entitlement_key: entitlementKey,
    p_units: units,
  });
  if (error) throw error;
  return data as EntitlementDecision;
}
