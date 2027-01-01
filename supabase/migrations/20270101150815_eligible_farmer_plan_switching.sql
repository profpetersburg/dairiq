-- Farmer plan eligibility is based on the entire organisation's active herd.
-- Keep legacy aliases for compatibility, but use one validated canonical key.
UPDATE public.subscription_plans
SET entitlements = jsonb_set(entitlements, '{max_animals}', entitlements->'animals', true)
WHERE NOT (entitlements ? 'max_animals')
  AND jsonb_typeof(entitlements->'animals') = 'object';

CREATE OR REPLACE FUNCTION public.subscription_herd_limit(p_entitlements jsonb)
RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE v_config jsonb; v_limit text;
BEGIN
  v_config := COALESCE(p_entitlements->'max_animals', p_entitlements->'animals');
  IF v_config IS NULL OR jsonb_typeof(v_config) <> 'object'
     OR v_config->>'enabled' IS DISTINCT FROM 'true' THEN RETURN NULL; END IF;
  v_limit := v_config->>'limit';
  IF v_limit IS NULL OR v_limit !~ '^(-1|[0-9]{1,9})$' THEN RETURN NULL; END IF;
  RETURN v_limit::integer;
END;
$$;
REVOKE ALL ON FUNCTION public.subscription_herd_limit(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.subscription_plan_decision(p_org_id uuid,p_plan_id uuid,p_billing_cycle text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path = '' AS $$
DECLARE
  v_target public.subscription_plans%ROWTYPE;
  v_current public.subscription_plans%ROWTYPE;
  v_sub public.org_subscriptions%ROWTYPE;
  v_count integer; v_limit integer; v_old_limit integer;
  v_action text := 'activate';
  v_cycle text := lower(coalesce(p_billing_cycle,''));
BEGIN
  IF v_cycle NOT IN ('monthly','annual') THEN
    RETURN jsonb_build_object('eligible',false,'error','Select a valid billing cycle.');
  END IF;
  SELECT * INTO v_target FROM public.subscription_plans WHERE id=p_plan_id AND is_active;
  IF NOT FOUND THEN RETURN jsonb_build_object('eligible',false,'error','Selected plan is not available.'); END IF;
  IF v_target.monthly_price IS NULL OR v_target.annual_price IS NULL OR v_target.monthly_price<0 OR v_target.annual_price<0 THEN
    RETURN jsonb_build_object('eligible',false,'error','Plan pricing needs attention. Please contact support.');
  END IF;
  v_limit := public.subscription_herd_limit(v_target.entitlements);
  SELECT count(*)::integer INTO v_count FROM public.animals a JOIN public.farms f ON f.id=a.farm_id
    WHERE f.org_id=p_org_id AND lower(coalesce(a.status,'')) NOT IN ('sold','deceased');
  IF v_limit IS NULL THEN RETURN jsonb_build_object('eligible',false,'active_animals',v_count,'max_animals',null,'error','Plan herd allowance is not configured. Please contact support.'); END IF;
  IF v_limit <> -1 AND v_count > v_limit THEN
    RETURN jsonb_build_object('eligible',false,'active_animals',v_count,'max_animals',v_limit,
      'error',format('Your organisation has %s active animals. This plan allows %s. Choose a plan that covers your herd.',v_count,v_limit));
  END IF;
  SELECT * INTO v_sub FROM public.org_subscriptions WHERE org_id=p_org_id;
  IF FOUND AND v_sub.plan_id IS DISTINCT FROM p_plan_id AND v_sub.status IN ('ACTIVE','CANCELLED')
     AND v_sub.paid_through_at > now() THEN
    SELECT * INTO v_current FROM public.subscription_plans WHERE id=v_sub.plan_id;
    IF FOUND AND (v_current.monthly_price>0 OR v_current.annual_price>0) THEN
      v_old_limit:=public.subscription_herd_limit(v_current.entitlements);
      IF v_old_limit IS NULL THEN RETURN jsonb_build_object('eligible',false,'active_animals',v_count,'max_animals',v_limit,'error','Current plan herd allowance needs attention. Please contact support.'); END IF;
      IF (v_limit <> -1 AND (v_old_limit=-1 OR v_limit<v_old_limit))
         OR (v_limit=v_old_limit AND
              CASE WHEN v_cycle='annual' THEN v_target.annual_price/12 ELSE v_target.monthly_price END <
              CASE WHEN v_sub.billing_cycle='annual' THEN v_current.annual_price/12 ELSE v_current.monthly_price END)
         OR (v_target.monthly_price=0 AND v_target.annual_price=0) THEN
        v_action:='schedule';
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('eligible',true,'action',v_action,'active_animals',v_count,'max_animals',v_limit);
END;
$$;
REVOKE ALL ON FUNCTION public.subscription_plan_decision(uuid,uuid,text) FROM PUBLIC, anon, authenticated;

-- Caller's own org only; service activation functions use the internal decision.
CREATE OR REPLACE FUNCTION public.subscription_plan_eligibility(p_org_id uuid,p_plan_id uuid,p_billing_cycle text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_org_manager(p_org_id) THEN
    RETURN jsonb_build_object('eligible',false,'error','Only an organisation owner or admin can change the plan.');
  END IF;
  RETURN public.subscription_plan_decision(p_org_id,p_plan_id,p_billing_cycle);
END;
$$;
REVOKE ALL ON FUNCTION public.subscription_plan_eligibility(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.subscription_plan_eligibility(uuid,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.activate_subscription(p_org_id uuid, p_plan_id uuid, p_billing_cycle text, p_payment_method text, p_amount numeric, p_currency text DEFAULT 'KES'::text, p_provider_ref text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_renews_at timestamptz;
  v_actual_amount numeric;
  v_is_free boolean;
  v_decision jsonb;
BEGIN
  IF NOT public.is_org_manager(p_org_id) AND NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only an organisation owner or admin can activate a plan.');
  END IF;

  PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = p_plan_id AND is_active = true FOR SHARE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  v_is_free := v_plan.monthly_price = 0 AND v_plan.annual_price = 0;

  IF v_is_free IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paid plans must be activated through checkout.');
  END IF;

  -- Plan changes and herd additions use the same organisation lock.
  v_decision := public.subscription_plan_decision(p_org_id,p_plan_id,p_billing_cycle);
  IF v_decision->>'eligible' IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('success',false,'error',v_decision->>'error');
  END IF;
  IF v_decision->>'action' = 'schedule' THEN
    RETURN jsonb_build_object('success',false,'error','Schedule this downgrade for the end of your paid period.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.payments WHERE org_id=p_org_id AND provider<>'free'
      AND status IN ('PENDING','PROCESSING') AND failure_reason LIKE 'RECONCILIATION_REQUIRED:%') THEN
    RETURN jsonb_build_object('success',false,'error','A previous payment needs reconciliation. Please contact support before changing plan.');
  END IF;
  -- Free checkout must never masquerade as another payment provider.
  p_payment_method := 'free';
  p_currency := v_plan.currency;
  p_provider_ref := NULL;
  p_billing_cycle := lower(p_billing_cycle);

  v_actual_amount := 0;
  SELECT greatest(now(),coalesce(paid_through_at,now())) INTO v_renews_at FROM public.org_subscriptions WHERE org_id=p_org_id AND plan_id=p_plan_id AND status IN ('ACTIVE','CANCELLED');
  v_renews_at := coalesce(v_renews_at,now()) + CASE WHEN p_billing_cycle='annual' THEN interval '1 year' ELSE interval '1 month' END;

  INSERT INTO public.org_subscriptions (
    org_id, plan_id, status, billing_cycle, started_at, renews_at,
    paid_through_at, payment_method, cancelled_at, trial_ends_at,
    grace_period_ends_at, access_restricted_at, updated_at
  )
  VALUES (
    p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), v_renews_at,
    v_renews_at, p_payment_method, NULL, NULL, NULL, NULL, now()
  )
  ON CONFLICT (org_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'ACTIVE',
    billing_cycle = EXCLUDED.billing_cycle,
    renews_at = EXCLUDED.renews_at,
    paid_through_at = EXCLUDED.paid_through_at,
    payment_method = EXCLUDED.payment_method,
    cancelled_at = NULL,
    trial_ends_at = NULL,
    grace_period_ends_at = NULL,
    access_restricted_at = NULL,
    pending_plan_id = NULL,
    pending_billing_cycle = NULL,
    pending_change_requested_at = NULL,
    last_notification_type = NULL,
    last_notification_at = NULL,
    updated_at = now()
  RETURNING * INTO v_sub;

  INSERT INTO public.payments (
    org_id, subscription_id, amount, currency, payment_method, provider,
    provider_ref, status, billing_cycle, plan_id, completed_at
  )
  VALUES (
    p_org_id, v_sub.id, v_actual_amount, p_currency, p_payment_method,
    COALESCE(p_payment_method, 'free'), p_provider_ref, 'COMPLETED',
    p_billing_cycle, p_plan_id, now()
  );

  RETURN jsonb_build_object(
    'success', true,
    'subscription_id', v_sub.id,
    'renews_at', v_renews_at,
    'paid_through_at', v_renews_at
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.schedule_plan_change(p_org_id uuid, p_plan_id uuid, p_billing_cycle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sub public.org_subscriptions%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_current_plan_name text;
  v_effective_at timestamptz;
  v_decision jsonb;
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

  PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
  v_decision := public.subscription_plan_decision(p_org_id,p_plan_id,p_billing_cycle);
  IF v_decision->>'eligible' IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('success',false,'error',v_decision->>'error');
  END IF;
  IF v_decision->>'action' IS DISTINCT FROM 'schedule' THEN
    RETURN jsonb_build_object('success',false,'error','This plan can be activated or renewed now; no downgrade schedule is needed.');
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
$function$
;

CREATE OR REPLACE FUNCTION public.activate_paystack_subscription(p_org_id uuid, p_plan_id uuid, p_billing_cycle text, p_payment_id uuid, p_paystack_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_sub public.org_subscriptions%ROWTYPE;
  v_new_renews_at timestamptz;
  v_cycle_interval interval;
  v_cycle text;
  v_was_restricted boolean := false;
  v_org_owner_id uuid;
  v_rows integer;
  v_decision jsonb;
BEGIN
  v_cycle := lower(coalesce(nullif(trim(p_billing_cycle), ''), 'monthly'));
  IF v_cycle NOT IN ('monthly', 'annual') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid billing cycle.');
  END IF;
  IF p_org_id IS NULL OR p_plan_id IS NULL OR p_payment_id IS NULL
     OR nullif(trim(p_paystack_reference), '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Missing payment verification details.');
  END IF;

  PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Payment record not found.');
  END IF;

  -- A replay of the same completed payment must never extend access again.
  IF v_payment.status = 'COMPLETED' THEN
    IF v_payment.provider = 'paystack'
       AND v_payment.paystack_reference = p_paystack_reference
       AND v_payment.org_id = p_org_id
       AND v_payment.plan_id = p_plan_id THEN
      RETURN jsonb_build_object('success', true, 'already_processed', true,
        'subscription_id', v_payment.subscription_id);
    END IF;
    RETURN jsonb_build_object('success', false, 'error', 'Completed payment does not match this request.');
  END IF;

  IF (v_payment.status NOT IN ('PENDING','PROCESSING') AND NOT (v_payment.status='FAILED' AND coalesce(v_payment.failure_reason,'') LIKE 'PAYSTACK_CONFIRMED_TERMINAL:%'))
     OR v_payment.provider IS DISTINCT FROM 'paystack'
     OR v_payment.paystack_reference IS DISTINCT FROM p_paystack_reference
     OR v_payment.org_id IS DISTINCT FROM p_org_id
     OR v_payment.plan_id IS DISTINCT FROM p_plan_id
     OR coalesce(lower(v_payment.billing_cycle), 'monthly') <> v_cycle THEN
    RETURN jsonb_build_object('success', false, 'error', 'Payment record does not match the verified Paystack transaction.');
  END IF;

  IF v_payment.status='FAILED' AND EXISTS (
    SELECT 1 FROM public.payments p WHERE p.org_id=p_org_id AND p.id<>v_payment.id
      AND p.provider='mpesa' AND p.status='COMPLETED' AND p.created_at>=v_payment.updated_at
  ) THEN
    UPDATE public.payments SET failure_reason='RECONCILIATION_REQUIRED: late Paystack success after a subsequent M-Pesa payment' WHERE id=v_payment.id;
    RETURN jsonb_build_object('success',false,'error','Late payment requires reconciliation');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.provider = 'paystack'
      AND p.paystack_reference = p_paystack_reference
      AND p.id <> p_payment_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'This Paystack reference is already assigned to another payment.');
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = p_plan_id AND is_active = true FOR SHARE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;


  v_decision := public.subscription_plan_decision(p_org_id,p_plan_id,v_cycle);
  IF v_decision->>'eligible' IS DISTINCT FROM 'true' OR v_decision->>'action'='schedule' THEN
    UPDATE public.payments SET status='PROCESSING',failure_reason='RECONCILIATION_REQUIRED: verified payment; '||coalesce(v_decision->>'error','plan change must wait until paid period ends'),updated_at=now() WHERE id=p_payment_id;
    RETURN jsonb_build_object('success',false,'reconciliation_required',true,'error','Payment received but plan activation requires review. Do not pay again.');
  END IF;
  v_cycle_interval := CASE WHEN v_cycle = 'annual'
    THEN interval '1 year' ELSE interval '1 month' END;

  SELECT * INTO v_sub
  FROM public.org_subscriptions
  WHERE org_id = p_org_id
  FOR UPDATE;

  IF FOUND THEN
    v_was_restricted := (v_sub.status = 'EXPIRED' OR v_sub.access_restricted_at IS NOT NULL);
    IF v_sub.status = 'ACTIVE' AND v_sub.renews_at IS NOT NULL AND v_sub.renews_at > now() THEN
      v_new_renews_at := v_sub.renews_at + v_cycle_interval;
    ELSE
      v_new_renews_at := now() + v_cycle_interval;
    END IF;
  ELSE
    v_new_renews_at := now() + v_cycle_interval;
  END IF;

  INSERT INTO public.org_subscriptions (
    org_id, plan_id, status, billing_cycle, started_at, renews_at,
    paid_through_at, payment_method, cancelled_at, trial_ends_at,
    grace_period_ends_at, access_restricted_at, updated_at
  )
  VALUES (
    p_org_id, p_plan_id, 'ACTIVE', v_cycle, now(), v_new_renews_at,
    v_new_renews_at, 'card', NULL, NULL, NULL, NULL, now()
  )
  ON CONFLICT (org_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'ACTIVE',
    billing_cycle = EXCLUDED.billing_cycle,
    renews_at = EXCLUDED.renews_at,
    paid_through_at = EXCLUDED.paid_through_at,
    payment_method = 'card',
    cancelled_at = NULL,
    trial_ends_at = NULL,
    grace_period_ends_at = NULL,
    access_restricted_at = NULL,
    pending_plan_id = NULL,
    pending_billing_cycle = NULL,
    pending_change_requested_at = NULL,
    last_notification_type = NULL,
    last_notification_at = NULL,
    updated_at = now()
  RETURNING * INTO v_sub;

  UPDATE public.payments
  SET subscription_id = v_sub.id,
      status = 'COMPLETED',
      failure_reason = NULL,
      completed_at = now(),
      updated_at = now()
  WHERE id = p_payment_id
    AND (status IN ('PENDING','PROCESSING') OR (status='FAILED' AND coalesce(failure_reason,'') LIKE 'PAYSTACK_CONFIRMED_TERMINAL:%'))
    AND provider = 'paystack'
    AND paystack_reference = p_paystack_reference;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Payment state changed while activating subscription';
  END IF;

  IF v_was_restricted THEN
    SELECT o.owner_user_id INTO v_org_owner_id
    FROM public.organisations o
    WHERE o.id = p_org_id;

    PERFORM public.enqueue_subscription_notification(
      p_org_id, v_org_owner_id, 'reactivated', 'IN_APP',
      'Your DairiQ subscription is active again',
      'Your DairiQ subscription is active again. You can now access your farm management features.',
      p_org_id::text || ':reactivated:IN_APP'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'already_processed', false,
    'subscription_id', v_sub.id,
    'renews_at', v_new_renews_at,
    'paid_through_at', v_new_renews_at
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.check_animal_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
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
      USING ERRCODE = '42501';
  END IF;

  -- Serialize with checkout activation; the count includes all farms.
  PERFORM 1 FROM public.organisations WHERE id=v_org_id FOR UPDATE;
  IF NOT public.has_active_subscription(v_org_id) THEN
    RAISE EXCEPTION 'Your farm subscription is not active. Renew or activate a plan before adding animals.'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    public.subscription_herd_limit(sp.entitlements),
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
$function$
;

CREATE OR REPLACE FUNCTION public.get_farm_subscription_usage(p_farm_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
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
         public.subscription_herd_limit(sp.entitlements)
  INTO v_plan_id, v_plan_name, v_limit
  FROM public.org_subscriptions os
  LEFT JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = v_org_id
  LIMIT 1;

  SELECT count(*)::integer INTO v_count
  FROM public.animals a
  JOIN public.farms f ON f.id = a.farm_id
  WHERE f.org_id = v_org_id
    AND lower(coalesce(a.status, '')) NOT IN ('sold', 'deceased');

  IF v_plan_id IS NULL THEN
    RETURN jsonb_build_object('has_subscription',false,'active_animals',v_count);
  END IF;
  IF v_limit IS NOT NULL AND v_limit <> -1 THEN
    SELECT p.id, p.name
    INTO v_next_plan_id, v_next_plan_name
    FROM public.subscription_plans p
    WHERE p.is_active = true
      AND p.id <> v_plan_id
      AND (
        CASE
          WHEN public.subscription_herd_limit(p.entitlements) = -1 THEN 2147483647
          ELSE public.subscription_herd_limit(p.entitlements)
        END
      ) > v_limit
    ORDER BY
      CASE
        WHEN public.subscription_herd_limit(p.entitlements) = -1 THEN 2147483647
        ELSE public.subscription_herd_limit(p.entitlements)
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
$function$
;

CREATE OR REPLACE FUNCTION public._execute_feed_automation(p_farm_id uuid, p_run_date date, p_triggered_by text DEFAULT 'manual'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_run_id uuid;
  v_lines integer := 0;
  v_cost numeric := 0;
  v_missing text;
  v_shortage text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.farms f WHERE f.id=p_farm_id AND public.has_active_subscription(f.org_id)) THEN
    RAISE EXCEPTION 'An active farm subscription is required for feed automation.' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.feed_automation_runs(farm_id, run_date, status, triggered_by)
  VALUES (p_farm_id, p_run_date, 'completed', p_triggered_by)
  ON CONFLICT (farm_id, run_date) DO NOTHING
  RETURNING id INTO v_run_id;

  IF v_run_id IS NULL THEN
    RETURN jsonb_build_object('already_processed', true, 'run_date', p_run_date);
  END IF;

  WITH animal_groups AS (
    SELECT public.feed_animal_target_group(a.status, a.sex, a.pregnant) AS target_group, count(*)::integer AS animal_count
    FROM public.animals a
    WHERE a.farm_id = p_farm_id
      AND a.sold_date IS NULL AND a.deceased_date IS NULL
      AND lower(trim(coalesce(a.status,''))) NOT IN ('sold','deceased','sick')
    GROUP BY 1
  ), missing AS (
    SELECT ag.target_group
    FROM animal_groups ag
    LEFT JOIN public.feed_ration_assignments ra
      ON ra.farm_id = p_farm_id AND ra.target_group = ag.target_group
    LEFT JOIN public.ration_plans rp
      ON rp.id = ra.ration_plan_id AND rp.farm_id = p_farm_id AND rp.is_active
    LEFT JOIN public.ration_components rc
      ON rc.ration_plan_id = rp.id AND rc.farm_id = p_farm_id
    WHERE ag.animal_count > 0 AND (ag.target_group IS NULL OR rp.id IS NULL OR rc.id IS NULL)
  )
  SELECT string_agg(coalesce(target_group, 'Unmapped animal status'), ', ') INTO v_missing FROM missing;

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'No active ration assigned for: %', v_missing;
  END IF;

  PERFORM 1 FROM public.feed_inventory
  WHERE farm_id = p_farm_id
  ORDER BY id FOR UPDATE;

  SELECT string_agg(fi.name || ' (need ' || round(req.required_qty,2) || ' ' || fi.unit ||
    ', available ' || round(fi.current_stock,2) || ')', '; ')
  INTO v_shortage
  FROM (
    SELECT rc.feed_inventory_id, sum(rc.quantity_per_day) AS required_qty
    FROM public.animals a
    JOIN LATERAL (SELECT public.feed_animal_target_group(a.status, a.sex, a.pregnant) AS target_group) g ON g.target_group IS NOT NULL
    JOIN public.feed_ration_assignments ra ON ra.farm_id = p_farm_id AND ra.target_group = g.target_group
    JOIN public.ration_plans rp ON rp.id = ra.ration_plan_id AND rp.farm_id = p_farm_id AND rp.is_active
    JOIN public.ration_components rc ON rc.ration_plan_id = rp.id AND rc.farm_id = p_farm_id
    WHERE a.farm_id = p_farm_id
      AND a.sold_date IS NULL AND a.deceased_date IS NULL
      AND lower(trim(coalesce(a.status,''))) NOT IN ('sold','deceased','sick')
    GROUP BY rc.feed_inventory_id
  ) req
  JOIN public.feed_inventory fi ON fi.id = req.feed_inventory_id AND fi.farm_id = p_farm_id
  WHERE fi.current_stock < req.required_qty;

  IF v_shortage IS NOT NULL THEN
    RAISE EXCEPTION 'Insufficient feed stock. No transactions were posted: %', v_shortage;
  END IF;

  WITH animal_groups AS (
    SELECT public.feed_animal_target_group(a.status, a.sex, a.pregnant) AS target_group, count(*)::integer AS animal_count
    FROM public.animals a
    WHERE a.farm_id = p_farm_id
      AND a.sold_date IS NULL AND a.deceased_date IS NULL
      AND lower(trim(coalesce(a.status,''))) NOT IN ('sold','deceased','sick')
    GROUP BY 1
  ), requirements AS (
    SELECT rc.feed_inventory_id, sum(rc.quantity_per_day * ag.animal_count) AS quantity
    FROM animal_groups ag
    JOIN public.feed_ration_assignments ra ON ra.farm_id = p_farm_id AND ra.target_group = ag.target_group
    JOIN public.ration_plans rp ON rp.id = ra.ration_plan_id AND rp.farm_id = p_farm_id AND rp.is_active
    JOIN public.ration_components rc ON rc.ration_plan_id = rp.id AND rc.farm_id = p_farm_id
    WHERE ag.target_group IS NOT NULL
    GROUP BY rc.feed_inventory_id
  )
  INSERT INTO public.feed_transactions(
    feed_inventory_id, farm_id, type, quantity, date, notes, source, automation_run_id
  )
  SELECT r.feed_inventory_id, p_farm_id, 'CONSUME', r.quantity, p_run_date,
    'Automated ration consumption · ' || p_run_date::text, 'ration_automation', v_run_id
  FROM requirements r;

  SELECT count(*)::integer INTO v_lines
  FROM public.feed_transactions ft
  WHERE ft.automation_run_id = v_run_id;

  SELECT coalesce(sum(ft.quantity * fi.cost_per_unit),0)
  INTO v_cost
  FROM public.feed_transactions ft
  JOIN public.feed_inventory fi ON fi.id = ft.feed_inventory_id
  WHERE ft.automation_run_id = v_run_id;

  UPDATE public.feed_automation_runs
  SET animals_processed = (
    SELECT count(*)::integer FROM public.animals
    WHERE farm_id = p_farm_id AND sold_date IS NULL AND deceased_date IS NULL
      AND lower(trim(coalesce(status,''))) NOT IN ('sold','deceased','sick')
  ),
  feed_lines = v_lines, total_cost = v_cost
  WHERE id = v_run_id;

  RETURN jsonb_build_object('already_processed',false,'run_id',v_run_id,
    'animals_processed',(SELECT animals_processed FROM public.feed_automation_runs WHERE id=v_run_id),
    'feed_lines',v_lines,'total_cost',v_cost,'run_date',p_run_date);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.run_daily_feed_automation(p_farm_id uuid, p_run_date date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.user_has_farm_access_with_subscription(p_farm_id) THEN
    RAISE EXCEPTION 'Farm access required';
  END IF;
  RETURN public._execute_feed_automation(p_farm_id, p_run_date, 'manual');
END;
$function$
;

CREATE OR REPLACE FUNCTION public.process_due_feed_automation()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT s.farm_id, (now() AT TIME ZONE s.time_zone)::date AS local_date
    FROM public.feed_automation_settings s
    WHERE s.enabled
      AND EXISTS (SELECT 1 FROM public.farms f WHERE f.id=s.farm_id AND public.has_active_subscription(f.org_id))
      AND (now() AT TIME ZONE s.time_zone)::time >= s.schedule_time
      AND NOT EXISTS (
        SELECT 1 FROM public.feed_automation_runs fr
        WHERE fr.farm_id = s.farm_id
          AND fr.run_date = (now() AT TIME ZONE s.time_zone)::date
      )
  LOOP
    BEGIN
      PERFORM public._execute_feed_automation(r.farm_id, r.local_date, 'scheduled');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Feed automation failed for farm % on %: %', r.farm_id, r.local_date, SQLERRM;
    END;
  END LOOP;
END;
$function$
;

ALTER POLICY feed_automation_runs_select ON public.feed_automation_runs USING (public.user_has_farm_access_with_subscription(farm_id));
ALTER POLICY feed_automation_settings_select ON public.feed_automation_settings USING (public.user_has_farm_access_with_subscription(farm_id));
ALTER POLICY feed_automation_settings_insert ON public.feed_automation_settings WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
ALTER POLICY feed_automation_settings_update ON public.feed_automation_settings USING (public.user_has_farm_access_with_subscription(farm_id)) WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
ALTER POLICY feed_ration_assignments_select ON public.feed_ration_assignments USING (public.user_has_farm_access_with_subscription(farm_id));
ALTER POLICY feed_ration_assignments_delete ON public.feed_ration_assignments USING (public.user_has_farm_access_with_subscription(farm_id));
ALTER POLICY feed_ration_assignments_insert ON public.feed_ration_assignments WITH CHECK (public.user_has_farm_access_with_subscription(farm_id) AND EXISTS (SELECT 1 FROM public.ration_plans rp WHERE rp.id=feed_ration_assignments.ration_plan_id AND rp.farm_id=feed_ration_assignments.farm_id AND rp.is_active));
ALTER POLICY feed_ration_assignments_update ON public.feed_ration_assignments USING (public.user_has_farm_access_with_subscription(farm_id)) WITH CHECK (public.user_has_farm_access_with_subscription(farm_id) AND EXISTS (SELECT 1 FROM public.ration_plans rp WHERE rp.id=feed_ration_assignments.ration_plan_id AND rp.farm_id=feed_ration_assignments.farm_id AND rp.is_active));

CREATE OR REPLACE FUNCTION public.activate_or_extend_subscription(p_org_id uuid, p_plan_id uuid, p_billing_cycle text, p_payment_method text, p_payment_id uuid, p_mpesa_receipt text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_sub RECORD;
v_plan RECORD;
v_current_renews_at timestamptz;
v_new_renews_at timestamptz;
v_cycle_interval interval;
v_was_restricted boolean := false;
v_org_owner_id uuid;
v_decision jsonb;
BEGIN
-- Idempotency: if this receipt was already processed, don't activate again
SELECT id INTO v_sub FROM payments WHERE mpesa_receipt_number = p_mpesa_receipt AND status = 'COMPLETED' AND id <> p_payment_id LIMIT 1;
IF FOUND THEN
RETURN jsonb_build_object('success', false, 'error', 'This M-Pesa receipt has already been processed.');
END IF;

-- Verify the plan exists and is active
SELECT * INTO v_plan FROM subscription_plans WHERE id = p_plan_id AND is_active = true;
IF NOT FOUND THEN
RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
END IF;

PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
v_decision:=public.subscription_plan_decision(p_org_id,p_plan_id,p_billing_cycle);
IF v_decision->>'eligible' IS DISTINCT FROM 'true' OR v_decision->>'action'='schedule' THEN
  UPDATE public.payments SET status='PROCESSING',failure_reason='RECONCILIATION_REQUIRED: verified payment; '||coalesce(v_decision->>'error','plan change must wait until paid period ends'),updated_at=now() WHERE id=p_payment_id AND org_id=p_org_id;
  RETURN jsonb_build_object('success',false,'reconciliation_required',true,'error','Payment received but plan activation requires review. Do not pay again.');
END IF;

-- Determine cycle interval
IF p_billing_cycle = 'annual' THEN
v_cycle_interval := interval '1 year';
ELSE
v_cycle_interval := interval '1 month';
END IF;

-- Check for existing active subscription
SELECT * INTO v_sub FROM org_subscriptions WHERE org_id = p_org_id LIMIT 1;

-- Track whether the org was previously expired/restricted so we can send a reactivation notification
IF FOUND AND (v_sub.status = 'EXPIRED' OR v_sub.access_restricted_at IS NOT NULL) THEN
v_was_restricted := true;
END IF;

IF FOUND AND v_sub.status = 'ACTIVE' AND v_sub.renews_at IS NOT NULL AND v_sub.renews_at > now() THEN
-- Renewing an active subscription: extend from current renews_at
v_new_renews_at := v_sub.renews_at + v_cycle_interval;
ELSE
-- No active sub or expired: start from now
v_new_renews_at := now() + v_cycle_interval;
END IF;

-- Upsert the subscription
INSERT INTO org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, renews_at, paid_through_at, payment_method, cancelled_at, trial_ends_at, grace_period_ends_at, access_restricted_at, updated_at)
VALUES (p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), v_new_renews_at, v_new_renews_at, p_payment_method, NULL, NULL, NULL, NULL, now())
ON CONFLICT (org_id) DO UPDATE SET
plan_id = EXCLUDED.plan_id,
status = 'ACTIVE',
billing_cycle = EXCLUDED.billing_cycle,
renews_at = EXCLUDED.renews_at,
paid_through_at = EXCLUDED.paid_through_at,
payment_method = EXCLUDED.payment_method,
cancelled_at = NULL,
trial_ends_at = NULL,
grace_period_ends_at = NULL,
access_restricted_at = NULL,
pending_plan_id = NULL,
pending_billing_cycle = NULL,
pending_change_requested_at = NULL,
last_notification_type = NULL,
last_notification_at = NULL,
updated_at = now()
RETURNING * INTO v_sub;

-- Link the payment to the subscription (no new payment row — just update the existing one)
UPDATE payments
SET subscription_id = v_sub.id, updated_at = now()
WHERE id = p_payment_id;

-- Send reactivation notification if the org was previously restricted
IF v_was_restricted THEN
SELECT o.owner_user_id INTO v_org_owner_id
FROM public.organisations o WHERE o.id = p_org_id;

PERFORM public.enqueue_subscription_notification(
p_org_id, v_org_owner_id, 'reactivated', 'IN_APP',
'Your DairiQ subscription is active again',
'Your DairiQ subscription is active again. You can now access your farm management features.',
p_org_id || ':reactivated:IN_APP'
);
END IF;

RETURN jsonb_build_object('success', true, 'subscription_id', v_sub.id, 'renews_at', v_new_renews_at, 'paid_through_at', v_new_renews_at);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.activate_stripe_subscription(p_org_id uuid, p_plan_id uuid, p_billing_cycle text, p_payment_id uuid, p_stripe_payment_intent text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_sub RECORD;
v_plan RECORD;
v_new_renews_at timestamptz;
v_cycle_interval interval;
v_was_restricted boolean := false;
v_org_owner_id uuid;
v_decision jsonb;
BEGIN
-- Idempotency: if this payment intent was already processed, don't activate again
PERFORM 1 FROM payments WHERE stripe_payment_intent_id = p_stripe_payment_intent AND status = 'COMPLETED' AND id <> p_payment_id LIMIT 1;
IF FOUND THEN
RETURN jsonb_build_object('success', false, 'error', 'This Stripe payment has already been processed.');
END IF;

SELECT * INTO v_plan FROM subscription_plans WHERE id = p_plan_id AND is_active = true;
IF NOT FOUND THEN
RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
END IF;

PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
v_decision:=public.subscription_plan_decision(p_org_id,p_plan_id,p_billing_cycle);
IF v_decision->>'eligible' IS DISTINCT FROM 'true' OR v_decision->>'action'='schedule' THEN
  UPDATE public.payments SET status='PROCESSING',failure_reason='RECONCILIATION_REQUIRED: verified payment; '||coalesce(v_decision->>'error','plan change must wait until paid period ends'),updated_at=now() WHERE id=p_payment_id AND org_id=p_org_id;
  RETURN jsonb_build_object('success',false,'reconciliation_required',true,'error','Payment received but plan activation requires review. Do not pay again.');
END IF;

IF p_billing_cycle = 'annual' THEN
v_cycle_interval := interval '1 year';
ELSE
v_cycle_interval := interval '1 month';
END IF;

SELECT * INTO v_sub FROM org_subscriptions WHERE org_id = p_org_id LIMIT 1;

IF FOUND AND (v_sub.status = 'EXPIRED' OR v_sub.access_restricted_at IS NOT NULL) THEN
v_was_restricted := true;
END IF;

IF FOUND AND v_sub.status = 'ACTIVE' AND v_sub.renews_at IS NOT NULL AND v_sub.renews_at > now() THEN
v_new_renews_at := v_sub.renews_at + v_cycle_interval;
ELSE
v_new_renews_at := now() + v_cycle_interval;
END IF;

INSERT INTO org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, renews_at, paid_through_at, payment_method, cancelled_at, trial_ends_at, grace_period_ends_at, access_restricted_at, updated_at)
VALUES (p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), v_new_renews_at, v_new_renews_at, 'card', NULL, NULL, NULL, NULL, now())
ON CONFLICT (org_id) DO UPDATE SET
plan_id = EXCLUDED.plan_id,
status = 'ACTIVE',
billing_cycle = EXCLUDED.billing_cycle,
renews_at = EXCLUDED.renews_at,
paid_through_at = EXCLUDED.paid_through_at,
payment_method = 'card',
cancelled_at = NULL,
trial_ends_at = NULL,
grace_period_ends_at = NULL,
access_restricted_at = NULL,
pending_plan_id = NULL,
pending_billing_cycle = NULL,
pending_change_requested_at = NULL,
last_notification_type = NULL,
last_notification_at = NULL,
updated_at = now()
RETURNING * INTO v_sub;

UPDATE payments
SET subscription_id = v_sub.id, status = 'COMPLETED', completed_at = now(), updated_at = now()
WHERE id = p_payment_id;

IF v_was_restricted THEN
SELECT o.owner_user_id INTO v_org_owner_id
FROM public.organisations o WHERE o.id = p_org_id;

PERFORM public.enqueue_subscription_notification(
p_org_id, v_org_owner_id, 'reactivated', 'IN_APP',
'Your DairiQ subscription is active again',
'Your DairiQ subscription is active again. You can now access your farm management features.',
p_org_id || ':reactivated:IN_APP'
);
END IF;

RETURN jsonb_build_object('success', true, 'subscription_id', v_sub.id, 'renews_at', v_new_renews_at, 'paid_through_at', v_new_renews_at);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.process_subscription_lifecycle()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
grace_days integer;
sub record;
org_owner_id uuid;
trial_7d timestamptz;
trial_3d timestamptz;
trial_1d timestamptz;
sub_7d timestamptz;
sub_3d timestamptz;
sub_1d timestamptz;
BEGIN
grace_days := COALESCE(
(SELECT subscription_grace_period_days FROM public.site_settings WHERE id = 1),
7
);

trial_7d := now() + interval '7 days';
trial_3d := now() + interval '3 days';
trial_1d := now() + interval '1 day';
sub_7d := now() + interval '7 days';
sub_3d := now() + interval '3 days';
sub_1d := now() + interval '1 day';

-- ── TRIAL subscriptions ──
FOR sub IN
SELECT os.id, os.org_id, os.status, os.trial_ends_at, os.paid_through_at,
os.grace_period_ends_at, os.last_notification_at, os.last_notification_type
FROM public.org_subscriptions os
WHERE os.status = 'TRIAL'
ORDER BY os.org_id
FOR UPDATE OF os SKIP LOCKED
LOOP
SELECT o.owner_user_id INTO org_owner_id
FROM public.organisations o WHERE o.id = sub.org_id;

-- Trial expired
IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= now() THEN
UPDATE public.org_subscriptions
SET status = 'EXPIRED', access_restricted_at = now(), updated_at = now()
WHERE id = sub.id AND status = 'TRIAL';

PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expired', 'IN_APP',
'Your free trial has expired',
'Your DairiQ free trial has expired. Renew your subscription to restore full access to your farm management features.',
sub.org_id || ':trial_expired:IN_APP:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expired', 'EMAIL',
'Your DairiQ free trial has expired',
'Your DairiQ free trial has expired. Renew your subscription to restore full access to your farm management features.',
sub.org_id || ':trial_expired:EMAIL:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'trial_expired'
WHERE id = sub.id;
CONTINUE;
END IF;

-- Trial 7-day warning
IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= trial_7d AND sub.trial_ends_at > trial_3d THEN
IF sub.last_notification_type IS DISTINCT FROM 'trial_7d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_7d', 'IN_APP',
'Your free trial expires in 7 days',
'Your DairiQ free trial expires in 7 days. Choose a plan to continue using all features after your trial ends.',
sub.org_id || ':trial_7d:IN_APP:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_7d', 'EMAIL',
'Your DairiQ free trial expires in 7 days',
'Your DairiQ free trial expires in 7 days. Choose a plan to continue using all features after your trial ends.',
sub.org_id || ':trial_7d:EMAIL:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'trial_7d'
WHERE id = sub.id;
END IF;
CONTINUE;
END IF;

-- Trial 3-day warning
IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= trial_3d AND sub.trial_ends_at > trial_1d THEN
IF sub.last_notification_type IS DISTINCT FROM 'trial_3d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_3d', 'IN_APP',
'Your free trial expires in 3 days',
'Your DairiQ free trial expires in 3 days. Choose a plan now to avoid losing access.',
sub.org_id || ':trial_3d:IN_APP:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_3d', 'EMAIL',
'Your DairiQ free trial expires in 3 days',
'Your DairiQ free trial expires in 3 days. Choose a plan now to avoid losing access.',
sub.org_id || ':trial_3d:EMAIL:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'trial_3d'
WHERE id = sub.id;
END IF;
CONTINUE;
END IF;

-- Trial 1-day warning
IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= trial_1d AND sub.trial_ends_at > now() THEN
IF sub.last_notification_type IS DISTINCT FROM 'trial_1d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_1d', 'IN_APP',
'Your free trial expires tomorrow',
'Your DairiQ free trial expires tomorrow. Choose a plan now to keep your farm management features.',
sub.org_id || ':trial_1d:IN_APP:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_1d', 'EMAIL',
'Your DairiQ free trial expires tomorrow',
'Your DairiQ free trial expires tomorrow. Choose a plan now to keep your farm management features.',
sub.org_id || ':trial_1d:EMAIL:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'trial_1d'
WHERE id = sub.id;
END IF;
END IF;
END LOOP;

-- ── ACTIVE subscriptions ──
FOR sub IN
SELECT os.id, os.org_id, os.status, os.trial_ends_at, os.paid_through_at,
os.grace_period_ends_at, os.renews_at, os.last_notification_at, os.last_notification_type
FROM public.org_subscriptions os
WHERE os.status = 'ACTIVE'
ORDER BY os.org_id
FOR UPDATE OF os SKIP LOCKED
LOOP
SELECT o.owner_user_id INTO org_owner_id
FROM public.organisations o WHERE o.id = sub.org_id;

-- Set grace period if paid_through_at has passed but no grace period yet
IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at <= now()
AND sub.grace_period_ends_at IS NULL AND grace_days > 0 THEN
UPDATE public.org_subscriptions
SET grace_period_ends_at = sub.paid_through_at + (grace_days || ' days')::interval,
updated_at = now()
WHERE id = sub.id;

PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'payment_overdue', 'IN_APP',
'Your subscription payment is overdue',
'Your DairiQ subscription payment is overdue. You have ' || grace_days || ' days to pay before access is restricted.',
sub.org_id || ':payment_overdue:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'payment_overdue', 'EMAIL',
'Your subscription payment is overdue',
'Your DairiQ subscription payment is overdue. You have ' || grace_days || ' days to pay before access is restricted.',
sub.org_id || ':payment_overdue:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'payment_overdue'
WHERE id = sub.id;
CONTINUE;
END IF;

-- Grace period expired → restrict
IF (sub.grace_period_ends_at IS NOT NULL AND sub.grace_period_ends_at <= now())
OR (grace_days = 0 AND sub.paid_through_at IS NOT NULL AND sub.paid_through_at <= now()) THEN
UPDATE public.org_subscriptions
SET status = 'EXPIRED', access_restricted_at = now(), updated_at = now()
WHERE id = sub.id AND status = 'ACTIVE';

PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'access_restricted', 'IN_APP',
'Your DairiQ access is now restricted',
'Your subscription has expired and access to farm management features is now restricted. Renew your subscription to restore full access.',
sub.org_id || ':access_restricted:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'access_restricted', 'EMAIL',
'Your DairiQ access is now restricted',
'Your subscription has expired and access to farm management features is now restricted. Renew your subscription to restore full access.',
sub.org_id || ':access_restricted:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'access_restricted'
WHERE id = sub.id;
CONTINUE;
END IF;

-- Subscription expiry warnings (7d, 3d, 1d before paid_through_at)
IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at > now() THEN
IF sub.paid_through_at <= sub_7d AND sub.paid_through_at > sub_3d THEN
IF sub.last_notification_type IS DISTINCT FROM 'sub_7d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_7d', 'IN_APP',
'Your subscription expires in 7 days',
'Your DairiQ subscription expires in 7 days. Renew now to keep your farm management features.',
sub.org_id || ':sub_7d:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_7d', 'EMAIL',
'Your subscription expires in 7 days',
'Your DairiQ subscription expires in 7 days. Renew now to keep your farm management features.',
sub.org_id || ':sub_7d:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'sub_7d'
WHERE id = sub.id;
END IF;
ELSIF sub.paid_through_at <= sub_3d AND sub.paid_through_at > sub_1d THEN
IF sub.last_notification_type IS DISTINCT FROM 'sub_3d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_3d', 'IN_APP',
'Your subscription expires in 3 days',
'Your DairiQ subscription expires in 3 days. Renew now to avoid losing access.',
sub.org_id || ':sub_3d:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_3d', 'EMAIL',
'Your subscription expires in 3 days',
'Your DairiQ subscription expires in 3 days. Renew now to avoid losing access.',
sub.org_id || ':sub_3d:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'sub_3d'
WHERE id = sub.id;
END IF;
ELSIF sub.paid_through_at <= sub_1d AND sub.paid_through_at > now() THEN
IF sub.last_notification_type IS DISTINCT FROM 'sub_1d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_1d', 'IN_APP',
'Your subscription expires tomorrow',
'Your DairiQ subscription expires tomorrow. Renew now to keep your farm management features.',
sub.org_id || ':sub_1d:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_1d', 'EMAIL',
'Your subscription expires tomorrow',
'Your DairiQ subscription expires tomorrow. Renew now to keep your farm management features.',
sub.org_id || ':sub_1d:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'sub_1d'
WHERE id = sub.id;
END IF;
END IF;
END IF;
END LOOP;

-- ── CANCELLED subscriptions past paid_through_at ──
FOR sub IN
SELECT os.id, os.org_id, os.status, os.paid_through_at, os.renews_at,
os.last_notification_at, os.last_notification_type
FROM public.org_subscriptions os
WHERE os.status = 'CANCELLED'
ORDER BY os.org_id
FOR UPDATE OF os SKIP LOCKED
LOOP
IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at <= now() THEN
SELECT o.owner_user_id INTO org_owner_id
FROM public.organisations o WHERE o.id = sub.org_id;

UPDATE public.org_subscriptions
SET status = 'EXPIRED', access_restricted_at = now(), updated_at = now()
WHERE id = sub.id AND status = 'CANCELLED';

PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expired', 'IN_APP',
'Your subscription has expired',
'Your cancelled DairiQ subscription has now expired. Access to farm management features is restricted. Renew anytime to restore access.',
sub.org_id || ':sub_expired_cancelled:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expired', 'EMAIL',
'Your subscription has expired',
'Your cancelled DairiQ subscription has now expired. Access to farm management features is restricted. Renew anytime to restore access.',
sub.org_id || ':sub_expired_cancelled:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'sub_expired_cancelled'
WHERE id = sub.id;
END IF;
END LOOP;
END;
$function$
;
REVOKE ALL ON FUNCTION public.process_subscription_lifecycle() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.process_subscription_lifecycle() TO service_role;
