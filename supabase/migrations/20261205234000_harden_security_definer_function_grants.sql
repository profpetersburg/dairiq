BEGIN;
-- Trigger entry points are not callable as application RPCs. Existing triggers
-- continue to execute; only direct client execution is removed.
REVOKE ALL ON FUNCTION public.alert_supplier_payout_account_change() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.alert_supplier_payout_change() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.alert_supplier_stock_change() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.notify_delivery_assignment() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.notify_driver_invite() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.notify_order_status_change() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.notify_supplier_decision() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.trg_adi_notify() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.trg_awp_notify() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.trg_vcm_after_message() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.trg_vsr_notify() FROM PUBLIC,anon,authenticated;

-- Subscription queue creation and lifecycle mutation are trusted backend work.
REVOKE ALL ON FUNCTION public.enqueue_subscription_notification(uuid,uuid,text,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_subscription_notification(uuid,uuid,text,text,text,text,text,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.process_subscription_lifecycle() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.process_subscription_lifecycle() TO service_role;

-- Access/entitlement helpers are authenticated-only; callers still get the
-- same boolean/UUID contracts after sign-in.
REVOKE ALL ON FUNCTION public.check_subscription_entitlement(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.check_subscription_entitlement(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.farm_org_id(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farm_org_id(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.has_active_subscription(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.has_active_subscription(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.is_org_manager(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.is_org_manager(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.is_platform_2fa_required(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.is_platform_2fa_required(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.is_user_2fa_required(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.is_user_2fa_required(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.user_has_farm_access(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.user_has_farm_access(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.user_has_farm_access_with_subscription(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.user_has_farm_access_with_subscription(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.user_has_farm_membership(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.user_has_farm_membership(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.user_has_org_access(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.user_has_org_access(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.user_is_farm_admin(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.user_is_farm_admin(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.vet_profiles_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=public
AS $$
BEGIN
  NEW.updated_at=now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vet_profiles_touch() FROM PUBLIC,anon,authenticated;
COMMIT;