do $$
begin
 if not exists (select 1 from vault.secrets where name='vet_notification_worker_token') then
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'vet_notification_worker_token','Internal authentication token for the veterinary notification dispatcher');
 end if;
end $$;
create or replace function public.verify_vet_notification_worker_token(p_token text)
returns boolean language sql security definer set search_path = ''
as $$
 select coalesce(exists(select 1 from vault.decrypted_secrets where name='vet_notification_worker_token' and decrypted_secret=p_token),false);
$$;
revoke all on function public.verify_vet_notification_worker_token(text) from public,anon,authenticated;
grant execute on function public.verify_vet_notification_worker_token(text) to service_role;
do $
declare v_job_id bigint;
begin
 select jobid into v_job_id from cron.job where jobname='subscription-notifications-dispatcher';
 if v_job_id is null then raise exception 'subscription-notifications-dispatcher cron job is missing'; end if;
 perform cron.alter_job(job_id:=v_job_id,command:=$cron$
  select net.http_post(
   url:='https://qggzkwovufvxcqyuxzla.supabase.co/functions/v1/subscription-notifications',
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vet_notification_worker_token')),
   body:='{}'::jsonb
  );
 $cron$);
end $;