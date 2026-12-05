/*
 * Align veterinarian application access with platform-admin authorization,
 * while keeping full application data private from ordinary farm users.
 *
 * The verification UI and review RPCs use is_platform_admin(). The former
 * SELECT policy was narrower, causing some platform admins to open the page
 * but receive an RLS error. An additional issue was that the directory view
 * used security_invoker=true over a broad approved-profile SELECT policy.
 * This migration limits base-table reads to the profile owner and platform
 * admins, and exposes the farmer-facing directory only through its safe,
 * explicitly projected view.
 */
BEGIN;

-- Remove prior SELECT policies so a permissive "approved profile" policy
-- cannot continue exposing full veterinarian profile rows to every user.
DO $$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'veterinarian_profiles'
      AND cmd = 'SELECT'
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON public.veterinarian_profiles',
      v_policy.policyname
    );
  END LOOP;
END;
$$;

REVOKE SELECT ON TABLE public.veterinarian_profiles FROM anon;
GRANT SELECT ON TABLE public.veterinarian_profiles TO authenticated;

CREATE POLICY veterinarian_profiles_select_own
  ON public.veterinarian_profiles
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY veterinarian_profiles_platform_admin_select
  ON public.veterinarian_profiles
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

-- Views normally run with the view owner's privileges. Keep this view's
-- projection deliberately limited; do not expose registration/contact or
-- verification-document fields to ordinary farmers.
CREATE OR REPLACE VIEW public.veterinarian_directory
WITH (security_invoker = false)
AS
SELECT user_id, full_name, county, sub_county, town, specialisation,
       years_experience, areas_of_practice, services_offered,
       emergency_available, consultation_fee, photo_path
FROM public.veterinarian_profiles
WHERE verification_status = 'APPROVED';

REVOKE ALL ON TABLE public.veterinarian_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.veterinarian_directory TO authenticated;

COMMIT;
