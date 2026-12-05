-- Regression guard for vet application administration SELECT access.
-- Runs only in the disposable local Supabase database.
BEGIN;
SELECT plan(1);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'veterinarian_profiles'
      AND policyname = 'veterinarian_profiles_platform_admin_select'
      AND cmd = 'SELECT'
      AND qual ILIKE '%is_platform_admin%'
  ),
  'platform admins can read vet applications through the admin SELECT policy'
);

SELECT * FROM finish();
ROLLBACK;
