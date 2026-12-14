-- Allow a previously authorised, scheduled downgrade to the free Starter
-- tier to complete at the paid-through boundary. This does not allow a user
-- to bypass expiry: the pending plan must match, be owner-scheduled, and be due.

CREATE OR REPLACE FUNCTION public.activate_subscription(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text,
  p_payment_method text,
  p_amount numeric,
  p_currency text DEFAULT 'KES',
  p_provider_ref text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_renews_at timestamptz;
  v_actual_amount numeric;
  v_is_free boolean;
BEGIN
  IF NOT public.is_org_manager(p_org_id) AND NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only an organisation owner or admin can activate a plan.');
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = p_plan_id AND is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  v_is_free := COALESCE(v_plan.monthly_price, 0) = 0 AND COALESCE(v_plan.annual_price, 0) = 0;

  IF NOT v_is_free THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paid plans must be activated through checkout.');
  END IF;

  -- Do not allow a direct mid-period downgrade to the free tier.
  -- A paid customer must wait until the paid-through date, where an owner-
  -- scheduled change can be activated without a second payment.
  IF EXISTS (
    SELECT 1
    FROM public.org_subscriptions os
    WHERE os.org_id = p_org_id
      AND os.plan_id IS DISTINCT FROM p_plan_id
      AND os.status IN ('ACTIVE', 'CANCELLED')
      AND os.paid_through_at > now()
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'A downgrade to the free tier is scheduled for your next renewal. Your current plan remains active until then.'
    );
  END IF;

  -- Free Starter cannot restore an expired or restricted paid subscription
  -- unless this exact free-tier change was scheduled by the owner in advance
  -- and the existing paid-through period has now ended.
  IF EXISTS (
    SELECT 1
    FROM public.org_subscriptions os
    WHERE os.org_id = p_org_id
      AND (
        os.status = 'EXPIRED'
        OR os.access_restricted_at IS NOT NULL
        OR (
          os.status IN ('ACTIVE', 'CANCELLED')
          AND (os.paid_through_at IS NULL OR os.paid_through_at <= now())
        )
        OR (
          os.status = 'TRIAL'
          AND (os.trial_ends_at IS NULL OR os.trial_ends_at <= now())
        )
      )
      AND NOT (
        os.pending_plan_id = p_plan_id
        AND os.pending_change_requested_at IS NOT NULL
        AND COALESCE(os.paid_through_at, os.renews_at) IS NOT NULL
        AND COALESCE(os.paid_through_at, os.renews_at) <= now()
      )
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'A paid subscription is required to restore access after expiry.'
    );
  END IF;

  v_actual_amount := 0;
  v_renews_at := CASE
    WHEN p_billing_cycle = 'annual' THEN now() + interval '1 year'
    ELSE now() + interval '1 month'
  END;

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
$function$;

REVOKE ALL ON FUNCTION public.activate_subscription(uuid, uuid, text, text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_subscription(uuid, uuid, text, text, numeric, text, text) TO authenticated;
