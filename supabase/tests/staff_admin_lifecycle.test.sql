BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  admin_id uuid:=gen_random_uuid(); agent uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid();
  sid uuid:=gen_random_uuid(); agent_sid uuid:=gen_random_uuid(); staff uuid; second_staff uuid;
  referral text; claims jsonb; agent_claims jsonb;
  customer uuid:=gen_random_uuid(); original_cutoff time;
BEGIN
  IF has_function_privilege('anon','public.staff_admin_directory(integer,integer)','EXECUTE')
    OR has_function_privilege('anon','public.staff_admin_provision_existing(text,text,text,text,text)','EXECUTE')
    OR has_table_privilege('authenticated','staff_acquisition.admin_audit','SELECT')
  THEN RAISE EXCEPTION 'Unexpected staff access'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at)
  VALUES(admin_id,admin_id||'@example.invalid',now()),(agent,agent||'@example.invalid',now()),(other_user,other_user||'@example.invalid',now());
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_id,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal)
  VALUES(sid,admin_id,now(),'aal1'),(agent_sid,agent,now(),'aal2');
  claims:=jsonb_build_object('sub',admin_id::text,'role','authenticated','aal','aal2','session_id',sid::text);
  agent_claims:=jsonb_build_object('sub',agent::text,'role','authenticated','aal','aal2','session_id',agent_sid::text);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  BEGIN PERFORM public.staff_admin_directory(); RAISE EXCEPTION 'AAL1 session accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE auth.sessions SET aal='aal2' WHERE id=sid;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_admin_directory(); RAISE EXCEPTION 'Non-admin accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(claims||jsonb_build_object('session_id',agent_sid::text))::text,true);
  BEGIN PERFORM public.staff_admin_directory(); RAISE EXCEPTION 'Other session accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims::text,true);
  BEGIN
    PERFORM public.staff_admin_provision_existing(agent||'@example.invalid','QA','super_admin','contract',NULL);
    RAISE EXCEPTION 'Privileged role accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  staff:=public.staff_admin_provision_existing(agent||'@example.invalid','QA agent','sales_agent','contract','QA');
  SELECT code INTO STRICT referral FROM staff_acquisition.referral_codes WHERE staff_id=staff;
  IF NOT EXISTS(SELECT 1 FROM staff_acquisition.admin_audit WHERE staff_id=staff AND actor_id=admin_id AND action='provision')
    THEN RAISE EXCEPTION 'Missing audit'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.staff_admin_directory()->'staff') x WHERE x->>'id'=staff::text)
    THEN RAISE EXCEPTION 'Directory missing staff'; END IF;
  BEGIN
    PERFORM public.staff_admin_provision_existing(agent||'@example.invalid','QA duplicate','sales_agent','contract',NULL);
    RAISE EXCEPTION 'Duplicate provision accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  INSERT INTO staff_acquisition.attributions(acquisition_type,subject_id,staff_id,referral_code)
  VALUES('farmer',customer,staff,referral);
  IF NOT public.staff_admin_deactivate(staff) THEN RAISE EXCEPTION 'Deactivation failed'; END IF;
  IF public.staff_admin_deactivate(staff) THEN RAISE EXCEPTION 'Deactivation not idempotent'; END IF;
  IF NOT EXISTS(SELECT FROM staff_acquisition.referral_codes WHERE staff_id=staff AND revoked_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Referral remained active'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'not_authorized'
    THEN RAISE EXCEPTION 'Deactivated staff retained access'; END IF;
  PERFORM set_config('request.jwt.claims',claims::text,true);
  second_staff:=public.staff_admin_provision_existing(other_user||'@example.invalid','QA second','support','contract',NULL);
  DELETE FROM auth.users WHERE id=other_user;
  IF NOT EXISTS (SELECT FROM staff_acquisition.staff_directory WHERE id=second_staff AND auth_user_id IS NULL AND status='deactivated')
    THEN RAISE EXCEPTION 'Identity removal failed to preserve staff'; END IF;
  IF NOT EXISTS (SELECT FROM staff_acquisition.referral_codes WHERE staff_id=second_staff AND revoked_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Deleted identity referral not revoked'; END IF;
  IF NOT EXISTS(SELECT FROM staff_acquisition.attributions WHERE subject_id=customer AND staff_id=staff)
    THEN RAISE EXCEPTION 'Attribution was lost'; END IF;
  SELECT cutoff_nairobi INTO original_cutoff FROM staff_acquisition.session_settings WHERE id;
  PERFORM public.staff_admin_set_cutoff(time '20:30');
  IF (SELECT cutoff_nairobi FROM staff_acquisition.session_settings WHERE id) IS DISTINCT FROM time '20:30'
    THEN RAISE EXCEPTION 'Cutoff did not update'; END IF;
  PERFORM public.staff_admin_set_cutoff(original_cutoff);
  DELETE FROM auth.sessions WHERE id=sid;
  BEGIN PERFORM public.staff_admin_directory(); RAISE EXCEPTION 'Revoked admin session accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$, 'staff administration: verified admin, provision, audit, deactivation and identity removal');
SELECT * FROM finish();
ROLLBACK;
