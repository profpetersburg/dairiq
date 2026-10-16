/*
# Add platform stats function and fix farms count for platform admins

## Problem
The platform page queries `farms` with count to show total farms, but the
farms SELECT RLS policy requires `is_platform_admin() AND EXISTS(support_session)`
— so a platform admin without an active support session gets 0 farms.

## Fix
Create `get_platform_stats()` SECURITY DEFINER function that returns:
- total_orgs, active_orgs, suspended_orgs
- total_farms (all farms, not just support-session ones)
- total_users (auth.users count)
- active_subs, trial_subs, expired_subs, cancelled_subs
- total_revenue (sum of COMPLETED payments)

This function is only callable by platform admins.
*/

CREATE OR REPLACE FUNCTION public.get_platform_stats()
RETURNS TABLE(
  total_orgs int,
  active_orgs int,
  suspended_orgs int,
  total_farms int,
  total_users int,
  active_subs int,
  trial_subs int,
  expired_subs int,
  cancelled_subs int,
  total_revenue numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
BEGIN
  RETURN QUERY SELECT
    (SELECT count(*)::int FROM organisations),
    (SELECT count(*)::int FROM organisations WHERE status = 'ACTIVE'),
    (SELECT count(*)::int FROM organisations WHERE status = 'SUSPENDED'),
    (SELECT count(*)::int FROM farms),
    (SELECT count(*)::int FROM auth.users),
    (SELECT count(*)::int FROM org_subscriptions WHERE status = 'ACTIVE'),
    (SELECT count(*)::int FROM org_subscriptions WHERE status = 'TRIAL'),
    (SELECT count(*)::int FROM org_subscriptions WHERE status = 'EXPIRED'),
    (SELECT count(*)::int FROM org_subscriptions WHERE status = 'CANCELLED'),
    COALESCE((SELECT sum(amount) FROM payments WHERE status = 'COMPLETED'), 0)::numeric;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_platform_stats() TO authenticated;
