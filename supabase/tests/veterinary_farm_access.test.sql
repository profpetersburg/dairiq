-- Farm-level veterinary access integration tests.
-- Exercises the actual authenticated RLS policies and consultation RPC in the
-- disposable Supabase database. No production data is touched.

BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(30);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) VALUES
  ('11000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'farm-owner@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'farm-staff@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'approved-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pending-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'unverified-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'unrelated-user@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'platform-admin@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000008', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'second-farm-owner@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'revoked-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11000000-0000-4000-8000-000000000010', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ended-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

-- Seed immutable fixtures with trigger execution suppressed. Assertions below
-- run as authenticated users with normal RLS and trigger behaviour.
SET LOCAL session_replication_role = replica;

INSERT INTO public.farms (id, name, location, user_id) VALUES
  ('21000000-0000-4000-8000-000000000001', 'Vet Access Test Farm', 'Nakuru', '11000000-0000-4000-8000-000000000001'),
  ('21000000-0000-4000-8000-000000000002', 'Separate Test Farm', 'Eldoret', '11000000-0000-4000-8000-000000000008')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.farm_memberships (farm_id, user_id, role, status) VALUES
  ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 'FARM_OWNER', 'ACTIVE'),
  ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002', 'STAFF', 'ACTIVE'),
  ('21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000008', 'FARM_OWNER', 'ACTIVE')
ON CONFLICT (farm_id, user_id) DO NOTHING;

INSERT INTO public.platform_users (user_id, platform_role)
VALUES ('11000000-0000-4000-8000-000000000007', 'SUPER_ADMIN')
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.veterinarian_profiles (
  user_id, full_name, registration_number, qualification, verification_status,
  reviewed_by, reviewed_at
) VALUES
  ('11000000-0000-4000-8000-000000000003', 'Approved Test Vet', 'VET-TEST-003', 'DVM', 'APPROVED', '11000000-0000-4000-8000-000000000007', now()),
  ('11000000-0000-4000-8000-000000000004', 'Pending Relationship Vet', 'VET-TEST-004', 'DVM', 'APPROVED', '11000000-0000-4000-8000-000000000007', now()),
  ('11000000-0000-4000-8000-000000000005', 'Unverified Test Vet', 'VET-TEST-005', 'DVM', 'DRAFT', NULL, NULL),
  ('11000000-0000-4000-8000-000000000009', 'Revoked Test Vet', 'VET-TEST-009', 'DVM', 'APPROVED', '11000000-0000-4000-8000-000000000007', now()),
  ('11000000-0000-4000-8000-000000000010', 'Ended Test Vet', 'VET-TEST-010', 'DVM', 'APPROVED', '11000000-0000-4000-8000-000000000007', now())
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.farm_veterinarians (
  farm_id, veterinarian_user_id, relationship_type, status, requested_by
) VALUES
  ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003', 'APPOINTMENT', 'ACCEPTED', '11000000-0000-4000-8000-000000000001'),
  ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000004', 'APPOINTMENT', 'PENDING', '11000000-0000-4000-8000-000000000001'),
  ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000005', 'APPOINTMENT', 'ACCEPTED', '11000000-0000-4000-8000-000000000001'),
  ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000009', 'APPOINTMENT', 'REVOKED', '11000000-0000-4000-8000-000000000001'),
  ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000010', 'APPOINTMENT', 'ENDED', '11000000-0000-4000-8000-000000000001')
ON CONFLICT (farm_id, veterinarian_user_id, relationship_type) DO NOTHING;

INSERT INTO public.animals (id, farm_id, tag, name) VALUES
  ('22000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', 'VET-001', 'Test Cow One'),
  ('22000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000002', 'VET-002', 'Test Cow Two')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.health_events (id, farm_id, animal_id, date, event_type, description, vet, status)
