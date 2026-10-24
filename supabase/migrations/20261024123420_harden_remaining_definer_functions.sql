-- SECURITY FIX (hardening)
-- Remove the public (anon) surface from every remaining SECURITY DEFINER
-- function that does not need it, and remove EXECUTE entirely from trigger
-- functions (they fire from the database, never from the API).
--
-- The predicate helpers (is_platform_admin, is_org_manager, user_has_*,
-- is_*_2fa_required) are deliberately left callable: row level security
-- policies reference them, so they must be executable by the roles the
-- policies apply to. They only ever read the caller's own membership, so
-- they leak nothing.

DO $$
DECLARE
  r record;
BEGIN
  -- Trigger-only functions: no API caller should ever invoke these.
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'auto_create_org_for_farm','auto_create_trial_subscription',
        'auto_provision_farm_owner','auto_provision_org_owner',
        'check_animal_limit','init_farm_thresholds','log_tag_change',
        'prevent_last_owner_removal','prevent_last_super_admin_removal',
        'recalc_ration_cost','reverse_feed_stock_on_delete',
        'update_2fa_settings_updated_at','update_feed_stock_on_insert',
        'update_feed_stock_on_update','update_payments_updated_at',
        'update_site_settings_timestamp'
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;

  -- Client-called functions: signed-in users only, never the public anon key.
  -- Each performs its own authorization check internally.
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'accept_farm_invitation','cancel_pending_plan_change','schedule_plan_change',
        'get_platform_stats','get_platform_users_with_email',
        'set_all_platform_2fa_required','set_farm_member_2fa_required',
        'set_org_member_2fa_required','set_platform_2fa_required','set_role_2fa_required'
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END $$;
