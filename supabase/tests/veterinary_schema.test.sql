-- Run with: supabase test db
-- These catalog-level tests require the veterinary migrations to have been applied
-- to the disposable local Supabase database first.
BEGIN;
SET LOCAL search_path = public, extensions;

SELECT plan(18);

SELECT has_table('public', 'vet_clinics', 'clinic table exists');
SELECT has_table('public', 'vet_clinic_memberships', 'clinic memberships table exists');
SELECT has_table('public', 'vet_clinic_branches', 'clinic branches table exists');
SELECT has_table('public', 'vet_clinical_amendments', 'clinical amendment ledger exists');
SELECT has_table('public', 'treatment_administrations', 'treatment administration table exists');
SELECT has_table('public', 'animal_withdrawal_periods', 'withdrawal periods table exists');

SELECT has_column('public', 'farms', 'timezone', 'farms have a local timezone');
SELECT has_column('public', 'animal_treatments', 'withdrawal_days_milk', 'milk withdrawal duration is stored');
SELECT has_column('public', 'animal_treatments', 'withdrawal_days_meat', 'meat withdrawal duration is stored');

SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_clinics'::regclass), 'clinic RLS is enabled');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_clinic_memberships'::regclass), 'clinic membership RLS is enabled');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.vet_clinical_amendments'::regclass), 'amendment ledger RLS is enabled');

SELECT ok(to_regprocedure('public.create_vet_clinic(text,text,text,text,text,text,text,text)') IS NOT NULL, 'clinic creation RPC exists');
SELECT ok(to_regprocedure('public.record_treatment_administration(uuid,timestamp with time zone,text,text,text,text)') IS NOT NULL, 'treatment administration RPC exists');
SELECT ok(to_regprocedure('public.record_vet_clinical_amendment(text,uuid,jsonb,jsonb,text)') IS NOT NULL, 'clinical amendment RPC exists');
SELECT ok(to_regprocedure('public.save_vet_consultation(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)') IS NOT NULL, 'consultation save RPC exists');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_trigger
  WHERE tgrelid = 'public.vet_clinic_memberships'::regclass
    AND tgname = 'trg_guard_vet_clinic_membership_changes'
    AND NOT tgisinternal
), 'clinic membership guard trigger exists');

SELECT ok(NOT has_table_privilege('authenticated', 'public.treatment_administrations', 'INSERT'), 'authenticated clients cannot directly insert treatment administrations');

SELECT * FROM finish();
ROLLBACK;
