-- Paystack card payment flow
-- Adds Paystack-specific columns to payments and a function to activate
-- subscriptions after a successful Paystack checkout.

ALTER TABLE payments ADD COLUMN IF NOT EXISTS paystack_reference text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS paystack_access_code text;

CREATE INDEX IF NOT EXISTS idx_payments_paystack_reference ON payments(paystack_reference);

-- Activate (or extend) a subscription after Paystack confirms payment.
-- Mirrors activate_stripe_subscription but keyed on Paystack reference.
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

  IF FOUND AND v_sub.status = 'ACTIVE' AND v_sub.renews_at IS NOT NULL AND v_sub.renews_at > now() THEN
    v_new_renews_at := v_sub.renews_at + v_cycle_interval;
  ELSE
    v_new_renews_at := now() + v_cycle_interval;
  END IF;

  INSERT INTO org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, renews_at, payment_method, cancelled_at, trial_ends_at)
  VALUES (p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), v_new_renews_at, 'card', NULL, NULL)
  ON CONFLICT (org_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'ACTIVE',
    billing_cycle = EXCLUDED.billing_cycle,
    renews_at = EXCLUDED.renews_at,
    payment_method = 'card',
    cancelled_at = NULL,
    pending_plan_id = NULL,
    pending_billing_cycle = NULL,
    pending_change_requested_at = NULL
  RETURNING * INTO v_sub;

  UPDATE payments
  SET subscription_id = v_sub.id, status = 'COMPLETED', completed_at = now(), updated_at = now()
  WHERE id = p_payment_id;

  RETURN jsonb_build_object('success', true, 'subscription_id', v_sub.id, 'renews_at', v_new_renews_at);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.activate_paystack_subscription(uuid, uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_paystack_subscription(uuid, uuid, text, uuid, text) TO service_role;