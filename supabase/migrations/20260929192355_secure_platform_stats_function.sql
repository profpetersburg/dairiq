/*
# Add platform admin guard to get_platform_stats

The function is SECURITY DEFINER and callable by any authenticated user.
Add an is_platform_admin() guard so non-platform users can't read
cross-org stats.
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
  IF NOT is_platform_admin() THEN
    RETURN;
  END IF;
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
