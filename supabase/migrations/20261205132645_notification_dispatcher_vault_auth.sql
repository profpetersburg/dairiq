select cron.alter_job(
 job_id := (select jobid from cron.job where jobname='subscription-notifications-dispatcher'),
 command := $cron$
  select net.http_post(
   url:='https://qggzkwovufvxcqyuxzla.supabase.co/functions/v1/subscription-notifications',
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vet_notification_worker_token')),
   body:='{}'::jsonb
  );
 $cron$
);
