-- Regression guard for vet application admin access and directory privacy.
-- Runs only in the disposable local Supabase database.
BEGIN;
SELECT plan(6);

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
      AND c.reloptions @> ARRAY['security_invoker=true', 'security_barrier=true']
  )
  AND position('get_veterinarian_directory' IN
      pg_get_viewdef('public.veterinarian_directory'::regclass, true)) > 0
  AND position('registration_number' IN lower(
      pg_get_viewdef('public.veterinarian_directory'::regclass, true))) = 0
  AND position('email' IN lower(
      pg_get_viewdef('public.veterinarian_directory'::regclass, true))) = 0
  AND EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'get_veterinarian_directory'
      AND p.prosecdef
      AND p.provolatile = 's'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_get_function_result(p.oid) NOT ILIKE '%registration_number%'
      AND pg_get_function_result(p.oid) NOT ILIKE '%email%'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT EXISTS (
        SELECT 1
        FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
      )
  ),
  'farmer directory uses an invoker security-barrier view backed by an authenticated-only, limited owner-context function'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'veterinarian_directory'
      AND c.relkind = 'v'
      AND c.reloptions @> ARRAY['security_barrier=true']
  ),
  'approved-vet directory enforces a security barrier'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'veterinarian_relationship_profiles'
      AND c.relkind = 'v'
      AND c.reloptions @> ARRAY['security_invoker=true', 'security_barrier=true']
  )
  AND position('get_veterinarian_relationship_profiles' IN
      pg_get_viewdef('public.veterinarian_relationship_profiles'::regclass, true)) > 0
  AND EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'get_veterinarian_relationship_profiles'
      AND p.prosecdef
      AND p.provolatile = 's'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_get_function_result(p.oid) ILIKE '%user_id uuid, full_name text, phone text, photo_path text, county text%'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT EXISTS (
        SELECT 1
        FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
      )
      AND position('farm_memberships' IN pg_get_functiondef(p.oid)) > 0
      AND position('farm_veterinarians' IN pg_get_functiondef(p.oid)) > 0
      AND position('vet_service_requests' IN pg_get_functiondef(p.oid)) > 0
      AND position('auth.uid' IN pg_get_functiondef(p.oid)) > 0
      AND position('APPROVED' IN pg_get_functiondef(p.oid)) > 0
      AND position('ACCEPTED' IN pg_get_functiondef(p.oid)) > 0
      AND position('ACTIVE' IN pg_get_functiondef(p.oid)) > 0
  ),
  'linked-vet contacts are relationship-scoped by a restricted authenticated-only function behind an invoker security-barrier view'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'veterinarian_documents'
      AND policyname = 'vet_doc_select_own_or_admin'
      AND qual ILIKE '%is_platform_admin%'
  )
  AND EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'vet_documents_select'
      AND qual ILIKE '%is_platform_admin%'
  ),
  'every role authorised to review applications can read their documents'
);

SELECT * FROM finish();
ROLLBACK;
