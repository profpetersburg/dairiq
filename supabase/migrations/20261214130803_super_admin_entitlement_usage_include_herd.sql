-- Include active herd size in the Super Admin usage overview.
CREATE OR REPLACE FUNCTION public.get_platform_entitlement_usage(p_plan_id uuid DEFAULT NULL)
RETURNS TABLE (
  org_id uuid,
  organisation_name text,
  plan_id uuid,
  plan_name text,
  entitlement_key text,
  display_name text,
  used bigint,
  configured_limit bigint,
  unit text,
  reset_period text,
  period_start timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin access is required.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    os.org_id,
    o.name::text,
    sp.id,
    sp.name::text,
    u.entitlement_key,
    COALESCE(d.display_name, replace(u.entitlement_key, '_', ' '))::text,
    u.usage_count,
    NULLIF(ent.value->>'limit', '')::bigint,
    COALESCE(NULLIF(ent.value->>'unit', ''), d.unit, '')::text,
    upper(COALESCE(ent.value->>'period', 'MONTH'))::text,
    u.period_start
  FROM public.org_subscriptions os
  JOIN public.organisations o ON o.id = os.org_id
  JOIN public.subscription_plans sp ON sp.id = os.plan_id
  CROSS JOIN LATERAL jsonb_each(COALESCE(sp.entitlements, '{}'::jsonb)) ent
  JOIN public.org_entitlement_usage u
    ON u.org_id = os.org_id
   AND u.entitlement_key = ent.key
  LEFT JOIN public.subscription_entitlement_definitions d
    ON d.entitlement_key = ent.key
  WHERE upper(os.status) IN ('ACTIVE', 'TRIAL')
    AND (p_plan_id IS NULL OR sp.id = p_plan_id)
    AND ent.key <> 'max_animals'
    AND COALESCE((ent.value->>'enabled')::boolean, false)
    AND u.period_start = CASE upper(COALESCE(ent.value->>'period', 'MONTH'))
      WHEN 'DAY' THEN date_trunc('day', now())
      WHEN 'YEAR' THEN date_trunc('year', now())
      WHEN 'LIFETIME' THEN timestamptz '2000-01-01 00:00:00+00'
      ELSE date_trunc('month', now())
    END
  ORDER BY o.name, sp.name, u.entitlement_key;

  RETURN QUERY
  SELECT
    os.org_id,
    o.name::text,
    sp.id,
    sp.name::text,
    'max_animals'::text,
    COALESCE(d.display_name, 'Active animals')::text,
    count(DISTINCT a.id)::bigint,
    NULLIF(ent.value->>'limit', '')::bigint,
    COALESCE(NULLIF(ent.value->>'unit', ''), d.unit, 'animals')::text,
    'ONGOING'::text,
    timestamptz '2000-01-01 00:00:00+00'
  FROM public.org_subscriptions os
  JOIN public.organisations o ON o.id = os.org_id
  JOIN public.subscription_plans sp ON sp.id = os.plan_id
  CROSS JOIN LATERAL jsonb_each(COALESCE(sp.entitlements, '{}'::jsonb)) ent
  LEFT JOIN public.subscription_entitlement_definitions d
    ON d.entitlement_key = ent.key
  LEFT JOIN public.farms f ON f.org_id = os.org_id
  LEFT JOIN public.animals a
    ON a.farm_id = f.id
   AND lower(coalesce(a.status, '')) NOT IN ('sold', 'deceased')
  WHERE upper(os.status) IN ('ACTIVE', 'TRIAL')
    AND (p_plan_id IS NULL OR sp.id = p_plan_id)
    AND ent.key = 'max_animals'
    AND COALESCE((ent.value->>'enabled')::boolean, false)
  GROUP BY os.org_id, o.name, sp.id, sp.name,
           ent.value->>'limit', ent.value->>'unit', d.display_name, d.unit;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_platform_entitlement_usage(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_platform_entitlement_usage(uuid) TO authenticated;
