-- SECURITY FIX
-- 1. Payment-confirming subscription functions must only be callable by the
--    service role (edge functions after a verified Stripe/M-Pesa callback).
--    Previously they were executable by anon/authenticated with no payment
--    verification, allowing free activation of paid plans.
-- 2. activate_subscription is used by the client for the FREE plan only, so it
--    now enforces org-manager rights and rejects paid plans.
-- 3. Functions that read auth.users (emails) or 2FA internals are removed from
--    the anon (public) surface.

-- ---------------------------------------------------------------------------
-- activate_subscription: client-callable, but free plans only, owner/admin only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.activate_subscription(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text,
  p_payment_method text,
  p_amount numeric,
  p_currency text DEFAULT 'KES'::text,
  p_provider_ref text DEFAULT NULL::text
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
  -- Only an org owner/admin (or platform admin) may activate a plan
  IF NOT is_org_manager(p_org_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only an organisation owner or admin can activate a plan.');
  END IF;

  SELECT * INTO v_plan FROM subscription_plans WHERE id = p_plan_id AND is_active = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  -- This function has no payment verification, so it must only ever grant a
  -- genuinely free plan. Paid plans go through the Stripe/M-Pesa flows.
  v_is_free := COALESCE(v_plan.monthly_price, 0) = 0 AND COALESCE(v_plan.annual_price, 0) = 0;
  IF NOT v_is_free THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paid plans must be activated through checkout.');
  END IF;

  v_actual_amount := 0;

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

-- ---------------------------------------------------------------------------
-- Revoke EXECUTE across the board, then re-grant the minimum each caller needs
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'activate_or_extend_subscription',
        'activate_stripe_subscription',
        'expire_trials',
        'hash_otp',
        'get_user_email',
        'get_user_2fa_status',
        'count_recovery_codes',
        'get_all_2fa_required_users'
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;

  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'activate_subscription',
        'cancel_subscription',
        'get_user_emails',
        'get_user_id_by_email',
        'get_role_2fa_requirements',
        'get_org_members_with_2fa',
        'get_farm_members_with_2fa',
        'is_2fa_verified'
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Pin search_path on remaining SECURITY DEFINER / helper functions
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'log_tag_change','init_farm_thresholds','auto_provision_farm_owner',
        'prevent_last_owner_removal','auto_provision_org_owner','auto_create_org_for_farm',
        'user_has_farm_membership','auto_create_trial_subscription','expire_trials',
        'update_site_settings_timestamp','prevent_last_super_admin_removal',
        'schedule_plan_change','cancel_pending_plan_change','get_user_emails','check_animal_limit'
      )
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', r.sig);
  END LOOP;
END $$;
