BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  agent uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
  ref text:=upper(replace(gen_random_uuid()::text,'-','')); applicant uuid; farmer uuid; driver uuid; vet uuid; supplier uuid;
  wrong uuid; no_ref uuid; revoked uuid; invited_driver uuid; placeholder uuid; org uuid; extra_org uuid; item uuid; kind text; subject uuid; claims jsonb; output jsonb;
BEGIN
  IF has_table_privilege('authenticated','staff_acquisition.signup_referrals','SELECT')
    OR has_table_privilege('service_role','staff_acquisition.attributions','INSERT')
    OR has_function_privilege('authenticated','staff_acquisition.attribute_new_subject()','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe referral grants'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(agent,agent||'@example.invalid',now());
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(sid,agent,now(),'aal2');
  INSERT INTO staff_acquisition.staff_directory(id,auth_user_id,staff_code,display_name,workspace_role,employment_type,status)
    VALUES(staff,agent,'DQ-'||left(ref,20),'QA referral','sales_agent','contract','active');
  INSERT INTO staff_acquisition.referral_codes(code,staff_id) VALUES(ref,staff);
  IF NOT public.staff_validate_referral(lower(ref)) OR public.staff_validate_referral('INVALID00') THEN RAISE EXCEPTION 'Validation failed'; END IF;
  UPDATE public.marketplace_delivery_settings SET allow_self_registered_drivers=true WHERE id;
  FOREACH kind IN ARRAY ARRAY['farmer','driver','vet','supplier'] LOOP
    applicant:=gen_random_uuid();
    INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
      VALUES(applicant,applicant||'@example.invalid',now(),jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type',kind,'code',lower(ref))));
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',applicant::text,'role','authenticated')::text,true);
    IF kind='farmer' THEN
      farmer:=applicant;
      INSERT INTO public.farms(name,user_id,country,currency) VALUES('QA Farm',applicant,'Kenya','KES') RETURNING org_id INTO org;
      subject:=org;
      UPDATE public.subscription_plans SET entitlements=jsonb_set(entitlements,'{max_farms}','{"enabled":true,"limit":2}'::jsonb,true) WHERE id=(SELECT plan_id FROM public.org_subscriptions WHERE org_id=org);
      INSERT INTO public.farms(name,user_id,country,currency,org_id) VALUES('QA Second Farm',applicant,'Kenya','KES',org);
      PERFORM set_config('request.jwt.claims','{}',true);
      INSERT INTO public.farms(name,user_id,country,currency) VALUES('QA Additional Org Farm',applicant,'Kenya','KES') RETURNING org_id INTO extra_org;
      PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',applicant::text,'role','authenticated')::text,true);
      IF EXISTS(SELECT FROM staff_acquisition.attributions WHERE subject_id=extra_org) THEN RAISE EXCEPTION 'Extra organisation double counted'; END IF;
    ELSIF kind='driver' THEN
      driver:=applicant;
      SELECT (public.register_as_driver('QA Driver','+254700123456',applicant||'@example.invalid')).id INTO subject;
    ELSIF kind='vet' THEN
      vet:=applicant;
      INSERT INTO public.veterinarian_profiles(user_id,full_name,registration_number,qualification) VALUES(applicant,'QA Vet',applicant::text,'QA') RETURNING id INTO subject;
    ELSE
      supplier:=applicant;
      INSERT INTO public.suppliers(user_id,legal_name) VALUES(applicant,'QA Supplier') RETURNING id INTO subject;
    END IF;
    IF NOT EXISTS(SELECT FROM staff_acquisition.attributions a WHERE a.acquisition_type=kind AND a.subject_id=subject AND a.staff_id=staff)
      OR NOT EXISTS(SELECT FROM staff_acquisition.signup_referrals r WHERE r.auth_user_id=applicant AND r.consumed_subject_id=subject)
    THEN RAISE EXCEPTION 'Missing attribution %',kind; END IF;
  END LOOP;
  IF (SELECT count(*) FROM staff_acquisition.attributions WHERE staff_id=staff)<>4 THEN RAISE EXCEPTION 'Unexpected attribution count'; END IF;
  -- Exercise the real registration RPC: existing supplier invitation yields a replacement row.
  invited_driver:=gen_random_uuid();
  INSERT INTO public.delivery_drivers(user_id,full_name,phone,email,onboarding_route)
    VALUES(NULL,'QA Existing Invite','+254700123457',invited_driver||'@example.invalid','SUPPLIER_INVITED') RETURNING id INTO placeholder;
  INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    VALUES(invited_driver,invited_driver||'@example.invalid',now(),jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type','driver','code',ref)));
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',invited_driver::text,'role','authenticated')::text,true);
  SELECT (public.register_as_driver('QA Existing Invite','+254700123457',invited_driver||'@example.invalid')).id INTO item;
  IF EXISTS(SELECT FROM public.delivery_drivers WHERE id=placeholder)
    OR NOT EXISTS(SELECT FROM public.delivery_drivers WHERE id=item AND onboarding_route='SUPPLIER_INVITED')
    OR EXISTS(SELECT FROM staff_acquisition.attributions WHERE subject_id=item)
    OR NOT EXISTS(SELECT FROM staff_acquisition.signup_referrals WHERE auth_user_id=invited_driver AND excluded_at IS NOT NULL AND consumed_at IS NULL)
  THEN RAISE EXCEPTION 'Supplier-invited driver claim incorrectly credited'; END IF;
  -- Updating metadata after creation cannot capture a code.
  no_ref:=gen_random_uuid();
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(no_ref,no_ref||'@example.invalid',now());
  UPDATE auth.users SET raw_user_meta_data=jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type','supplier','code',ref)) WHERE id=no_ref;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',no_ref::text,'role','authenticated')::text,true);
  INSERT INTO public.suppliers(user_id,legal_name) VALUES(no_ref,'QA Unreferred') RETURNING id INTO item;
  IF EXISTS(SELECT FROM staff_acquisition.attributions WHERE subject_id=item) THEN RAISE EXCEPTION 'Retroactive referral'; END IF;
  -- Wrong category and another account cannot consume a referral.
  wrong:=gen_random_uuid();
  INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    VALUES(wrong,wrong||'@example.invalid',now(),jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type','vet','code',ref)));
  INSERT INTO public.veterinarian_profiles(user_id,full_name,registration_number,qualification) VALUES(wrong,'QA Wrong',wrong::text,'QA') RETURNING id INTO item;
  IF EXISTS(SELECT FROM staff_acquisition.attributions WHERE subject_id=item) THEN RAISE EXCEPTION 'Other user consumed referral'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',wrong::text,'role','authenticated')::text,true);
  INSERT INTO public.suppliers(user_id,legal_name) VALUES(wrong,'QA Wrong Type') RETURNING id INTO item;
  IF EXISTS(SELECT FROM staff_acquisition.attributions WHERE subject_id=item) THEN RAISE EXCEPTION 'Wrong type consumed referral'; END IF;
  -- A staff code valid at signup is not usable to create a new attribution after deactivation.
  revoked:=gen_random_uuid();
  INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    VALUES(revoked,revoked||'@example.invalid',now(),jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type','supplier','code',ref)));
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',agent::text,'role','authenticated','aal','aal2','session_id',sid::text)::text,true);
  output:=public.get_my_staff_workspace();
  IF output->>'status'<>'ready' OR output->'staff'->>'referralCode'<>ref
    OR output->'staff'->'acquisitionCounts' IS DISTINCT FROM '{"farmer":1,"driver":1,"vet":1,"supplier":1}'::jsonb
  THEN RAISE EXCEPTION 'Staff totals are incorrect: %',output; END IF;
  UPDATE staff_acquisition.staff_directory SET status='deactivated',deactivated_at=now() WHERE id=staff;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',revoked::text,'role','authenticated')::text,true);
  INSERT INTO public.suppliers(user_id,legal_name) VALUES(revoked,'QA Revoked') RETURNING id INTO item;
  IF public.staff_validate_referral(ref) OR EXISTS(SELECT FROM staff_acquisition.attributions WHERE subject_id=item)
    OR (SELECT count(*) FROM staff_acquisition.attributions WHERE staff_id=staff)<>4
  THEN RAISE EXCEPTION 'Revocation or historical retention failed'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$,'staff referral: four actual onboarding subjects, invitation claim exclusion, once-only signup capture, ownership and revocation');
SELECT * FROM finish();
ROLLBACK;
