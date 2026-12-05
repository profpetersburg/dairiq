-- Vet event email outbox: verifies durable queueing and idempotent deduplication.
begin;
do $$
declare v_user uuid; v_key text := 'test-vet-email-outbox-' || gen_random_uuid()::text; v_count integer;
begin
  select user_id into v_user from public.veterinarian_profiles order by created_at desc limit 1;
  if v_user is null then raise exception 'No veterinarian profile available for outbox test'; end if;
  perform public.queue_vet_email_notification(v_user,'test_event','Test notification','Test-only notification; transaction will roll back.',v_key);
  select count(*) into v_count from public.vet_subscription_notifications where dedupe_key=v_key and user_id=v_user and channel='EMAIL' and status='PENDING';
  if v_count <> 1 then raise exception 'Expected exactly one queued notification, got %',v_count; end if;
  perform public.queue_vet_email_notification(v_user,'test_event','Test notification','Duplicate test notification.',v_key);
  select count(*) into v_count from public.vet_subscription_notifications where dedupe_key=v_key;
  if v_count <> 1 then raise exception 'Dedupe failed; expected one row, got %',v_count; end if;
end $$;
rollback;