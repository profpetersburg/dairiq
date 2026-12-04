-- Authenticated-role integration tests for clinic RLS and membership guardrails.
-- Runs only in the disposable Supabase database via: supabase test db
-- Fixtures are inserted as the migration owner, then requests are executed as
-- the authenticated database role with realistic auth.uid() JWT claims.

BEGIN;
SET LOCAL search_path = public, extensions;

SELECT plan(11);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) VALUES
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vet-owner-test@dairiq.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vet-admin-test@dairiq.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vet-member-test@dairiq.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vet-outsider-test@dairiq.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

-- Bypass only the membership trigger while constructing fixed test fixtures.
-- Runtime assertions below execute with normal triggers and RLS enabled.
SET LOCAL session_replication_role = replica;

INSERT INTO public.vet_clinics (id, legal_name, display_name, created_by)
VALUES (
  '20000000-0000-4000-8000-000000000001',
  'Integration Test Veterinary Ltd',
  'Integration Test Vets',
  '10000000-0000-4000-8000-000000000001'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.vet_clinic_memberships (clinic_id, user_id, role, status, invited_by, joined_at)
VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'OWNER', 'ACTIVE', '10000000-0000-4000-8000-000000000001', now()),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'CLINIC_ADMIN', 'ACTIVE', '10000000-0000-4000-8000-000000000001', now()),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'VETERINARIAN', 'ACTIVE', '10000000-0000-4000-8000-000000000001', now())
ON CONFLICT (clinic_id, user_id) DO NOTHING;

INSERT INTO public.vet_clinic_branches (id, clinic_id, name)
VALUES (
  '30000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  'Main test branch'
)
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = origin;

-- Clinic owner: can read the clinic and its roster, and manage branches.
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::integer FROM public.vet_clinics WHERE id = '20000000-0000-4000-8000-000000000001'), 1, 'clinic owner can read their clinic');
SELECT is((SELECT count(*)::integer FROM public.vet_clinic_memberships WHERE clinic_id = '20000000-0000-4000-8000-000000000001'), 3, 'clinic owner can read the full membership roster');
SELECT lives_ok(
  $$INSERT INTO public.vet_clinic_branches (clinic_id, name) VALUES ('20000000-0000-4000-8000-000000000001', 'Owner-created branch')$$,
  'clinic owner can create a branch'
);
RESET ROLE;

-- Clinic administrator: can manage branches but cannot assign another admin.
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO public.vet_clinic_branches (clinic_id, name) VALUES ('20000000-0000-4000-8000-000000000001', 'Admin-created branch')$$,
  'clinic administrator can create a branch'
);
SELECT throws_ok(
  $$UPDATE public.vet_clinic_memberships SET role = 'CLINIC_ADMIN' WHERE clinic_id = '20000000-0000-4000-8000-000000000001' AND user_id = '10000000-0000-4000-8000-000000000003'$$,
  '42501', NULL,
  'clinic administrator cannot promote another member to administrator'
);
RESET ROLE;

-- Ordinary veterinarian: can see own membership only, cannot manage branches,
-- and cannot promote themselves or change their role.
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::integer FROM public.vet_clinic_memberships WHERE clinic_id = '20000000-0000-4000-8000-000000000001'), 1, 'ordinary member sees only their own membership');
SELECT throws_ok(
  $$INSERT INTO public.vet_clinic_branches (clinic_id, name) VALUES ('20000000-0000-4000-8000-000000000001', 'Unauthorised branch')$$,
  '42501', NULL,
  'ordinary veterinarian cannot create a clinic branch'
);
SELECT throws_ok(
  $$UPDATE public.vet_clinic_memberships SET role = 'OWNER' WHERE clinic_id = '20000000-0000-4000-8000-000000000001' AND user_id = '10000000-0000-4000-8000-000000000003'$$,
  '42501', NULL,
  'ordinary veterinarian cannot promote themselves to owner'
);
RESET ROLE;

-- Unrelated authenticated user: no clinic or branch visibility and no writes.
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::integer FROM public.vet_clinics WHERE id = '20000000-0000-4000-8000-000000000001'), 0, 'unrelated user cannot read the clinic');
SELECT is((SELECT count(*)::integer FROM public.vet_clinic_branches WHERE clinic_id = '20000000-0000-4000-8000-000000000001'), 0, 'unrelated user cannot read clinic branches');
SELECT throws_ok(
  $$INSERT INTO public.vet_clinic_branches (clinic_id, name) VALUES ('20000000-0000-4000-8000-000000000001', 'Outsider branch')$$,
  '42501', NULL,
  'unrelated user cannot create a clinic branch'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
