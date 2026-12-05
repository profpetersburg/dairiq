create table if not exists public.vet_email_outbox (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 event_type text not null,
 channel text not null default 'EMAIL' check (channel='EMAIL'),
 subject text not null,
 body text not null,
 status text not null default 'PENDING' check (status in ('PENDING','PROCESSING','SENT','FAILED','SKIPPED')),
 attempts integer not null default 0 check (attempts >= 0),
 last_error text,
 dedupe_key text not null unique,
 scheduled_for timestamptz not null default now(),
 claimed_at timestamptz,
 sent_at timestamptz,
 provider_ref text,
 created_at timestamptz not null default now()
);
alter table public.vet_email_outbox enable row level security;
revoke all on public.vet_email_outbox from public, anon, authenticated;
grant all on public.vet_email_outbox to service_role;
create index if not exists idx_vet_email_outbox_queue on public.vet_email_outbox(status,scheduled_for,created_at);
create index if not exists idx_vet_email_outbox_stale_claims on public.vet_email_outbox(status,claimed_at) where status='PROCESSING';
create or replace function public.queue_vet_email_notification(p_user_id uuid,p_event_type text,p_subject text,p_body text,p_dedupe_key text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
 if p_user_id is null or p_event_type is null or p_subject is null or p_dedupe_key is null then return; end if;
 insert into public.vet_email_outbox(user_id,event_type,channel,subject,body,status,attempts,dedupe_key,scheduled_for)
 values(p_user_id,left(p_event_type,100),'EMAIL',left(p_subject,200),left(coalesce(p_body,''),2000),'PENDING',0,left(p_dedupe_key,250),now())
 on conflict(dedupe_key) do nothing;
end; $$;
revoke all on function public.queue_vet_email_notification(uuid,text,text,text,text) from public,anon,authenticated;
create index if not exists idx_vet_email_outbox_user on public.vet_email_outbox(user_id,created_at desc);
