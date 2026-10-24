-- SECURITY FIX
-- org_subscriptions and payments carried write policies scoped to ordinary org
-- members (user_has_org_access / is_org_manager). Through the data API a member
-- could therefore UPDATE their own subscription row — plan_id, status,
-- renews_at — and grant their organisation a paid plan for free, or INSERT a
-- fake COMPLETED payment.
--
-- Legitimate self-service subscription changes already run through the
-- SECURITY DEFINER functions (activate_subscription for free plans,
-- cancel_subscription, schedule_plan_change), and platform admins manage
-- subscriptions from the platform console. So direct client writes can be
-- limited to platform admins.

-- org_subscriptions -----------------------------------------------------------
DROP POLICY IF EXISTS insert_subscriptions ON public.org_subscriptions;
DROP POLICY IF EXISTS update_subscriptions ON public.org_subscriptions;
DROP POLICY IF EXISTS update_org_subscriptions ON public.org_subscriptions;

CREATE POLICY insert_subscriptions ON public.org_subscriptions
  FOR INSERT TO authenticated WITH CHECK (is_platform_admin());

CREATE POLICY update_subscriptions ON public.org_subscriptions
  FOR UPDATE TO authenticated
  USING (is_platform_admin()) WITH CHECK (is_platform_admin());

-- payments --------------------------------------------------------------------
DROP POLICY IF EXISTS insert_payments ON public.payments;
DROP POLICY IF EXISTS update_payments ON public.payments;

CREATE POLICY insert_payments ON public.payments
  FOR INSERT TO authenticated WITH CHECK (is_platform_admin());

CREATE POLICY update_payments ON public.payments
  FOR UPDATE TO authenticated
  USING (is_platform_admin()) WITH CHECK (is_platform_admin());
