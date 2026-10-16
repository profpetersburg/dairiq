-- Add a function to cancel an organisation's subscription.
-- The subscription stays ACTIVE until the current billing period ends,
-- then it expires. Sets cancelled_at timestamp and clears pending plan changes.

CREATE OR REPLACE FUNCTION cancel_subscription(p_org_id UUID)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub RECORD;
BEGIN
  -- Only the org owner or a platform admin can cancel
  IF NOT EXISTS (
    SELECT 1 FROM org_memberships om
    WHERE om.org_id = p_org_id
    AND om.user_id = auth.uid()
    AND om.role = 'ORG_OWNER'
    AND om.status = 'ACTIVE'
  ) AND NOT is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the organisation owner can cancel the subscription.');
  END IF;

  SELECT * INTO v_sub FROM org_subscriptions WHERE org_id = p_org_id LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'No subscription found for this organisation.');
  END IF;

  IF v_sub.status = 'CANCELLED' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Subscription is already cancelled.');
  END IF;

  IF v_sub.status = 'EXPIRED' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Subscription has already expired.');
  END IF;

  UPDATE org_subscriptions SET
    cancelled_at = now(),
    pending_plan_id = NULL,
    pending_billing_cycle = NULL,
    pending_change_requested_at = NULL
  WHERE org_id = p_org_id;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Subscription cancelled. Access continues until the current billing period ends.',
    'renews_at', v_sub.renews_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION cancel_subscription(UUID) TO authenticated;
