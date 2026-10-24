-- Scheduling for the marketplace background jobs. pg_cron is already installed and
-- runs as the job owner, so the dispatcher is SECURITY DEFINER and reachable only by
-- that owner: no signed-in user can trigger a send run.
--
-- The worker URL and its bearer token are read from Vault rather than stored in this
-- file, so the service-role key is never committed to the repository. When the secrets
-- are absent the dispatcher logs a warning and returns, which keeps the schedule safe
-- to create before the environment is configured.

CREATE OR REPLACE FUNCTION public.dispatch_marketplace_notifications()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_url text;
  v_key text;
  v_request bigint;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'marketplace_worker_url';
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'service_role_key';

  IF v_url IS NULL OR v_key IS NULL THEN
    RAISE WARNING 'marketplace notification worker is not configured; skipping this run';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    timeout_milliseconds := 10000
  ) INTO v_request;

  RETURN v_request;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.dispatch_marketplace_notifications() FROM PUBLIC, anon, authenticated;

-- Drain the outbox every minute; retry backoff is handled inside the queue itself.
SELECT cron.schedule(
  'marketplace-notification-worker',
  '* * * * *',
  $$SELECT public.dispatch_marketplace_notifications();$$
);

-- Location traces are retained for a short window; the prune job enforces it daily.
SELECT cron.schedule(
  'marketplace-prune-delivery-locations',
  '30 2 * * *',
  $$SELECT public.prune_delivery_locations(false);$$
);

-- Notification history is kept for 180 days for support and audit.
SELECT cron.schedule(
  'marketplace-prune-notifications',
  '45 2 * * *',
  $$SELECT public.prune_marketplace_notifications(false);$$
);
