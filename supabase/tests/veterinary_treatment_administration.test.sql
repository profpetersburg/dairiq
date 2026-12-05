-- Treatment administration and withdrawal compliance integration tests.
-- Uses a disposable local Supabase database only.

BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(11);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) VALUES
  ('31000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'withdrawal-owner@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('31000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'withdrawal-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('31000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'withdrawal-outsider@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = replica;

INSERT INTO public.farms (id, name, location, user_id, timezone)
VALUES ('32000000-0000-4000-8000-000000000001', 'Withdrawal Test Farm', 'Nakuru', '31000000-0000-4000-8000-000000000001', 'Africa/Nairobi')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.farm_memberships (farm_id, user_id, role, status)
VALUES ('32000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001', 'FARM_OWNER', 'ACTIVE')
ON CONFLICT (farm_id, user_id) DO NOTHING;

INSERT INTO public.veterinarian_profiles (
  user_id, full_name, registration_number, qualification,
  verification_status, reviewed_by, reviewed_at
) VALUES (
  '31000000-0000-4000-8000-000000000002', 'Withdrawal Test Vet',
  'VET-WITHDRAWAL-002', 'DVM', 'APPROVED',
  '31000000-0000-4000-8000-000000000001', now()
)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.farm_veterinarians (
  farm_id, veterinarian_user_id, relationship_type, status, requested_by
) VALUES (
  '32000000-0000-4000-8000-000000000001',
  '31000000-0000-4000-8000-000000000002',
  'APPOINTMENT', 'ACCEPTED', '31000000-0000-4000-8000-000000000001'
)
ON CONFLICT (farm_id, veterinarian_user_id, relationship_type) DO NOTHING;

INSERT INTO public.animals (id, farm_id, tag, name)
VALUES ('33000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000001', 'WITHDRAWAL-001', 'Withdrawal Test Cow')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.animal_treatments (
  id, farm_id, animal_id, drug_name, dosage, route, status,
  prescribed_by, product_batch_number, withdrawal_days_milk, withdrawal_days_meat
) VALUES
  ('34000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000001', '33000000-0000-4000-8000-000000000001', 'Test antibiotic', '10 ml', 'INJECTION', 'PRESCRIBED', '31000000-0000-4000-8000-000000000002', 'BATCH-001', 5, 7),
  ('34000000-0000-4000-8000-000000000002', '32000000-0000-4000-8000-000000000001', '33000000-0000-4000-8000-000000000001', 'Zero withdrawal product', '5 ml', 'ORAL', 'PRESCRIBED', '31000000-0000-4000-8000-000000000002', 'BATCH-002', 0, 0),
  ('34000000-0000-4000-8000-000000000003', '32000000-0000-4000-8000-000000000001', '33000000-0000-4000-8000-000000000001', 'Cancelled product', '5 ml', 'ORAL', 'CANCELLED', '31000000-0000-4000-8000-000000000002', 'BATCH-003', 2, 3)
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = origin;

SELECT set_config('request.jwt.claim.sub', '31000000-0000-4000-8000-000000000002', true);
SET LOCAL ROLE authenticated;

SELECT lives_ok(
  $$SELECT public.record_treatment_administration(
    '34000000-0000-4000-8000-000000000001',
    '2026-12-03 22:30:00+00'::timestamptz,
    '10', 'ml', 'BATCH-001', 'First recorded dose'
  )$$,
  'approved appointed veterinarian can record an actual treatment administration'
);
SELECT is((SELECT count(*)::integer FROM public.treatment_administrations WHERE treatment_id = '34000000-0000-4000-8000-000000000001'), 1, 'administration event is persisted exactly once');
SELECT is((SELECT count(*)::integer FROM public.animal_withdrawal_periods WHERE source_id = (SELECT id FROM public.treatment_administrations WHERE treatment_id = '34000000-0000-4000-8000-000000000001')), 2, 'milk and meat withdrawal windows are created separately');
SELECT is((SELECT starts_on FROM public.animal_withdrawal_periods WHERE source_type = 'TREATMENT' AND source_table = 'treatment_administrations' AND withdrawal_type = 'MILK' AND animal_id = '33000000-0000-4000-8000-000000000001' ORDER BY created_at DESC LIMIT 1), '2026-12-04'::date, 'withdrawal start date uses Africa Nairobi farm-local calendar date');
SELECT is((SELECT ends_on FROM public.animal_withdrawal_periods WHERE source_type = 'TREATMENT' AND source_table = 'treatment_administrations' AND withdrawal_type = 'MILK' AND animal_id = '33000000-0000-4000-8000-000000000001' ORDER BY created_at DESC LIMIT 1), '2026-12-09'::date, 'milk withdrawal duration is calculated independently');
SELECT is((SELECT ends_on FROM public.animal_withdrawal_periods WHERE source_type = 'TREATMENT' AND source_table = 'treatment_administrations' AND withdrawal_type = 'MEAT' AND animal_id = '33000000-0000-4000-8000-000000000001' ORDER BY created_at DESC LIMIT 1), '2026-12-11'::date, 'meat withdrawal duration is calculated independently');
SELECT lives_ok(
  $$SELECT public.record_treatment_administration('34000000-0000-4000-8000-000000000002', now(), '5', 'ml', 'BATCH-002', 'Zero withdrawal test')$$,
  'zero-day withdrawal treatment can be administered'
);
SELECT is((SELECT count(*)::integer FROM public.animal_withdrawal_periods WHERE source_table = 'treatment_administrations' AND source_id = (SELECT id FROM public.treatment_administrations WHERE treatment_id = '34000000-0000-4000-8000-000000000002' LIMIT 1)), 0, 'zero-day withdrawals do not create compliance windows');
SELECT throws_ok(
  $$SELECT public.record_treatment_administration('34000000-0000-4000-8000-000000000003', now(), '5', 'ml', NULL, NULL)$$,
  '22023', NULL, 'cancelled treatment cannot be administered'
);
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '31000000-0000-4000-8000-000000000003', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$SELECT public.record_treatment_administration('34000000-0000-4000-8000-000000000001', now(), '10', 'ml', NULL, NULL)$$,
  '42501', NULL, 'unrelated user cannot record a treatment administration'
);
SELECT throws_ok(
  $$INSERT INTO public.treatment_administrations (farm_id, treatment_id, animal_id, administered_by) VALUES ('32000000-0000-4000-8000-000000000001', '34000000-0000-4000-8000-000000000001', '33000000-0000-4000-8000-000000000001', auth.uid())$$,
  '42501', NULL, 'authenticated users cannot bypass the administration RPC with direct inserts'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
