-- Schedule durable Modela lifecycle polling when the two Vault secrets exist.
-- Required Vault secrets:
--   project_url                    e.g. https://<project-ref>.supabase.co
--   modela_lifecycle_worker_secret same value as Edge Function secret MODELA_LIFECYCLE_WORKER_SECRET
-- The migration deliberately skips scheduling if secrets are not present.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $schedule$
DECLARE
  v_project_url text;
  v_worker_secret text;
  v_job_id bigint;
BEGIN
  SELECT decrypted_secret INTO v_project_url
  FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_worker_secret
  FROM vault.decrypted_secrets WHERE name = 'modela_lifecycle_worker_secret' LIMIT 1;

  IF COALESCE(v_project_url, '') = '' OR COALESCE(v_worker_secret, '') = '' THEN
    RAISE NOTICE 'Modela lifecycle worker not scheduled: configure project_url and modela_lifecycle_worker_secret in Vault, then rerun this migration or schedule the job manually.';
    RETURN;
  END IF;

  SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'modela-lifecycle-sync' LIMIT 1;
  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;

  PERFORM cron.schedule(
    'modela-lifecycle-sync',
    '* * * * *',
    $job$
      SELECT net.http_post(
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1)
          || '/functions/v1/modela-lifecycle-worker',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-modela-worker-secret',
          (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'modela_lifecycle_worker_secret' LIMIT 1)
        ),
        body := '{}'::jsonb
      );
    $job$
  );
END;
$schedule$;
