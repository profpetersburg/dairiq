-- Veterinary payout STP security and configuration assertions.
BEGIN;
SELECT plan(10);
SELECT has_table('public','vet_payout_stp_audit','STP decisions are auditable');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid='public.vet_payout_stp_audit'::regclass),'STP audit table has RLS enabled');
SELECT ok(NOT has_table_privilege('authenticated','public.vet_payout_stp_audit','SELECT'),'vets cannot read internal STP audit records directly');
SELECT ok(NOT has_table_privilege('authenticated','public.vet_payout_stp_audit','INSERT'),'vets cannot forge STP audit records');
SELECT ok(has_function_privilege('authenticated','public.claim_vet_payout_request_stp(uuid)','EXECUTE'),'authenticated users can request an STP eligibility decision');
SELECT ok(NOT has_function_privilege('anon','public.claim_vet_payout_request_stp(uuid)','EXECUTE'),'anonymous users cannot invoke STP');
SELECT ok(NOT has_function_privilege('authenticated','public.update_vet_payout_stp_settings(boolean,numeric,numeric,integer,integer)','EXECUTE'),'clients cannot call internal STP settings RPC directly');
SELECT ok(NOT has_function_privilege('anon','public.update_vet_payout_stp_settings(boolean,numeric,numeric,integer,integer)','EXECUTE'),'anonymous users cannot change STP settings');
SELECT ok((SELECT NOT payout_stp_enabled AND payout_stp_max_single=20000 AND payout_stp_daily_limit=100000 AND payout_stp_max_daily_count=10 AND payout_stp_min_destination_age_hours=24 FROM public.vet_platform_settings WHERE id=1),'STP starts disabled with conservative limits');
SELECT ok((SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid='public.claim_vet_payout_request_stp(uuid)'::regprocedure),'STP claim RPC is security definer with pinned empty search_path');
SELECT * FROM finish();
ROLLBACK;
