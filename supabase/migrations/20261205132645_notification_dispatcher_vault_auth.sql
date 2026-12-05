/* Keep the notification dispatcher authentication and schedule idempotently configured. */
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name='vet_notification_worker_token') THEN
    PERFORM vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'vet_notification_worker_token',
      'Internal token for the DairiQ notification dispatcher'
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_vet_notification_worker_token(p_token text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name='vet_notification_worker_token'
      AND decrypted_secret=p_token
  ), false);
$$;
REVOKE ALL ON FUNCTION public.verify_vet_notification_worker_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_vet_notification_worker_token(text) TO service_role;

DO $$
DECLARE v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id FROM cron.job WHERE jobname='subscription-notifications-dispatcher';
  IF v_job_id IS NULL THEN
    PERFORM cron.schedule(
      'subscription-notifications-dispatcher',
      '*/5 * * * *',
      $job$
        SELECT net.http_post(
          url := 'https://jnfnoaiacssshqjvzuag.supabase.co/functions/v1/subscription-notifications',
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'Authorization','Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='vet_notification_worker_token')
          ),
          body := '{}'::jsonb,
        timeout_milliseconds := 30000
        );
      $job$
    );
  ELSE
    PERFORM cron.alter_job(
      job_id := v_job_id,
      schedule := '*/5 * * * *',
      command := $job$
        SELECT net.http_post(
          url := 'https://jnfnoaiacssshqjvzuag.supabase.co/functions/v1/subscription-notifications',
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'Authorization','Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='vet_notification_worker_token')
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000
        );
      $job$
    );
  END IF;
END;
$$;
