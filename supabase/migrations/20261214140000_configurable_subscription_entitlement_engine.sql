-- Generic, plan-driven entitlement evaluation and metered usage.
-- Plan definitions remain in subscription_plans.entitlements; this migration
-- adds shared server-side evaluation and atomic quota consumption.

CREATE TABLE IF NOT EXISTS public.org_entitlement_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  entitlement_key text NOT NULL,
  period_start timestamptz NOT NULL,
  usage_count bigint NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT org_entitlement_usage_period_key UNIQUE (org_id, entitlement_key, period_start)
);

ALTER TABLE public.org_entitlement_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.org_entitlement_usage FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_org_entitlement_usage_org_key
  ON public.org_entitlement_usage (org_id, entitlement_key, period_start DESC);

CREATE OR REPLACE FUNCTION public.get_org_subscription_entitlements(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_plan_id uuid;
  v_plan_name text;
  v_entitlements jsonb;
  v_status text;
  v_has_access boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.org_memberships om
      WHERE om.org_id = p_org_id
        AND om.user_id = auth.uid()
        AND om.status = 'ACTIVE'
    )
    OR EXISTS (
      SELECT 1 FROM public.farms f
      WHERE f.org_id = p_org_id
        AND public.user_has_farm_access(f.id)
    )
  ) THEN
    RAISE EXCEPTION 'You do not have access to this organisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT os.plan_id, os.status, sp.name, COALESCE(sp.entitlements, '{}'::jsonb)
    INTO v_plan_id, v_status, v_plan_name, v_entitlements
  FROM public.org_subscriptions os
  LEFT JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = p_org_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'has_subscription', false,
      'has_access', false,
      'status', 'NONE',
      'entitlements', '{}'::jsonb
    );
  END IF;

  v_has_access := public.has_active_subscription(p_org_id);

  RETURN jsonb_build_object(
    'has_subscription', true,
    'has_access', v_has_access,
    'status', v_status,
    'plan_id', v_plan_id,
    'plan_name', v_plan_name,
    'entitlements', CASE WHEN v_has_access THEN v_entitlements ELSE '{}'::jsonb END
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.evaluate_org_entitlement(
  p_org_id uuid,
  p_entitlement_key text,
  p_current_usage bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_entitlements jsonb;
  v_entitlement jsonb;
  v_has_access boolean;
  v_limit bigint;
  v_enabled boolean;
  v_used bigint;
  v_period text;
  v_key text;
BEGIN
  v_key := lower(trim(coalesce(p_entitlement_key, '')));
  IF v_key = '' OR v_key !~ '^[a-z][a-z0-9_]{0,79}$' THEN
    RAISE EXCEPTION 'A valid entitlement key is required.';
  END IF;

  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.org_memberships om
      WHERE om.org_id = p_org_id
        AND om.user_id = auth.uid()
        AND om.status = 'ACTIVE'
    )
    OR EXISTS (
      SELECT 1 FROM public.farms f
      WHERE f.org_id = p_org_id
        AND public.user_has_farm_access(f.id)
    )
  ) THEN
    RAISE EXCEPTION 'You do not have access to this organisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT sp.entitlements, public.has_active_subscription(p_org_id)
    INTO v_entitlements, v_has_access
  FROM public.org_subscriptions os
  JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = p_org_id
  LIMIT 1;

  IF NOT FOUND OR NOT v_has_access THEN
    RETURN jsonb_build_object(
      'allowed', false, 'enabled', false, 'limit', 0,
      'used', COALESCE(p_current_usage, 0),
      'reason', 'An active subscription is required.'
    );
  END IF;

  v_entitlement := v_entitlements -> v_key;
  v_enabled := COALESCE((v_entitlement ->> 'enabled')::boolean, false);
  v_limit := NULLIF(v_entitlement ->> 'limit', '')::bigint;
  v_period := upper(COALESCE(v_entitlement ->> 'period', 'MONTH'));
  v_used := COALESCE(p_current_usage, 0);

  IF NOT v_enabled THEN
    RETURN jsonb_build_object(
      'allowed', false, 'enabled', false, 'limit', COALESCE(v_limit, 0),
      'used', v_used, 'period', v_period,
      'reason', 'This feature is not included in your current plan.'
    );
  END IF;

  IF v_limit IS NULL OR v_limit = -1 THEN
    RETURN jsonb_build_object(
      'allowed', true, 'enabled', true, 'unlimited', true,
      'limit', -1, 'used', v_used, 'period', v_period,
      'reason', NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', p_current_usage IS NULL OR v_used < v_limit,
    'enabled', true,
    'limit', v_limit,
    'used', v_used,
    'remaining', GREATEST(v_limit - v_used, 0),
    'period', v_period,
    'usage_required', p_current_usage IS NULL,
    'reason', CASE WHEN p_current_usage IS NOT NULL AND v_used >= v_limit
      THEN 'Your plan limit has been reached. Upgrade your plan to continue.'
      ELSE NULL END
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.consume_org_entitlement(
  p_org_id uuid,
  p_entitlement_key text,
  p_units integer DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_entitlements jsonb;
  v_entitlement jsonb;
  v_limit bigint;
  v_enabled boolean;
  v_period text;
  v_period_start timestamptz;
  v_usage bigint;
  v_key text;
BEGIN
  v_key := lower(trim(coalesce(p_entitlement_key, '')));
  IF v_key = '' OR v_key !~ '^[a-z][a-z0-9_]{0,79}$'
     OR p_units IS NULL OR p_units < 1 OR p_units > 1000000 THEN
    RAISE EXCEPTION 'A valid entitlement key and positive usage amount are required.';
  END IF;

  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.org_memberships om
      WHERE om.org_id = p_org_id
        AND om.user_id = auth.uid()
        AND om.status = 'ACTIVE'
    )
    OR EXISTS (
      SELECT 1 FROM public.farms f
      WHERE f.org_id = p_org_id
        AND public.user_has_farm_access(f.id)
    )
  ) THEN
    RAISE EXCEPTION 'You do not have access to this organisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT sp.entitlements
    INTO v_entitlements
  FROM public.org_subscriptions os
  JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = p_org_id
    AND public.has_active_subscription(p_org_id)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'used', 0, 'reason', 'An active subscription is required.');
  END IF;

  v_entitlement := v_entitlements -> v_key;
  v_enabled := COALESCE((v_entitlement ->> 'enabled')::boolean, false);
  v_limit := NULLIF(v_entitlement ->> 'limit', '')::bigint;
  v_period := upper(COALESCE(v_entitlement ->> 'period', 'MONTH'));

  IF NOT v_enabled THEN
    RETURN jsonb_build_object('allowed', false, 'used', 0, 'reason', 'This feature is not included in your current plan.');
  END IF;

  IF v_limit IS NULL OR v_limit = -1 THEN
    RETURN jsonb_build_object('allowed', true, 'unlimited', true, 'limit', -1, 'used', NULL, 'remaining', NULL);
  END IF;

  IF v_limit < 0 THEN
    RETURN jsonb_build_object('allowed', false, 'used', 0, 'reason', 'The configured entitlement limit is invalid.');
  END IF;

  IF p_units > v_limit THEN
    RETURN jsonb_build_object('allowed', false, 'limit', v_limit, 'used', 0, 'remaining', 0, 'period', v_period,
      'reason', 'Your plan limit has been reached. Upgrade your plan to continue.');
  END IF;

  v_period_start := CASE v_period
    WHEN 'DAY' THEN date_trunc('day', now())
    WHEN 'YEAR' THEN date_trunc('year', now())
    WHEN 'LIFETIME' THEN timestamptz '2000-01-01 00:00:00+00'
    ELSE date_trunc('month', now())
  END;

  INSERT INTO public.org_entitlement_usage AS current_usage (
    org_id, entitlement_key, period_start, usage_count, updated_at
  )
  VALUES (p_org_id, v_key, v_period_start, p_units, now())
  ON CONFLICT (org_id, entitlement_key, period_start)
  DO UPDATE SET
    usage_count = current_usage.usage_count + EXCLUDED.usage_count,
    updated_at = now()
  WHERE current_usage.usage_count + EXCLUDED.usage_count <= v_limit
  RETURNING usage_count INTO v_usage;

  IF NOT FOUND THEN
    SELECT usage_count INTO v_usage
    FROM public.org_entitlement_usage
    WHERE org_id = p_org_id
      AND entitlement_key = v_key
      AND period_start = v_period_start;

    RETURN jsonb_build_object(
      'allowed', false, 'limit', v_limit,
      'used', COALESCE(v_usage, 0), 'remaining', 0,
      'period', v_period,
      'reason', 'Your plan limit has been reached. Upgrade your plan to continue.'
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', true, 'limit', v_limit, 'used', v_usage,
    'remaining', GREATEST(v_limit - v_usage, 0),
    'period', v_period
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_org_subscription_entitlements(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evaluate_org_entitlement(uuid, text, bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.consume_org_entitlement(uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_org_subscription_entitlements(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_org_entitlement(uuid, text, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.consume_org_entitlement(uuid, text, integer) TO authenticated;
