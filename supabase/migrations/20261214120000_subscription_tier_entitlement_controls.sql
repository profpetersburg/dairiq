-- Harden organisation subscription plan changes and herd-size entitlements.
-- Existing animal records are never deleted or hidden when a plan is downgraded.

CREATE OR REPLACE FUNCTION public.check_animal_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_org_id uuid;
  v_limit integer;
  v_current_count integer;
  v_plan_name text;
BEGIN
  -- Sold and deceased animals remain in the farm's records but do not consume
  -- the active herd allowance.
  IF lower(coalesce(NEW.status, '')) IN ('sold', 'deceased') THEN
    RETURN NEW;
  END IF;

  SELECT f.org_id
    INTO v_org_id
    FROM public.farms f
    WHERE f.id = NEW.farm_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'This farm must be linked to an organisation with an active subscription before animals can be added.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT public.has_active_subscription(v_org_id) THEN
    RAISE EXCEPTION 'Your farm subscription is not active. Renew or activate a plan before adding animals.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT
    nullif(sp.entitlements #>> '{max_animals,limit}', '')::integer,
    sp.name
  INTO v_limit, v_plan_name
  FROM public.org_subscriptions os
  JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = v_org_id
  LIMIT 1;

  IF v_limit IS NULL THEN
    RAISE EXCEPTION 'Your subscription does not have a configured herd allowance. Please contact support.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_limit = -1 THEN
    RETURN NEW;
  END IF;

  -- The allowance belongs to the organisation, not an individual farm.
  -- Exclude the row being updated so a status/farm change is counted once.
  SELECT count(*)::integer
    INTO v_current_count
    FROM public.animals a
    JOIN public.farms f ON f.id = a.farm_id
    WHERE f.org_id = v_org_id
      AND lower(coalesce(a.status, '')) NOT IN ('sold', 'deceased')
      AND (TG_OP = 'INSERT' OR a.id <> NEW.id);

  IF v_current_count >= v_limit THEN
    RAISE EXCEPTION 'Herd limit reached: your % plan allows up to % active animals across your organisation. Upgrade your subscription or reduce the active herd to add another animal.',
      v_plan_name, v_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS enforce_animal_limit ON public.animals;
CREATE TRIGGER enforce_animal_limit
  BEFORE INSERT OR UPDATE OF farm_id, status
  ON public.animals
  FOR EACH ROW
  EXECUTE FUNCTION public.check_animal_limit();

REVOKE ALL ON FUNCTION public.check_animal_limit() FROM PUBLIC, anon, authenticated;

-- Return current organisation-wide herd usage and the next available tier.
-- The caller must already have access to the selected farm.
CREATE OR REPLACE FUNCTION public.get_farm_subscription_usage(p_farm_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_org_id uuid;
  v_plan_id uuid;
  v_plan_name text;
  v_limit integer;
  v_count integer;
  v_next_plan_id uuid;
  v_next_plan_name text;
BEGIN
  IF auth.uid() IS NULL
     OR (NOT public.user_has_farm_access(p_farm_id) AND NOT public.is_platform_admin()) THEN
    RAISE EXCEPTION 'You do not have access to this farm.'
      USING ERRCODE = '42501';
  END IF;

  SELECT f.org_id INTO v_org_id
  FROM public.farms f
  WHERE f.id = p_farm_id;

  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object('has_subscription', false);
  END IF;

  SELECT os.plan_id, sp.name,
         nullif(sp.entitlements #>> '{max_animals,limit}', '')::integer
  INTO v_plan_id, v_plan_name, v_limit
  FROM public.org_subscriptions os
  LEFT JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = v_org_id
  LIMIT 1;

  IF v_plan_id IS NULL THEN
    RETURN jsonb_build_object('has_subscription', false);
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM public.animals a
  JOIN public.farms f ON f.id = a.farm_id
  WHERE f.org_id = v_org_id
    AND lower(coalesce(a.status, '')) NOT IN ('sold', 'deceased');

  IF v_limit IS NOT NULL AND v_limit <> -1 THEN
    SELECT p.id, p.name
    INTO v_next_plan_id, v_next_plan_name
    FROM public.subscription_plans p
    WHERE p.is_active = true
      AND p.id <> v_plan_id
      AND (
        CASE
          WHEN nullif(p.entitlements #>> '{max_animals,limit}', '')::integer = -1 THEN 2147483647
          ELSE nullif(p.entitlements #>> '{max_animals,limit}', '')::integer
        END
      ) > v_limit
    ORDER BY
      CASE
        WHEN nullif(p.entitlements #>> '{max_animals,limit}', '')::integer = -1 THEN 2147483647
        ELSE nullif(p.entitlements #>> '{max_animals,limit}', '')::integer
      END
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'has_subscription', true,
    'plan_id', v_plan_id,
    'plan_name', v_plan_name,
    'max_animals', v_limit,
    'active_animals', v_count,
    'next_plan_id', v_next_plan_id,
    'next_plan_name', v_next_plan_name,
    'is_over_limit', v_limit IS NOT NULL AND v_limit <> -1 AND v_count > v_limit,
    'at_limit', v_limit IS NOT NULL AND v_limit <> -1 AND v_count >= v_limit
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_farm_subscription_usage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_farm_subscription_usage(uuid) TO authenticated;

-- Secure the existing downgrade scheduling RPC against search_path injection
-- and validate all inputs. Downgrades remain pending until the next successful
-- renewal payment activates the selected plan.
CREATE OR REPLACE FUNCTION public.schedule_plan_change(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_sub public.org_subscriptions%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_current_plan_name text;
  v_effective_at timestamptz;
BEGIN
  IF auth.uid() IS NULL OR (
    NOT EXISTS (
      SELECT 1 FROM public.org_memberships om
      WHERE om.org_id = p_org_id
        AND om.user_id = auth.uid()
        AND om.role = 'ORG_OWNER'
        AND om.status = 'ACTIVE'
    ) AND NOT public.is_platform_admin()
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the organisation owner can change the subscription plan.');
  END IF;

  IF lower(coalesce(p_billing_cycle, '')) NOT IN ('monthly', 'annual') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Select a valid billing cycle.');
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = p_plan_id AND is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  SELECT * INTO v_sub
  FROM public.org_subscriptions
  WHERE org_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'No subscription found for this organisation.');
  END IF;

  IF v_sub.plan_id = p_plan_id
     AND lower(coalesce(v_sub.billing_cycle, 'monthly')) = lower(p_billing_cycle) THEN
    RETURN jsonb_build_object('success', false, 'error', 'You are already on this plan and billing cycle.');
  END IF;

  SELECT sp.name INTO v_current_plan_name
  FROM public.subscription_plans sp
  WHERE sp.id = v_sub.plan_id;

  v_effective_at := coalesce(v_sub.paid_through_at, v_sub.renews_at);

  UPDATE public.org_subscriptions
  SET pending_plan_id = p_plan_id,
      pending_billing_cycle = lower(p_billing_cycle),
      pending_change_requested_at = now(),
      updated_at = now()
  WHERE org_id = p_org_id;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Plan change scheduled. The new plan takes effect after the next successful renewal payment.',
    'current_plan', v_current_plan_name,
    'new_plan', v_plan.name,
    'effective_date', v_effective_at,
    'pending_plan_id', p_plan_id,
    'pending_billing_cycle', lower(p_billing_cycle)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.schedule_plan_change(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schedule_plan_change(uuid, uuid, text) TO authenticated;

-- Retain the existing owner-only cancellation behaviour while pinning the
-- function's search_path.
CREATE OR REPLACE FUNCTION public.cancel_pending_plan_change(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF auth.uid() IS NULL OR (
    NOT EXISTS (
      SELECT 1 FROM public.org_memberships om
      WHERE om.org_id = p_org_id
        AND om.user_id = auth.uid()
        AND om.role = 'ORG_OWNER'
        AND om.status = 'ACTIVE'
    ) AND NOT public.is_platform_admin()
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the organisation owner can cancel a pending plan change.');
  END IF;

  UPDATE public.org_subscriptions
  SET pending_plan_id = NULL,
      pending_billing_cycle = NULL,
      pending_change_requested_at = NULL,
      updated_at = now()
  WHERE org_id = p_org_id
    AND pending_plan_id IS NOT NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'No pending plan change to cancel.');
  END IF;

  RETURN jsonb_build_object('success', true, 'message', 'Pending plan change cancelled.');
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_pending_plan_change(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_pending_plan_change(uuid) TO authenticated;
