-- The worker endpoint must not be callable by the public: it sends real SMS and email.
-- JWT verification is off for it (the scheduler has no user session), so the request
-- carries a bearer token instead. Rather than parking the service-role key in a
-- scheduler job, the dispatcher mints a fresh token on every run and stores only its
-- SHA-256 digest here. Each run overwrites the row, so the previous token stops working
-- the moment the next run starts.

CREATE TABLE IF NOT EXISTS public.marketplace_notification_worker_token (
  id boolean PRIMARY KEY DEFAULT true,
  token_hash text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_notification_worker_token_singleton CHECK (id)
);

ALTER TABLE public.marketplace_notification_worker_token ENABLE ROW LEVEL SECURITY;

-- Deny-by-default: no policy is created, so no client role can read the digest.
-- The worker reaches it with the service-role key, which bypasses row level security.
REVOKE ALL ON public.marketplace_notification_worker_token FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.marketplace_notification_worker_token TO service_role;

-- The worker URL is public information, not a secret; keeping it here avoids
-- hard-coding a project reference into the dispatcher.
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'marketplace_worker_url') THEN
    PERFORM vault.create_secret(
      'https://jnfnoaiacssshqjvzuag.supabase.co/functions/v1/marketplace-notifications',
      'marketplace_worker_url',
      'URL of the marketplace notification worker'
    );
  END IF;
END;
$do$;

CREATE OR REPLACE FUNCTION public.dispatch_marketplace_notifications()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_url text;
  v_token text;
  v_request bigint;
BEGIN
  SELECT decrypted_secret INTO v_url
  FROM vault.decrypted_secrets WHERE name = 'marketplace_worker_url';

  IF v_url IS NULL THEN
    RAISE WARNING 'marketplace notification worker is not configured; skipping this run';
    RETURN NULL;
  END IF;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');

  INSERT INTO marketplace_notification_worker_token (id, token_hash, issued_at)
  VALUES (true, encode(extensions.digest(v_token, 'sha256'), 'hex'), now())
  ON CONFLICT (id) DO UPDATE
    SET token_hash = EXCLUDED.token_hash,
        issued_at = EXCLUDED.issued_at;

  SELECT net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_token
    ),
    timeout_milliseconds := 10000
  ) INTO v_request;

  RETURN v_request;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.dispatch_marketplace_notifications() FROM PUBLIC, anon, authenticated;
