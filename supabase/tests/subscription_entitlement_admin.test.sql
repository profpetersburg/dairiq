-- Super Admin subscription entitlement catalogue and usage RPC security tests.
BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(9);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.subscription_entitlement_definitions'::regclass),
  'entitlement catalogue has row level security enabled'
);
SELECT is(
  (SELECT count(*)::integer FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'subscription_entitlement_definitions'),
  3,
  'catalogue has explicit read, insert and update policies'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.subscription_entitlement_definitions', 'SELECT'),
  'anonymous users cannot read entitlement definitions'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.subscription_entitlement_definitions', 'DELETE'),
  'catalogue definitions cannot be deleted through the authenticated API'
);
SELECT is(
  (SELECT count(*)::integer FROM public.subscription_entitlement_definitions
   WHERE entitlement_key IN ('max_animals', 'ai_assistant', 'advanced_reports', 'multi_farm')),
  4,
  'existing plan entitlements are represented in the catalogue'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.get_plan_entitlement_impact(uuid,jsonb)', 'EXECUTE'),
  'anonymous users cannot execute the plan impact preview'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.get_plan_entitlement_impact(uuid,jsonb)', 'EXECUTE'),
  'authenticated role can call the Super Admin-guarded plan impact preview'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.get_platform_entitlement_usage(uuid)', 'EXECUTE'),
  'anonymous users cannot execute the usage overview'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.get_platform_entitlement_usage(uuid)', 'EXECUTE'),
  'authenticated role can call the Super Admin-guarded usage overview'
);

SELECT * FROM finish();
ROLLBACK;
