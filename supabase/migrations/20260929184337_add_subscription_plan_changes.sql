/*
# Add subscription plan changes (upgrade/downgrade) + fix activate_subscription security

## Changes
1. New columns on org_subscriptions for pending plan changes
2. New schedule_plan_change() SECURITY DEFINER function
3. New cancel_pending_plan_change() function
4. Fix activate_subscription() to check org access (DROP + CREATE to change signature)
*/

-- 1. Add pending plan change columns
ALTER TABLE org_subscriptions 
  ADD COLUMN IF NOT EXISTS pending_plan_id uuid REFERENCES subscription_plans(id),
  ADD COLUMN IF NOT EXISTS pending_billing_cycle text,
  ADD COLUMN IF NOT EXISTS pending_change_requested_at timestamptz;

-- 2. Drop and recreate activate_subscription with security check
DROP FUNCTION IF EXISTS public.activate_subscription(uuid, uuid, text, text, numeric, text, text);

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
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_renews_at timestamptz;
BEGIN
  -- Security: verify caller has access to this org
  IF NOT user_has_org_access(p_org_id) AND NOT is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'You do not have access to this organisation.');
  END IF;

  -- Verify the plan exists and is active
  SELECT * INTO v_plan FROM subscription_plans WHERE id = p_plan_id AND is_active = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  v_renews_at := CASE 
    WHEN p_billing_cycle = 'annual' THEN now() + interval '1 year'
    ELSE now() + interval '1 month'
  END;

  INSERT INTO org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, renews_at, payment_method, cancelled_at, trial_ends_at)
  VALUES (p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), v_renews_at, p_payment_method, NULL, NULL)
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

  INSERT INTO payments (org_id, subscription_id, amount, currency, payment_method, provider, provider_ref, status, billing_cycle, plan_id, completed_at)
  VALUES (p_org_id, v_sub.id, p_amount, p_currency, p_payment_method, COALESCE(p_payment_method, 'free'), p_provider_ref, 'COMPLETED', p_billing_cycle, p_plan_id, now());

  RETURN jsonb_build_object('success', true, 'subscription_id', v_sub.id, 'renews_at', v_renews_at);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.activate_subscription(uuid, uuid, text, text, numeric, text, text) TO authenticated;

-- 3. Create schedule_plan_change function
CREATE OR REPLACE FUNCTION public.schedule_plan_change(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_current_plan RECORD;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM org_memberships om
    WHERE om.org_id = p_org_id 
      AND om.user_id = auth.uid() 
      AND om.role = 'ORG_OWNER' 
      AND om.status = 'ACTIVE'
  ) AND NOT is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the organisation owner can change the subscription plan.');
  END IF;

  SELECT * INTO v_plan FROM subscription_plans WHERE id = p_plan_id AND is_active = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  SELECT * INTO v_sub FROM org_subscriptions WHERE org_id = p_org_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'No subscription found for this organisation.');
  END IF;

  IF v_sub.plan_id = p_plan_id AND COALESCE(v_sub.billing_cycle, 'monthly') = p_billing_cycle THEN
    RETURN jsonb_build_object('success', false, 'error', 'You are already on this plan and billing cycle.');
  END IF;

  SELECT name INTO v_current_plan FROM subscription_plans WHERE id = v_sub.plan_id;

  UPDATE org_subscriptions SET
    pending_plan_id = p_plan_id,
    pending_billing_cycle = p_billing_cycle,
    pending_change_requested_at = now()
  WHERE org_id = p_org_id;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Plan change scheduled. The new plan will take effect at your next renewal date.',
    'current_plan', v_current_plan,
    'new_plan', v_plan.name,
    'effective_date', v_sub.renews_at
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.schedule_plan_change(uuid, uuid, text) TO authenticated;

-- 4. Create cancel_pending_plan_change function
CREATE OR REPLACE FUNCTION public.cancel_pending_plan_change(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM org_memberships om
    WHERE om.org_id = p_org_id 
      AND om.user_id = auth.uid() 
      AND om.role = 'ORG_OWNER' 
      AND om.status = 'ACTIVE'
  ) AND NOT is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the organisation owner can cancel a pending plan change.');
  END IF;

  UPDATE org_subscriptions SET
    pending_plan_id = NULL,
    pending_billing_cycle = NULL,
    pending_change_requested_at = NULL
  WHERE org_id = p_org_id
    AND pending_plan_id IS NOT NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'No pending plan change to cancel.');
  END IF;

  RETURN jsonb_build_object('success', true, 'message', 'Pending plan change cancelled.');
END;
$function$;

GRANT EXECUTE ON FUNCTION public.cancel_pending_plan_change(uuid) TO authenticated;
