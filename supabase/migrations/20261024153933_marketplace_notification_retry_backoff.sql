-- A transient provider outage must not permanently drop a queued notification.
-- FAILED rows become eligible again after a backoff window, bounded by the same
-- attempts ceiling the claim already enforces, so a permanently broken address
-- still stops after five tries.

CREATE OR REPLACE FUNCTION public.claim_marketplace_notifications(p_limit integer DEFAULT 50)
RETURNS SETOF marketplace_notifications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_batch integer := least(greatest(coalesce(p_limit, 50), 1), 200);
BEGIN
  IF current_user <> 'service_role' AND NOT is_platform_admin() THEN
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
  IF current_user <> 'service_role' AND NOT is_platform_admin() THEN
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
    -- Push the next attempt out so a failing provider is not hammered once a minute.
    scheduled_for = CASE
      WHEN p_status = 'FAILED' AND attempts < 5
        THEN now() + (attempts * interval '5 minutes')
      ELSE scheduled_for
    END
  WHERE id = p_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.claim_marketplace_notifications(integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_marketplace_notification(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_marketplace_notifications(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_marketplace_notification(uuid, text, text, text) TO service_role;

CREATE INDEX IF NOT EXISTS idx_marketplace_notifications_due
  ON public.marketplace_notifications (scheduled_for)
  WHERE status IN ('PENDING', 'FAILED');
