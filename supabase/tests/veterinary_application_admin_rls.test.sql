-- Regression guard for vet application admin access and directory privacy.
-- Runs only in the disposable local Supabase database.
BEGIN;
SELECT plan(3);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'veterinarian_profiles'
      AND policyname = 'veterinarian_profiles_platform_admin_select'
      AND cmd = 'SELECT'
      AND qual ILIKE '%is_platform_admin%'
  ),
  'platform admins can read vet applications'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'veterinarian_profiles'
      AND policyname = 'veterinarian_profiles_select_own'
      AND cmd = 'SELECT'
      AND qual ILIKE '%auth.uid%'
  ),
  'veterinarians retain access to their own profile'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'veterinarian_directory'
      AND c.relkind = 'v'
      AND coalesce(c.reloptions::text, '') ILIKE '%security_invoker=false%'
  )
  AND position('registration_number' IN pg_get_viewdef('public.veterinarian_directory'::regclass, true)) = 0
  AND position('email' IN lower(pg_get_viewdef('public.veterinarian_directory'::regclass, true))) = 0,
  'farmer directory uses a limited owner-context view without sensitive application fields'
);

SELECT * FROM finish();
ROLLBACK;
