-- Veterinary event email outbox security, queueing and deduplication assertions.
BEGIN;
SELECT plan(7);
INSERT INTO auth.users (
 id, instance_id, aud, role, email, encrypted_password,
 email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
 '11000000-0000-4000-8000-000000000013',
 '00000000-0000-0000-0000-000000000000',
 'authenticated','authenticated','vet-email-test@vet-test.invalid','',
 now(),'{}'::jsonb,'{}'::jsonb,now(),now()
) ON CONFLICT (id) DO NOTHING;
INSERT INTO public.veterinarian_profiles(user_id,full_name,registration_number,qualification)
VALUES ('11000000-0000-4000-8000-000000000013','Email Outbox Test Vet','VET-EMAIL-013','DVM')
ON CONFLICT (user_id) DO NOTHING;
SELECT has_table('public','vet_email_outbox','Veterinary event email outbox exists');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid='public.vet_email_outbox'::regclass),'Outbox has RLS enabled');
SELECT ok(NOT has_table_privilege('anon','public.vet_email_outbox','SELECT') AND NOT has_table_privilege('authenticated','public.vet_email_outbox','SELECT'),'Browser roles cannot read the email outbox');
SELECT lives_ok($$SELECT public.queue_vet_email_notification('11000000-0000-4000-8000-000000000013','test_event','Test notification','Test only','vet-email-outbox-test-dedupe')$$,'Queue helper accepts a veterinarian recipient');
SELECT is((SELECT count(*) FROM public.vet_email_outbox WHERE dedupe_key='vet-email-outbox-test-dedupe'),1::bigint,'First event creates one outbox row');
SELECT lives_ok($$SELECT public.queue_vet_email_notification('11000000-0000-4000-8000-000000000013','test_event','Test notification','Duplicate','vet-email-outbox-test-dedupe')$$,'Duplicate event is safely ignored');
SELECT is((SELECT count(*) FROM public.vet_email_outbox WHERE dedupe_key='vet-email-outbox-test-dedupe'),1::bigint,'Duplicate does not create a second email');
SELECT * FROM finish();
ROLLBACK;
