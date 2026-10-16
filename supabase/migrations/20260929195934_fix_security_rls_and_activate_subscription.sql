/*
# Fix critical security issues in RLS policies and activate_subscription

## Summary
1. org_subscriptions UPDATE: restrict to ORG_OWNER or platform admin (was: any org member)
2. organisations UPDATE: restrict status changes to ORG_OWNER or platform admin (was: any org member)
3. org_memberships INSERT/UPDATE: require ORG_OWNER or ORG_ADMIN (was: any org member)
4. farm_memberships UPDATE: prevent self-escalation to FARM_OWNER unless caller is already FARM_OWNER
5. activate_subscription: re-read plan price from DB instead of trusting client amount; restrict EXECUTE to service_role only
6. SECURITY DEFINER functions: add search_path = public

## Security changes
- Tightened UPDATE policies on org_subscriptions, organisations, org_memberships
- Tightened INSERT on org_memberships to require ORG_OWNER/ORG_ADMIN
- activate_subscription now reads plan price from subscription_plans, ignores client p_amount for paid plans
- Revoke EXECUTE on activate_subscription from authenticated; grant to service_role only (edge functions use service role)
*/

-- Helper: check if user is org owner or admin
CREATE OR REPLACE FUNCTION public.is_org_manager(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM org_memberships
    WHERE org_id = p_org_id
      AND user_id = auth.uid()
      AND status = 'ACTIVE'
      AND role IN ('ORG_OWNER', 'ORG_ADMIN')
  ) OR is_platform_admin()
$$;

-- 1. org_subscriptions UPDATE: restrict to org owner/admin or platform admin
DROP POLICY IF EXISTS "update_org_subscriptions" ON org_subscriptions;
CREATE POLICY "update_org_subscriptions"
ON org_subscriptions FOR UPDATE
TO authenticated
USING (is_org_manager(org_id))
WITH CHECK (is_org_manager(org_id));

-- 2. organisations UPDATE: restrict status changes to org owner/admin or platform admin
DROP POLICY IF EXISTS "update_organisations" ON organisations;
CREATE POLICY "update_organisations"
ON organisations FOR UPDATE
TO authenticated
USING (is_org_manager(id))
WITH CHECK (is_org_manager(id));

-- 3. org_memberships INSERT: require org owner/admin
DROP POLICY IF EXISTS "insert_org_memberships" ON org_memberships;
CREATE POLICY "insert_org_memberships"
ON org_memberships FOR INSERT
TO authenticated
WITH CHECK (is_org_manager(org_id));

-- 3b. org_memberships UPDATE: require org owner/admin
DROP POLICY IF EXISTS "update_org_memberships" ON org_memberships;
CREATE POLICY "update_org_memberships"
ON org_memberships FOR UPDATE
TO authenticated
USING (is_org_manager(org_id))
WITH CHECK (is_org_manager(org_id));

-- 4. farm_memberships UPDATE: prevent escalation to FARM_OWNER unless caller is FARM_OWNER
DROP POLICY IF EXISTS "update_farm_memberships" ON farm_memberships;
CREATE POLICY "update_farm_memberships"
ON farm_memberships FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.farm_id = farm_memberships.farm_id
      AND fm.user_id = auth.uid()
      AND fm.status = 'ACTIVE'
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
  )
)
WITH CHECK (
  -- If the new role is FARM_OWNER, caller must already be FARM_OWNER
  (
    (role <> 'FARM_OWNER'::text) OR
    EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = farm_memberships.farm_id
        AND fm.user_id = auth.uid()
        AND fm.status = 'ACTIVE'
        AND fm.role = 'FARM_OWNER'
    )
  )
  AND
  -- Caller must still be farm owner or admin
  EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.farm_id = farm_memberships.farm_id
      AND fm.user_id = auth.uid()
      AND fm.status = 'ACTIVE'
      AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
  )
);

-- 5. activate_subscription: re-read plan price from DB, ignore client amount for paid plans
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

  -- Re-read the actual price from the plan, ignoring the client-supplied amount
  IF p_billing_cycle = 'annual' THEN
    v_actual_amount := v_plan.annual_price;
  ELSE
    v_actual_amount := v_plan.monthly_price;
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
  VALUES (p_org_id, v_sub.id, v_actual_amount, p_currency, p_payment_method, COALESCE(p_payment_method, 'free'), p_provider_ref, 'COMPLETED', p_billing_cycle, p_plan_id, now());

  RETURN jsonb_build_object('success', true, 'subscription_id', v_sub.id, 'renews_at', v_renews_at);
END;
$function$;

-- Revoke EXECUTE from authenticated; only service_role (edge functions) should call it
REVOKE EXECUTE ON FUNCTION public.activate_subscription(uuid, uuid, text, text, numeric, text, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.activate_subscription(uuid, uuid, text, text, numeric, text, text) TO service_role;

-- 6. Add search_path to other SECURITY DEFINER functions
ALTER FUNCTION public.get_platform_stats() SET search_path = public;
ALTER FUNCTION public.accept_farm_invitation(uuid) SET search_path = public;
ALTER FUNCTION public.is_platform_admin() SET search_path = public;
ALTER FUNCTION public.user_has_org_access(uuid) SET search_path = public;
ALTER FUNCTION public.user_has_farm_access(uuid) SET search_path = public;
ALTER FUNCTION public.get_user_id_by_email(text) SET search_path = public;
