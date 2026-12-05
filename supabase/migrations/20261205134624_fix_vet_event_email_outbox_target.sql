-- Correct the final event notification queue target.
-- The legacy vet_subscription_notifications table is subscription-scoped and
-- requires subscription_id; event emails must use the independent outbox.
create or replace function public.queue_vet_email_notification(
  p_user_id uuid,
  p_event_type text,
  p_subject text,
  p_body text,
  p_dedupe_key text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or p_event_type is null or p_subject is null or p_dedupe_key is null then
    return;
  end if;

  insert into public.vet_email_outbox(
    user_id, event_type, channel, subject, body,
    status, attempts, dedupe_key, scheduled_for
  )
  values (
    p_user_id,
    left(p_event_type, 100),
    'EMAIL',
    left(p_subject, 200),
    left(coalesce(p_body, ''), 2000),
    'PENDING',
    0,
    left(p_dedupe_key, 250),
    now()
  )
  on conflict (dedupe_key) do nothing;
end;
$$;

revoke all on function public.queue_vet_email_notification(uuid,text,text,text,text)
  from public, anon, authenticated;
