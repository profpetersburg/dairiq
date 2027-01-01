CREATE OR REPLACE FUNCTION public.activate_or_extend_subscription(p_org_id uuid, p_plan_id uuid, p_billing_cycle text, p_payment_method text, p_payment_id uuid, p_mpesa_receipt text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_sub RECORD;
v_payment public.payments%ROWTYPE;
v_plan RECORD;
v_current_renews_at timestamptz;
v_new_renews_at timestamptz;
v_cycle_interval interval;
v_was_restricted boolean := false;
v_org_owner_id uuid;
v_decision jsonb;
BEGIN
PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
SELECT * INTO v_payment FROM public.payments WHERE id=p_payment_id FOR UPDATE;
IF NOT FOUND OR v_payment.org_id IS DISTINCT FROM p_org_id OR v_payment.plan_id IS DISTINCT FROM p_plan_id OR v_payment.provider IS DISTINCT FROM 'mpesa' THEN
  RETURN jsonb_build_object('success',false,'error','Payment does not match the organisation or plan.');
END IF;
IF v_payment.status='COMPLETED' AND v_payment.subscription_id IS NOT NULL THEN
  RETURN jsonb_build_object('success',true,'already_processed',true,'subscription_id',v_payment.subscription_id);
END IF;
IF v_payment.status NOT IN ('PENDING','PROCESSING','COMPLETED') THEN
  RETURN jsonb_build_object('success',false,'error','Payment is not awaiting confirmation.');
END IF;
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
SET subscription_id = v_sub.id, status='COMPLETED', completed_at=now(), failure_reason=NULL, updated_at = now()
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
