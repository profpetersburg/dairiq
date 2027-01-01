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
      AND status IN ('PENDING','PROCESSING')) THEN
    RETURN jsonb_build_object('success',false,'error','A previous payment is unresolved. Check its status before changing plan.');
  END IF;
  -- Free checkout must never masquerade as another payment provider.
  p_payment_method := 'free';
  p_currency := v_plan.currency;
  p_provider_ref := NULL;
  p_billing_cycle := lower(p_billing_cycle);

  v_actual_amount := 0;
  SELECT greatest(now(),coalesce(paid_through_at,now())) INTO v_renews_at FROM public.org_subscriptions WHERE org_id=p_org_id AND plan_id=p_plan_id AND status IN ('ACTIVE','CANCELLED');
  -- A free period may not accumulate paid value. Preserve a longer current period without banking additional years.
  v_renews_at := greatest(coalesce(v_renews_at,now()),now() + CASE WHEN p_billing_cycle='annual' THEN interval '1 year' ELSE interval '1 month' END);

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
    IF v_sub.status IN ('ACTIVE','CANCELLED') AND v_sub.paid_through_at IS NOT NULL AND v_sub.paid_through_at > now() AND EXISTS (SELECT 1 FROM public.subscription_plans old_plan WHERE old_plan.id=v_sub.plan_id AND (old_plan.monthly_price>0 OR old_plan.annual_price>0)) THEN
      v_new_renews_at := v_sub.paid_through_at + v_cycle_interval;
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

IF FOUND AND v_sub.status IN ('ACTIVE','CANCELLED') AND v_sub.paid_through_at IS NOT NULL AND v_sub.paid_through_at > now() AND EXISTS (SELECT 1 FROM public.subscription_plans old_plan WHERE old_plan.id=v_sub.plan_id AND (old_plan.monthly_price>0 OR old_plan.annual_price>0)) THEN
-- Renewing an active subscription: extend from current renews_at
v_new_renews_at := v_sub.paid_through_at + v_cycle_interval;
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

IF FOUND AND v_sub.status IN ('ACTIVE','CANCELLED') AND v_sub.paid_through_at IS NOT NULL AND v_sub.paid_through_at > now() AND EXISTS (SELECT 1 FROM public.subscription_plans old_plan WHERE old_plan.id=v_sub.plan_id AND (old_plan.monthly_price>0 OR old_plan.annual_price>0)) THEN
v_new_renews_at := v_sub.paid_through_at + v_cycle_interval;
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

CREATE OR REPLACE FUNCTION public.guard_new_collection_provider()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE provider_name text:=lower(coalesce(NEW.provider,''));
  disabled_provider text;
  existing_attempt boolean:=false;
BEGIN
  IF NEW.status NOT IN ('PENDING','PROCESSING') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status IN ('PENDING','PROCESSING') AND OLD.provider IS NOT DISTINCT FROM NEW.provider THEN RETURN NEW; END IF;
    -- This is reconciliation of a previously verified Paystack payment, not a
    -- new collection. Hold an already-existing terminal attempt for review
    -- even if Paystack has since been disabled.
    IF TG_TABLE_NAME='payments' THEN
      IF OLD.status='FAILED' AND OLD.provider='paystack' AND NEW.provider='paystack'
        AND OLD.failure_reason LIKE 'PAYSTACK_CONFIRMED_TERMINAL:%'
        AND NEW.status='PROCESSING' AND NEW.failure_reason LIKE 'RECONCILIATION_REQUIRED: verified payment;%'
        AND NEW.id=OLD.id AND NEW.org_id=OLD.org_id AND NEW.plan_id=OLD.plan_id
        AND NEW.paystack_reference=OLD.paystack_reference
        AND NEW.amount=OLD.amount AND NEW.currency=OLD.currency
        AND NEW.billing_cycle IS NOT DISTINCT FROM OLD.billing_cycle THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;
  -- A payment already collected but held for review must be resolved before
  -- any new subscription collection, regardless of the selected provider.
  IF TG_TABLE_NAME='payments' THEN
    PERFORM 1 FROM public.organisations WHERE id=NEW.org_id FOR UPDATE;
    IF EXISTS(SELECT 1 FROM public.payments p WHERE p.org_id=NEW.org_id AND p.id<>NEW.id
      AND p.status IN ('PENDING','PROCESSING') AND p.failure_reason LIKE 'RECONCILIATION_REQUIRED:%') THEN
      RAISE EXCEPTION 'Previous payment requires reconciliation before another collection' USING ERRCODE='22023';
    END IF;
  END IF;
  -- Legacy pending rows with an explicit M-Pesa method and no provider.
  IF provider_name='' THEN
    CASE lower(coalesce(to_jsonb(NEW)->>'method',to_jsonb(NEW)->>'payment_method',''))
      WHEN 'mpesa' THEN provider_name:='mpesa';
      WHEN 'card' THEN provider_name:='paystack';
      WHEN 'apple_pay' THEN provider_name:='paystack';
      ELSE NULL;
    END CASE;
  END IF;
  PERFORM public.assert_collection_provider_available(provider_name);
  -- Do not allow a mode switch to launch a second collection while an attempt
  -- on the now-disabled rail is still awaiting confirmation. The earlier
  -- attempt must reconcile through its normal callback/verification first.
  IF provider_name IN ('mpesa','paystack') THEN
    SELECT CASE WHEN NOT mpesa_enabled THEN 'mpesa' WHEN NOT paystack_enabled THEN 'paystack' END
      INTO disabled_provider FROM public.platform_payment_provider_settings WHERE id;
    IF disabled_provider IS NOT NULL THEN
      IF TG_TABLE_NAME='payments' THEN
        SELECT EXISTS(SELECT 1 FROM public.payments p WHERE p.org_id=NEW.org_id
          AND p.status IN ('PENDING','PROCESSING') AND lower(coalesce(p.provider,CASE WHEN p.payment_method='card' THEN 'paystack' ELSE p.payment_method END))=disabled_provider)
          INTO existing_attempt;
      ELSIF TG_TABLE_NAME='marketplace_payments' THEN
        SELECT EXISTS(SELECT 1 FROM public.marketplace_payments p WHERE p.order_id=NEW.order_id
          AND p.status IN ('PENDING','PROCESSING') AND lower(coalesce(p.provider,CASE WHEN p.method='CARD' THEN 'paystack' ELSE p.method END))=disabled_provider)
          INTO existing_attempt;
      END IF;
      IF existing_attempt THEN RAISE EXCEPTION 'Existing payment must be confirmed before switching providers' USING ERRCODE='22023'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $function$
;
