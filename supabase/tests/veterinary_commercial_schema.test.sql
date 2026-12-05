-- Veterinary billing foundation schema/security assertions.
-- Runs only against the disposable local Supabase database in CI.

BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(19);

SELECT has_table('public', 'vet_platform_settings', 'global veterinary pricing settings exist');
SELECT has_table('public', 'vet_billing_accounts', 'individual and clinic billing accounts exist');
SELECT has_table('public', 'vet_subscriptions', 'veterinary subscriptions exist');
SELECT has_table('public', 'vet_consultation_invoices', 'consultation invoices exist');
SELECT has_table('public', 'vet_payment_transactions', 'veterinary payment transactions exist');
SELECT has_table('public', 'vet_payout_ledger', 'veterinarian payout ledger exists');

SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_platform_settings'::regclass), 'pricing settings use RLS');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_billing_accounts'::regclass), 'billing accounts use RLS');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_subscriptions'::regclass), 'vet subscriptions use RLS');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_consultation_invoices'::regclass), 'consultation invoices use RLS');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_payment_transactions'::regclass), 'payment transactions use RLS');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_payout_ledger'::regclass), 'payout ledger uses RLS');

SELECT ok(NOT has_table_privilege('authenticated', 'public.vet_consultation_invoices', 'INSERT'), 'authenticated clients cannot issue invoices directly');
SELECT ok(NOT has_table_privilege('authenticated', 'public.vet_payment_transactions', 'UPDATE'), 'authenticated clients cannot confirm or alter payment transactions');
SELECT ok(NOT has_table_privilege('authenticated', 'public.vet_payout_ledger', 'UPDATE'), 'authenticated clients cannot mark payouts as paid');
SELECT ok(has_table_privilege('authenticated', 'public.vet_platform_settings', 'SELECT'), 'authenticated clients can read published pricing settings');
SELECT ok(EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'vet_payment_transactions' AND indexdef ILIKE '%UNIQUE%provider_reference%'), 'provider payment references are unique');
SELECT ok(NOT has_function_privilege('authenticated', 'public.issue_vet_consultation_invoice(uuid,uuid,numeric,timestamptz)', 'EXECUTE'), 'authenticated clients cannot issue invoices');
SELECT ok(has_function_privilege('service_role', 'public.issue_vet_consultation_invoice(uuid,uuid,numeric,timestamptz)', 'EXECUTE'), 'trusted service role can issue consultation invoices');

SELECT * FROM finish();
ROLLBACK;
