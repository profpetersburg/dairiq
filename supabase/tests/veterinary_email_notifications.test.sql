-- Veterinary event email outbox security, queueing and deduplication assertions.
BEGIN;
SELECT plan(7);
SELECT has_table('public','vet_email_outbox','Veterinary event email outbox exists');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid='public.vet_email_outbox'::regclass),'Outbox has RLS enabled');
SELECT ok(NOT has_table_privilege('anon','public.vet_email_outbox','SELECT') AND NOT has_table_privilege('authenticated','public.vet_email_outbox','SELECT'),'Browser roles cannot read the email outbox');
SELECT lives_ok($$SELECT public.queue_vet_email_notification((SELECT user_id FROM public.veterinarian_profiles ORDER BY created_at DESC LIMIT 1),'test_event','Test notification','Test only','vet-email-outbox-test-dedupe')$$,'Queue helper accepts an authenticated veterinarian recipient');
SELECT is((SELECT count(*) FROM public.vet_email_outbox WHERE dedupe_key='vet-email-outbox-test-dedupe'),1::bigint,'First event creates one outbox row');
SELECT lives_ok($$SELECT public.queue_vet_email_notification((SELECT user_id FROM public.veterinarian_profiles ORDER BY created_at DESC LIMIT 1),'test_event','Test notification','Duplicate','vet-email-outbox-test-dedupe')$$,'Duplicate event is safely ignored');
SELECT is((SELECT count(*) FROM public.vet_email_outbox WHERE dedupe_key='vet-email-outbox-test-dedupe'),1::bigint,'Duplicate does not create a second email');
SELECT * FROM finish();
ROLLBACK;
