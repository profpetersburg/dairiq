DO $$
BEGIN
  PERFORM cron.alter_job(
    job_id := (SELECT jobid FROM cron.job WHERE jobname='subscription-notifications-dispatcher'),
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
END;
$$;