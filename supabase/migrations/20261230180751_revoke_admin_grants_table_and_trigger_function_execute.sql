/*
# Remove client privileges on the administrator grants table and the internal trigger routines

1. Security — `platform_admin_grants`
- Row level security is enabled and the table has no policies, yet `anon` and
  `authenticated` held SELECT/INSERT/UPDATE/DELETE. No rows pass today, but any policy
  added later would immediately expose administrator grants to the browser.
- All privileges are revoked from both client roles; server-side code uses the service
  role, which does not depend on these grants.

2. Security — internal trigger routines
- Five trigger functions were executable by every role because Postgres grants EXECUTE to
  PUBLIC on new functions. They return `trigger`, so a direct call errors out, but the
  permission should never have been public.
*/

REVOKE ALL ON public.platform_admin_grants FROM anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.clear_driver_presence_when_off_duty() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_daily_work_session() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_delivery_assignment_order_lifecycle() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_marketplace_supplier_delivery_enabled() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.release_delivery_when_marketplace_order_cancelled() FROM PUBLIC, anon, authenticated;
