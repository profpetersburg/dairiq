/*
 * Allow the full platform-admin role set to load vet applications.
 *
 * The verification UI and review RPCs use is_platform_admin(); the original
 * SELECT policy was narrower (is_platform_super_admin()), causing support,
 * operations, billing and analyst platform roles to see the page but receive
 * an RLS-denied applications query. This additive policy aligns SELECT with
 * the existing UI/RPC authorization boundary. Non-platform users remain
 * excluded, and the veterinarian directory continues to use its limited view.
 */
BEGIN;

DROP POLICY IF EXISTS veterinarian_profiles_platform_admin_select
  ON public.veterinarian_profiles;

CREATE POLICY veterinarian_profiles_platform_admin_select
  ON public.veterinarian_profiles
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

COMMIT;
