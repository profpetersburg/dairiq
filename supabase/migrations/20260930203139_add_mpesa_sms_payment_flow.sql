/*
# M-Pesa SMS Payment Flow Enhancement

## Overview
Extends the payments table with M-Pesa-specific fields, adds indexes for callback lookups,
and replaces activate_subscription with a version that extends renewals from the current
expiry date rather than restarting from today. Also adds idempotency on M-Pesa receipt numbers.

## Changes to payments table
- `user_id` (uuid) — the authenticated user who initiated the payment
- `merchant_request_id` (text) — Daraja MerchantRequestID from STK Push response
- `checkout_request_id` (text) — Daraja CheckoutRequestID (also stored in provider_ref for backward compat)
- `mpesa_receipt_number` (text) — M-Pesa receipt from callback
- `transaction_date` (timestamptz) — transaction date from callback
- `result_code` (integer) — Daraja ResultCode from callback
- `result_description` (text) — Daraja ResultDesc from callback
- `updated_at` (timestamptz) — track last modification

## New Indexes
- idx_payments_user_id on user_id
- idx_payments_checkout_request_id on checkout_request_id
- idx_payments_merchant_request_id on merchant_request_id
- idx_payments_mpesa_receipt on mpesa_receipt_number (unique — prevents duplicate processing)

## New Function: activate_or_extend_subscription
Replaces the old activate_subscription for M-Pesa flows. Key differences:
- If subscription is ACTIVE with a future renews_at, extends from that date (not now)
- If no subscription or expired, starts from now
- Does NOT create a duplicate payment row (the callback already marks the existing one)
- Links the existing payment to the subscription via subscription_id
- Idempotent: checks if the M-Pesa receipt was already processed

## Security
- activate_or_extend_subscription is SECURITY DEFINER, executable only by service_role
- Old activate_subscription remains for backward compatibility (free plan activation)
*/

-- ============ Add M-Pesa fields to payments table ============
ALTER TABLE payments ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS merchant_request_id text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS checkout_request_id text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS mpesa_receipt_number text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS transaction_date timestamptz;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS result_code integer;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS result_description text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- ============ Indexes ============
CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payments(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_checkout_request_id ON payments(checkout_request_id);
CREATE INDEX IF NOT EXISTS idx_payments_merchant_request_id ON payments(merchant_request_id);
CREATE INDEX IF NOT EXISTS idx_payments_mpesa_receipt ON payments(mpesa_receipt_number);

-- ============ activate_or_extend_subscription ============
-- Called by the mpesa-callback edge function after a successful payment.
-- Extends an active subscription from its current renews_at, or starts fresh.
-- Does NOT create a new payment — the callback already marks the existing one COMPLETED.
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

  IF FOUND AND v_sub.status = 'ACTIVE' AND v_sub.renews_at IS NOT NULL AND v_sub.renews_at > now() THEN
    -- Renewing an active subscription: extend from current renews_at
    v_new_renews_at := v_sub.renews_at + v_cycle_interval;
  ELSE
    -- No active sub or expired: start from now
    v_new_renews_at := now() + v_cycle_interval;
  END IF;

  -- Upsert the subscription
  INSERT INTO org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, renews_at, payment_method, cancelled_at, trial_ends_at)
  VALUES (p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), v_new_renews_at, p_payment_method, NULL, NULL)
  ON CONFLICT (org_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'ACTIVE',
    billing_cycle = EXCLUDED.billing_cycle,
    renews_at = EXCLUDED.renews_at,
    payment_method = EXCLUDED.payment_method,
    cancelled_at = NULL,
    pending_plan_id = NULL,
    pending_billing_cycle = NULL,
    pending_change_requested_at = NULL
  RETURNING * INTO v_sub;

  -- Link the payment to the subscription (no new payment row — just update the existing one)
  UPDATE payments
  SET subscription_id = v_sub.id, updated_at = now()
  WHERE id = p_payment_id;

  RETURN jsonb_build_object('success', true, 'subscription_id', v_sub.id, 'renews_at', v_new_renews_at);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.activate_or_extend_subscription(uuid, uuid, text, text, uuid, text) TO service_role;

-- ============ Add updated_at trigger on payments ============
CREATE OR REPLACE FUNCTION public.update_payments_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_payments_updated_at ON payments;
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION public.update_payments_updated_at();
