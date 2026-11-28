/*
# Update payment activation functions for subscription lifecycle

## Purpose
The subscription lifecycle enforcement system (migration 20261128160035) added
`paid_through_at`, `grace_period_ends_at`, `access_restricted_at`,
`last_notification_at`, and `last_notification_type` to `org_subscriptions`.
The free-plan `activate_subscription` function was updated in that migration to
set these fields. However, the three paid-plan activation functions —
`activate_or_extend_subscription` (M-Pesa), `activate_stripe_subscription`,
and `activate_paystack_subscription` — were NOT updated and still only set
`renews_at` without setting `paid_through_at` or clearing restriction fields.

This migration updates all three paid-plan activation functions to:
1. Set `paid_through_at = v_new_renews_at` (access is granted through the paid period)
2. Clear `grace_period_ends_at`, `access_restricted_at` (no longer restricted)
3. Clear `last_notification_type`, `last_notification_at` (reset notification cycle)
4. Enqueue a "reactivated" IN_APP notification when the org was previously
   EXPIRED or restricted, so the user is informed that access is restored.

## Functions modified
- `public.activate_or_extend_subscription(uuid, uuid, text, text, uuid, text)`
- `public.activate_stripe_subscription(uuid, uuid, text, uuid, text)`
- `public.activate_paystack_subscription(uuid, uuid, text, uuid, text)`

## Security
- All three functions remain SECURITY DEFINER, search_path = public
- Execute granted to service_role only (unchanged)
- No new tables, no RLS changes, no grants added
*/

-- ═══════════════════════════════════════════════════════════════════════
-- 1. activate_or_extend_subscription (M-Pesa)
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.activate_or_extend_subscription(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text,
  p_payment_method text,
  p_payment_id uuid,
  p_mpesa_receipt text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_current_renews_at timestamptz;
  v_new_renews_at timestamptz;
  v_cycle_interval interval;
  v_was_restricted boolean := false;
  v_org_owner_id uuid;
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
$function$;

GRANT EXECUTE ON FUNCTION public.activate_or_extend_subscription(uuid, uuid, text, text, uuid, text) TO service_role;


-- ═══════════════════════════════════════════════════════════════════════
-- 2. activate_stripe_subscription
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.activate_stripe_subscription(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text,
  p_payment_id uuid,
  p_stripe_payment_intent text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_new_renews_at timestamptz;
  v_cycle_interval interval;
  v_was_restricted boolean := false;
  v_org_owner_id uuid;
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
$function$;

GRANT EXECUTE ON FUNCTION public.activate_stripe_subscription(uuid, uuid, text, uuid, text) TO service_role;


-- ═══════════════════════════════════════════════════════════════════════
-- 3. activate_paystack_subscription
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.activate_paystack_subscription(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text,
  p_payment_id uuid,
  p_paystack_reference text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_new_renews_at timestamptz;
  v_cycle_interval interval;
  v_was_restricted boolean := false;
  v_org_owner_id uuid;
BEGIN
  -- Idempotency: if this reference was already processed, don't activate again
  PERFORM 1 FROM payments WHERE paystack_reference = p_paystack_reference AND status = 'COMPLETED' AND id <> p_payment_id LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'This Paystack payment has already been processed.');
  END IF;

  SELECT * INTO v_plan FROM subscription_plans WHERE id = p_plan_id AND is_active = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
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
$function$;

REVOKE EXECUTE ON FUNCTION public.activate_paystack_subscription(uuid, uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_paystack_subscription(uuid, uuid, text, uuid, text) TO service_role;
