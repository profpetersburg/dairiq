-- Regression coverage for veterinary security remediation.
-- Runs against the disposable local Supabase database only.
BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(16);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
 ('51000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sec-owner@vet-test.invalid','',now(),'{}','{}',now(),now()),
 ('51000000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sec-vet@vet-test.invalid','',now(),'{}','{}',now(),now()),
 ('51000000-0000-4000-8000-000000000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sec-outsider@vet-test.invalid','',now(),'{}','{}',now(),now())
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = replica;
INSERT INTO public.farms (id,name,location,user_id,timezone)
VALUES ('52000000-0000-4000-8000-000000000001','Security Test Farm','Nakuru','51000000-0000-4000-8000-000000000001','Africa/Nairobi')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.farms (id,name,location,user_id,timezone)
VALUES ('52000000-0000-4000-8000-000000000002','Unconnected Test Farm','Nakuru','51000000-0000-4000-8000-000000000001','Africa/Nairobi')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.farm_memberships (farm_id,user_id,role,status)
VALUES ('52000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001','FARM_OWNER','ACTIVE')
ON CONFLICT (farm_id,user_id) DO NOTHING;
INSERT INTO public.veterinarian_profiles (user_id,full_name,registration_number,qualification,verification_status,reviewed_by,reviewed_at)
VALUES ('51000000-0000-4000-8000-000000000002','Security Test Vet','SEC-VET-002','DVM','APPROVED','51000000-0000-4000-8000-000000000001',now())
ON CONFLICT (user_id) DO NOTHING;
INSERT INTO public.farm_veterinarians (farm_id,veterinarian_user_id,relationship_type,status,requested_by)
VALUES ('52000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000002','APPOINTMENT','ACCEPTED','51000000-0000-4000-8000-000000000001')
ON CONFLICT (farm_id,veterinarian_user_id,relationship_type) DO NOTHING;
INSERT INTO public.animals (id,farm_id,tag,name)
VALUES ('53000000-0000-4000-8000-000000000001','52000000-0000-4000-8000-000000000001','SEC-001','Withdrawal Test Cow')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.animals (id,farm_id,tag,name)
VALUES ('53000000-0000-4000-8000-000000000002','52000000-0000-4000-8000-000000000002','SEC-002','Unconnected Test Cow')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.animal_withdrawal_periods (farm_id,animal_id,withdrawal_type,starts_on,ends_on,source_type,notes)
VALUES ('52000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000001','MILK',current_date,current_date + 3,'TREATMENT','Security test fixture');
SET LOCAL session_replication_role = origin;

-- Scheduling grants must remain column-scoped and anonymous insert must be denied.
SELECT is(has_table_privilege('authenticated','public.vet_consultations','INSERT'),false,'no blanket consultation insertion grant');
SELECT is(has_any_column_privilege('anon','public.vet_consultations','INSERT'),false,'anonymous role cannot insert consultations');

-- Farm owner cannot forge prescriptions or withdrawal periods directly.
SELECT set_config('request.jwt.claim.sub','51000000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$INSERT INTO public.animal_treatments (farm_id,animal_id,drug_name,status,prescribed_by) VALUES ('52000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000001','Forged treatment','PRESCRIBED',auth.uid())$$,
  '42501', NULL, 'farm owner cannot create a clinical prescription directly'
);
SELECT throws_ok(
  $$INSERT INTO public.animal_withdrawal_periods (farm_id,animal_id,withdrawal_type,starts_on,ends_on,source_type) VALUES ('52000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000001','MILK',current_date,current_date + 2,'MANUAL')$$,
  '42501', NULL, 'farm owner cannot forge a withdrawal period directly'
);
SELECT throws_ok(
  $$INSERT INTO public.milk_records (farm_id,animal_id,date,session,litres)
    VALUES ('52000000-0000-4000-8000-000000000001','53000000-0000-4000-8000-000000000001',current_date,'Morning',5)$$,
  '23514', NULL, 'milk cannot be recorded during an active withdrawal period'
);
SELECT throws_ok(
  $$INSERT INTO public.vet_consultations (farm_id,veterinarian_user_id,reason)
    VALUES ('52000000-0000-4000-8000-000000000001',auth.uid(),'Non-vet owner')$$,
  '42501', NULL, 'farm membership alone cannot create a veterinary consultation'
);
RESET ROLE;

