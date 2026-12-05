select case when not exists (select 1 from vault.secrets where name='vet_notification_worker_token')
 then vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'vet_notification_worker_token','Internal authentication token for the veterinary notification dispatcher')
 else null end;

create or replace function public.verify_vet_notification_worker_token(p_token text)
returns boolean language sql security definer set search_path = ''
as $$
 select coalesce(exists(select 1 from vault.decrypted_secrets where name='vet_notification_worker_token' and decrypted_secret=p_token),false);
$$;
revoke all on function public.verify_vet_notification_worker_token(text) from public,anon,authenticated;
grant execute on function public.verify_vet_notification_worker_token(text) to service_role;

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
