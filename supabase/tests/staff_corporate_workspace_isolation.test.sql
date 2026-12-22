BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  staff_user uuid:=gen_random_uuid(); public_user uuid:=gen_random_uuid();
  admin_user uuid:=gen_random_uuid(); pending_staff uuid:=gen_random_uuid();
  unknown_user uuid:=gen_random_uuid(); legacy uuid:=gen_random_uuid();
  legacy_staff uuid:=gen_random_uuid(); admin_staff uuid:=gen_random_uuid();
  work_email text:=staff_user::text||'@dairiq.com';
  admin_email text:=admin_user::text||'@dairiq.com';
  code text:=repeat('a',64);
  org uuid:=gen_random_uuid(); farm uuid:=gen_random_uuid();
BEGIN
  IF has_function_privilege('anon','public.get_my_account_workspace()','EXECUTE')
    OR has_function_privilege('authenticated','staff_acquisition.is_staff_workspace_identity(uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Workspace classification permission leak'; END IF;
  BEGIN
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(unknown_user,unknown_user::text||'@DAIRIQ.COM',now());
    RAISE EXCEPTION 'Uninvited corporate identity was created';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO staff_acquisition.staff_directory(id,staff_code,display_name,workspace_role,employment_type,status)
    VALUES(pending_staff,'DQ-'||left(upper(replace(pending_staff::text,'-','')),20),'QA corporate staff','sales_agent','contract','invited'),
          (admin_staff,'DQ-'||left(upper(replace(admin_staff::text,'-','')),20),'QA admin fixture','sales_agent','contract','invited');
  INSERT INTO staff_acquisition.invitations(staff_id,email,token_hash,expires_at)
    VALUES(pending_staff,work_email,sha256(convert_to(code||staff_user,'UTF8')),now()+interval '1 day'),
          (admin_staff,admin_email,sha256(convert_to(code||admin_user,'UTF8')),now()+interval '1 day');
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
    (staff_user,work_email,now()),(admin_user,admin_email,now()),
    (public_user,public_user::text||'@dairiq.com.example.invalid',now()),
    (legacy,legacy::text||'@example.invalid',now());
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_user,'SUPER_ADMIN');
  INSERT INTO staff_acquisition.staff_directory(id,auth_user_id,staff_code,display_name,workspace_role,employment_type,status)
    VALUES(legacy_staff,legacy,'DQ-'||left(upper(replace(legacy_staff::text,'-','')),20),'QA legacy','sales_agent','contract','active');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',staff_user,'role','authenticated','aal','aal1')::text,true);
  IF public.get_my_account_workspace() <> 'staff' THEN RAISE EXCEPTION 'Invited corporate account did not route to staff'; END IF;
  IF public.get_my_staff_workspace()->>'status'='ready' THEN RAISE EXCEPTION 'Invitation granted staff authorization'; END IF;
  BEGIN
    INSERT INTO public.organisations(name,owner_user_id) VALUES('QA prohibited org',staff_user);
    RAISE EXCEPTION 'Corporate staff organisation was created';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.delivery_drivers(user_id,full_name,phone,verification_status) VALUES(staff_user,'QA blocked driver','+254700123499','VERIFIED');
    RAISE EXCEPTION 'Corporate driver was created';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.suppliers(user_id,legal_name,physical_address,status) VALUES(staff_user,'QA blocked supplier','QA address','APPROVED');
    RAISE EXCEPTION 'Corporate supplier was created';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.veterinarian_profiles(user_id,full_name,registration_number,qualification) VALUES(staff_user,'QA blocked vet',staff_user::text,'DVM');
    RAISE EXCEPTION 'Corporate vet was created';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE auth.users SET email=staff_user::text||'@example.invalid' WHERE id=staff_user;
    RAISE EXCEPTION 'Corporate identity escaped the workspace through email change';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',public_user,'role','authenticated','aal','aal1')::text,true);
  IF public.get_my_account_workspace() <> 'public' THEN RAISE EXCEPTION 'Normal email routed incorrectly'; END IF;
  INSERT INTO public.organisations(id,name,owner_user_id) VALUES(org,'QA public org',public_user);
  INSERT INTO public.farms(id,name,user_id,org_id,country,currency) VALUES(farm,'QA public farm',public_user,org,'Kenya','KES');
  BEGIN
    INSERT INTO public.farm_memberships(farm_id,user_id,role,status) VALUES(farm,staff_user,'FARM_OWNER','ACTIVE');
    RAISE EXCEPTION 'Corporate staff joined a farm';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.org_memberships(org_id,user_id,role,status) VALUES(org,staff_user,'ORG_OWNER','ACTIVE');
    RAISE EXCEPTION 'Corporate staff joined an organisation';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_user,'role','authenticated','aal','aal1')::text,true);
  IF public.get_my_account_workspace() <> 'public' THEN RAISE EXCEPTION 'Corporate platform admin locked out'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',legacy,'role','authenticated','aal','aal1')::text,true);
  IF public.get_my_account_workspace() <> 'staff' THEN RAISE EXCEPTION 'Legacy staff account routed incorrectly'; END IF;
  UPDATE staff_acquisition.staff_directory SET status='deactivated',deactivated_at=now() WHERE id=legacy_staff;
  IF public.get_my_account_workspace() <> 'staff' THEN RAISE EXCEPTION 'Deactivation reopened the public portal'; END IF;
  IF public.get_my_staff_workspace()->>'status'='ready' THEN RAISE EXCEPTION 'Deactivation did not revoke staff access'; END IF;
END;
$fixture$;
$assertions$, 'Corporate workspace: invitation gate, direct registration denial, normal and admin access, legacy staff and deactivation');
SELECT * FROM finish();
ROLLBACK;
