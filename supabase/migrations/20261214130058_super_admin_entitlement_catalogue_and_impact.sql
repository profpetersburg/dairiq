-- Super Admin entitlement catalogue and plan impact preview.
CREATE TABLE IF NOT EXISTS public.subscription_entitlement_definitions (
  entitlement_key text PRIMARY KEY
    CHECK (entitlement_key ~ '^[a-z][a-z0-9_]{0,79}$'),
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 2 AND 100),
  description text NOT NULL DEFAULT '',
  entitlement_type text NOT NULL DEFAULT 'QUOTA'
    CHECK (entitlement_type IN ('BOOLEAN', 'QUOTA', 'LIMIT')),
  unit text NOT NULL DEFAULT '',
  default_period text NOT NULL DEFAULT 'MONTH'
    CHECK (default_period IN ('DAY', 'MONTH', 'YEAR', 'LIFETIME')),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.subscription_entitlement_definitions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_entitlement_definitions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.subscription_entitlement_definitions TO authenticated;

DROP POLICY IF EXISTS subscription_entitlement_definitions_read ON public.subscription_entitlement_definitions;
CREATE POLICY subscription_entitlement_definitions_read
  ON public.subscription_entitlement_definitions FOR SELECT TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS subscription_entitlement_definitions_insert ON public.subscription_entitlement_definitions;
CREATE POLICY subscription_entitlement_definitions_insert
  ON public.subscription_entitlement_definitions FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() AND created_by = auth.uid());

DROP POLICY IF EXISTS subscription_entitlement_definitions_update ON public.subscription_entitlement_definitions;
CREATE POLICY subscription_entitlement_definitions_update
  ON public.subscription_entitlement_definitions FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

INSERT INTO public.subscription_entitlement_definitions
  (entitlement_key, display_name, description, entitlement_type, unit, default_period)
VALUES
  ('max_animals', 'Active animals', 'Maximum number of active animals across the organisation.', 'LIMIT', 'animals', 'LIFETIME'),
  ('ai_assistant', 'AI assistant requests', 'Number of AI assistant requests available in each reset period.', 'QUOTA', 'requests', 'MONTH'),
  ('advanced_reports', 'Advanced reports', 'Access to advanced reporting and analytics.', 'BOOLEAN', 'reports', 'LIFETIME'),
  ('multi_farm', 'Multiple farms', 'Access to multiple farms within one organisation.', 'BOOLEAN', 'farms', 'LIFETIME')
ON CONFLICT (entitlement_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.get_plan_entitlement_impact(
  p_plan_id uuid,
  p_entitlements jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_org_count integer := 0;
  v_affected_org_count integer := 0;
  v_by_key jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin access is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_plan_id IS NULL OR jsonb_typeof(COALESCE(p_entitlements, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'A plan and valid entitlement configuration are required.';
  END IF;

  SELECT count(*)::integer INTO v_org_count
  FROM public.org_subscriptions os
  WHERE os.plan_id = p_plan_id
    AND upper(os.status) IN ('ACTIVE', 'TRIAL');

  WITH proposed AS (
    SELECT key AS entitlement_key,
           COALESCE((value->>'enabled')::boolean, false) AS enabled,
           NULLIF(value->>'limit', '')::bigint AS configured_limit,
           upper(COALESCE(value->>'period', 'MONTH')) AS reset_period
    FROM jsonb_each(COALESCE(p_entitlements, '{}'::jsonb))
  ),
  usage_impacts AS (
    SELECT p.entitlement_key, u.org_id
    FROM proposed p
    JOIN public.org_entitlement_usage u
      ON u.entitlement_key = p.entitlement_key
     AND u.period_start = CASE p.reset_period
       WHEN 'DAY' THEN date_trunc('day', now())
       WHEN 'YEAR' THEN date_trunc('year', now())
       WHEN 'LIFETIME' THEN timestamptz '2000-01-01 00:00:00+00'
       ELSE date_trunc('month', now())
     END
    JOIN public.org_subscriptions os ON os.org_id = u.org_id AND os.plan_id = p_plan_id
    WHERE p.enabled
      AND p.configured_limit IS NOT NULL
      AND p.configured_limit >= 0
      AND u.usage_count > p.configured_limit
      AND upper(os.status) IN ('ACTIVE', 'TRIAL')
  ),
  animal_impacts AS (
    SELECT 'max_animals'::text AS entitlement_key, f.org_id
    FROM proposed p
    JOIN public.org_subscriptions os ON os.plan_id = p_plan_id
    JOIN public.farms f ON f.org_id = os.org_id
    JOIN public.animals a ON a.farm_id = f.id
    WHERE p.entitlement_key = 'max_animals'
      AND p.enabled
      AND p.configured_limit IS NOT NULL
      AND p.configured_limit >= 0
      AND upper(os.status) IN ('ACTIVE', 'TRIAL')
      AND lower(coalesce(a.status, '')) NOT IN ('sold', 'deceased')
    GROUP BY f.org_id, p.configured_limit
    HAVING count(*) > p.configured_limit
  ),
  all_impacts AS (
    SELECT entitlement_key, org_id FROM usage_impacts
    UNION
    SELECT entitlement_key, org_id FROM animal_impacts
  )
  SELECT
    COALESCE((SELECT jsonb_object_agg(entitlement_key, impacted_count)
      FROM (SELECT entitlement_key, count(DISTINCT org_id)::integer AS impacted_count
            FROM all_impacts GROUP BY entitlement_key) counts), '{}'::jsonb),
    COALESCE((SELECT count(DISTINCT org_id)::integer FROM all_impacts), 0)
  INTO v_by_key, v_affected_org_count;

  RETURN jsonb_build_object(
    'active_subscribers', v_org_count,
    'affected_organisations', v_affected_org_count,
    'affected_by_entitlement', v_by_key,
    'preview_scope', 'Current active-period quota usage and active animal counts. Other feature-specific usage is included only after that module records usage through the shared entitlement engine.'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_plan_entitlement_impact(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_plan_entitlement_impact(uuid, jsonb) TO authenticated;