-- Approved veterinarian with an accepted relationship can create a consultation.
SELECT set_config('request.jwt.claim.sub','51000000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO public.vet_consultations (id,farm_id,veterinarian_user_id,scheduled_at,reason,status,created_by)
    VALUES ('54000000-0000-4000-8000-000000000001','52000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000002',now(),'Approved vet consultation','SCHEDULED',auth.uid())$$,
  'approved veterinarian with accepted farm relationship can create consultation'
);
SELECT throws_ok(
  $$INSERT INTO public.vet_consultations (farm_id,veterinarian_user_id,reason)
    VALUES ('52000000-0000-4000-8000-000000000002',auth.uid(),'Unconnected farm')$$,
  '42501', NULL, 'approved vet cannot create an appointment for an unauthorised farm'
);
SELECT throws_ok(
  $$INSERT INTO public.vet_consultations (farm_id,veterinarian_user_id,reason)
    VALUES ('52000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000003','Impersonated vet')$$,
  '42501', NULL, 'approved vet cannot impersonate another vet'
);
SELECT throws_ok(
  $$INSERT INTO public.vet_consultations (farm_id,veterinarian_user_id,animal_id,reason)
    VALUES ('52000000-0000-4000-8000-000000000001',auth.uid(),'53000000-0000-4000-8000-000000000002','Wrong animal')$$,
  '42501', NULL, 'approved vet cannot attach an animal from another farm'
);
SELECT throws_ok(
  $$INSERT INTO public.vet_consultations (farm_id,veterinarian_user_id,reason,status)
    VALUES ('52000000-0000-4000-8000-000000000001',auth.uid(),'Forged completion','COMPLETED')$$,
  '42501', NULL, 'approved vet cannot directly insert completed consultations'
);
SELECT throws_ok(
  $$INSERT INTO public.vet_consultations (farm_id,veterinarian_user_id,findings)
    VALUES ('52000000-0000-4000-8000-000000000001',auth.uid(),'Direct clinical write')$$,
  '42501', NULL, 'clinical findings are not directly insertable'
);
RESET ROLE;

-- An unrelated user cannot create a consultation for this farm.
SELECT set_config('request.jwt.claim.sub','51000000-0000-4000-8000-000000000003',true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$INSERT INTO public.vet_consultations (farm_id,veterinarian_user_id,scheduled_at,reason,status,created_by)
    VALUES ('52000000-0000-4000-8000-000000000001',auth.uid(),now(),'Unauthorised consultation','SCHEDULED',auth.uid())$$,
  '42501', NULL, 'unrelated user cannot create a consultation'
);
RESET ROLE;

-- Reset relationship to pending so the vet-side response policy applies.
UPDATE public.farm_veterinarians
SET status = 'PENDING'
WHERE farm_id = '52000000-0000-4000-8000-000000000001'
  AND veterinarian_user_id = '51000000-0000-4000-8000-000000000002';

-- A pending vet cannot schedule, reassign or transfer the relationship.
SELECT set_config('request.jwt.claim.sub','51000000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$INSERT INTO public.vet_consultations (farm_id,veterinarian_user_id,reason)
    VALUES ('52000000-0000-4000-8000-000000000001',auth.uid(),'Pending vet')$$,
  '42501', NULL, 'pending relationship does not permit consultation creation'
);
SELECT throws_ok(
  $$UPDATE public.farm_veterinarians SET farm_id='52000000-0000-4000-8000-000000000099' WHERE farm_id='52000000-0000-4000-8000-000000000001' AND veterinarian_user_id=auth.uid()$$,
  '42501', NULL, 'veterinarian cannot reassign relationship to another farm'
);
SELECT throws_ok(
  $$UPDATE public.farm_veterinarians SET veterinarian_user_id='51000000-0000-4000-8000-000000000003' WHERE farm_id='52000000-0000-4000-8000-000000000001' AND veterinarian_user_id=auth.uid()$$,
  '42501', NULL, 'veterinarian cannot transfer relationship to another user'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
