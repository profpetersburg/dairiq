-- FIX (second attempt): the guard must detect "called by the payment/worker service",
-- not a specific role name.
--
-- The previous attempts read current_user and session_user. Neither works:
--   * inside a SECURITY DEFINER function, current_user is the function owner (postgres)
--   * PostgREST authenticates as `authenticator` and then SET ROLE service_role, which
--     changes current_user but leaves session_user as `authenticator`
-- So the queue could never be drained.
--
-- The rest of this codebase already answers this question the same way
-- record_marketplace_payment does: a signed-in user has an auth.uid(), a service call
-- does not. That check is correct here and consistent with the existing style.
-- The real boundary is the EXECUTE grant, which is revoked from anon and authenticated.

CREATE OR REPLACE FUNCTION public.claim_marketplace_notifications(p_limit integer DEFAULT 50)
RETURNS SETOF marketplace_notifications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_batch integer := least(greatest(coalesce(p_limit, 50), 1), 200);
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  UPDATE marketplace_notifications n SET
    status = 'PENDING',
    attempts = n.attempts + 1
  WHERE n.id IN (
    SELECT id FROM marketplace_notifications
    WHERE status IN ('PENDING', 'FAILED')
      AND scheduled_for <= now()
      AND attempts < 5
    ORDER BY scheduled_for
    LIMIT v_batch
    FOR UPDATE SKIP LOCKED
  )
  RETURNING n.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_marketplace_notification(
  p_id uuid,
  p_status text,
  p_provider_ref text DEFAULT NULL,
  p_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('SENT', 'SKIPPED', 'FAILED') THEN
    RAISE EXCEPTION 'Unknown completion status' USING ERRCODE = '22023';
  END IF;

  UPDATE marketplace_notifications SET
    status = p_status,
    provider_ref = COALESCE(p_provider_ref, provider_ref),
    last_error = CASE WHEN p_status = 'SENT' THEN NULL ELSE p_error END,
    sent_at = CASE WHEN p_status = 'SENT' THEN now() ELSE sent_at END,
    scheduled_for = CASE
      WHEN p_status = 'FAILED' AND attempts < 5
        THEN now() + (attempts * interval '5 minutes')
      ELSE scheduled_for
    END
  WHERE id = p_id;
END;
$function$;

-- The nightly retention jobs run from pg_cron with no user session, so the previous
-- is_platform_admin() guard aborted them every night. A platform admin may still run
-- them by hand; EXECUTE stays revoked from anon and authenticated.
CREATE OR REPLACE FUNCTION public.prune_delivery_locations(p_dry_run boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_days integer;
  v_removed integer;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only the retention job or a platform administrator may prune location history'
      USING ERRCODE = '42501';
  END IF;

  SELECT location_retention_days INTO v_days
  FROM marketplace_delivery_settings WHERE id;

  v_days := COALESCE(v_days, 30);

  IF p_dry_run THEN
    SELECT count(*)::integer INTO v_removed
    FROM delivery_location_updates
    WHERE recorded_at < now() - make_interval(days => v_days);
    RETURN v_removed;
  END IF;

  DELETE FROM delivery_location_updates
  WHERE recorded_at < now() - make_interval(days => v_days);

  GET DIAGNOSTICS v_removed = ROW_COUNT;

  PERFORM log_marketplace_audit(
    'DELIVERY_LOCATIONS_PRUNED', 'delivery_location_updates', NULL, NULL,
    NULL, jsonb_build_object('removed', v_removed, 'retention_days', v_days), NULL
  );

  RETURN v_removed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prune_marketplace_notifications(p_dry_run boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_removed integer;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only the retention job or a platform administrator may prune notifications'
      USING ERRCODE = '42501';
  END IF;

  IF p_dry_run THEN
    SELECT count(*)::integer INTO v_removed
    FROM marketplace_notifications
    WHERE created_at < now() - interval '180 days';
    RETURN v_removed;
  END IF;

  DELETE FROM marketplace_notifications
  WHERE created_at < now() - interval '180 days';

  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.claim_marketplace_notifications(integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_marketplace_notification(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prune_delivery_locations(boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prune_marketplace_notifications(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_marketplace_notifications(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_marketplace_notification(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.prune_delivery_locations(boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.prune_marketplace_notifications(boolean) TO service_role;