VALUES
  ('23000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', CURRENT_DATE, 'Routine Check', 'Seeded health event', 'Test Vet', 'Complete')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.vet_consultations (
  id, farm_id, veterinarian_user_id, animal_id, scheduled_at, reason, status, created_by
) VALUES
  ('24000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003', '22000000-0000-4000-8000-000000000001', now() - interval '1 hour', 'Mastitis assessment', 'SCHEDULED', '11000000-0000-4000-8000-000000000003'),
  ('24000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003', '22000000-0000-4000-8000-000000000001', now() - interval '2 hours', 'Unauthorised completion test', 'SCHEDULED', '11000000-0000-4000-8000-000000000003')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.animal_diagnoses (id, farm_id, animal_id, consultation_id, diagnosis, severity, notes, diagnosed_by)
VALUES ('25000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000001', 'Test mastitis', 'MODERATE', 'Fixture', '11000000-0000-4000-8000-000000000003')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.animal_treatments (id, farm_id, animal_id, consultation_id, drug_name, dosage, status, prescribed_by, withdrawal_days_milk, withdrawal_days_meat)
VALUES ('26000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000001', 'Test medicine', '10 ml', 'PRESCRIBED', '11000000-0000-4000-8000-000000000003', 3, 7)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.animal_vaccinations (id, farm_id, animal_id, consultation_id, vaccine_name, vaccination_date, vaccinated_by)
VALUES ('27000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000001', 'Test vaccine', CURRENT_DATE, '11000000-0000-4000-8000-000000000003')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.animal_procedures (id, farm_id, animal_id, consultation_id, procedure_type, procedure_date, performed_by)
VALUES ('28000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000001', 'Test procedure', CURRENT_DATE, '11000000-0000-4000-8000-000000000003')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.animal_lab_results (id, farm_id, animal_id, consultation_id, test_name, requested_at, result_text)
VALUES ('29000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000001', 'Test laboratory panel', now(), 'Normal')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.animal_health_followups (id, farm_id, consultation_id, animal_id, assigned_vet_user_id, followup_type, due_date, instructions, status)
VALUES ('2a000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '24000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003', 'RECHECK', CURRENT_DATE + 7, 'Test follow-up', 'PENDING')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.animal_withdrawal_periods (id, farm_id, animal_id, withdrawal_type, starts_on, ends_on, source_type, source_id, source_table, consultation_id, notes)
VALUES ('2b000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', 'MILK', CURRENT_DATE, CURRENT_DATE + 3, 'TREATMENT', '26000000-0000-4000-8000-000000000001', 'animal_treatments', '24000000-0000-4000-8000-000000000001', 'Test withdrawal')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.treatment_administrations (id, farm_id, treatment_id, animal_id, administered_by, administered_at, dose_given, dose_unit, product_batch_number)
VALUES ('2c000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '26000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003', now(), '10', 'ml', 'TEST-BATCH')
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = origin;

-- Access helper decisions: membership, approval, acceptance and superadmin.
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001'), true, 'farm owner has farm access');
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002'), true, 'active farm staff has farm access');
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003'), true, 'approved and accepted veterinarian has farm access');
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000004'), false, 'pending farm relationship does not grant access');
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000005'), false, 'unverified veterinarian does not gain access from acceptance');
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000009'), false, 'revoked farm relationship removes veterinarian access');
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000010'), false, 'ended farm relationship removes veterinarian access');
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000006'), false, 'unrelated user has no farm access');
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000007'), true, 'platform superadmin has support access');

-- The optional user-id parameter must not become a cross-user access oracle.
SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000006', true);
SET LOCAL ROLE authenticated;
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003'), false, 'ordinary authenticated user cannot probe another users farm access');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000007', true);
SET LOCAL ROLE authenticated;
SELECT is(public.vet_has_farm_access('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003'), true, 'platform superadmin may perform explicit farm access checks');
RESET ROLE;

-- Approved veterinarian can read the animal and legacy health timeline, but
-- cannot write to either legacy table directly.
SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::integer FROM public.animals WHERE id = '22000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read farm animal');
SELECT is((SELECT count(*)::integer FROM public.health_events WHERE id = '23000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read farm health timeline');
SELECT is((SELECT count(*)::integer FROM public.animal_diagnoses WHERE id = '25000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read animal diagnoses');
SELECT is((SELECT count(*)::integer FROM public.animal_treatments WHERE id = '26000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read prescribed treatments');
SELECT is((SELECT count(*)::integer FROM public.animal_vaccinations WHERE id = '27000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read vaccinations');
SELECT is((SELECT count(*)::integer FROM public.animal_procedures WHERE id = '28000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read procedures');
SELECT is((SELECT count(*)::integer FROM public.animal_lab_results WHERE id = '29000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read laboratory results');
SELECT is((SELECT count(*)::integer FROM public.animal_health_followups WHERE id = '2a000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read health follow-ups');
SELECT is((SELECT count(*)::integer FROM public.animal_withdrawal_periods WHERE id = '2b000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read withdrawal periods');
SELECT is((SELECT count(*)::integer FROM public.treatment_administrations WHERE id = '2c000000-0000-4000-8000-000000000001'), 1, 'appointed veterinarian can read treatment administrations');
SELECT is((SELECT count(*)::integer FROM public.animals WHERE id = '22000000-0000-4000-8000-000000000002'), 0, 'appointed veterinarian cannot read another farm animal');
SELECT throws_ok(
  $$INSERT INTO public.animals (farm_id, tag, name) VALUES ('21000000-0000-4000-8000-000000000001', 'VET-BLOCKED', 'Should Not Insert')$$,
  '42501', NULL, 'appointed veterinarian cannot directly create farm animals'
);
SELECT throws_ok(
  $$INSERT INTO public.health_events (farm_id, event_type, description) VALUES ('21000000-0000-4000-8000-000000000001', 'Treatment', 'Direct write must be blocked')$$,
  '42501', NULL, 'appointed veterinarian cannot directly write legacy health events'
);
SELECT lives_ok(
  $$INSERT INTO public.vet_consultations (farm_id, veterinarian_user_id, animal_id, scheduled_at, reason, created_by) VALUES ('21000000-0000-4000-8000-000000000001', auth.uid(), '22000000-0000-4000-8000-000000000001', now() + interval '1 day', 'Vet-created consultation', auth.uid())$$,
  'approved appointed veterinarian can create a consultation'
);
SELECT lives_ok(
  $$SELECT public.save_vet_consultation(
    '24000000-0000-4000-8000-000000000001',
    'Clinical assessment saved by appointed vet',
    NULL,
    '[{"animal_id":"22000000-0000-4000-8000-000000000001","diagnosis":"Mastitis","severity":"MODERATE","notes":"Integration test"}]'::jsonb
  )$$,
  'consulting veterinarian can save a clinical diagnosis through the audited RPC'
);
RESET ROLE;

SELECT is((SELECT count(*)::integer FROM public.animal_diagnoses WHERE consultation_id = '24000000-0000-4000-8000-000000000001'), 1, 'consultation RPC persists the diagnosis');
SELECT is((SELECT count(*)::integer FROM public.health_events WHERE farm_id = '21000000-0000-4000-8000-000000000001' AND description LIKE 'Diagnosis: Mastitis%'), 1, 'consultation RPC mirrors diagnosis into farm health timeline');

-- Pending relationship vet cannot read farm data; an unrelated user cannot
-- complete another veterinarian's consultation through the SECURITY DEFINER RPC.
SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000004', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::integer FROM public.animals WHERE id = '22000000-0000-4000-8000-000000000001'), 0, 'vet with pending farm relationship cannot read animals');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000006', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$SELECT public.save_vet_consultation('24000000-0000-4000-8000-000000000002', 'unauthorised', NULL, NULL)$$,
  '42501', NULL, 'unrelated user cannot complete another veterinarian consultation'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
