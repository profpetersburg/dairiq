BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  admin_id uuid:=gen_random_uuid(); agent uuid:=gen_random_uuid(); wrong_user uuid:=gen_random_uuid();
  admin_sid uuid:=gen_random_uuid(); agent_sid uuid:=gen_random_uuid(); wrong_sid uuid:=gen_random_uuid();
  email text:=agent||'@example.invalid'; admin_claims jsonb; agent_claims jsonb; other_claims jsonb;
  inv jsonb; staff uuid; code text; expired jsonb; cancelled jsonb; other_email text:=gen_random_uuid()||'@example.invalid'; revealed jsonb; legacy_staff uuid:=gen_random_uuid(); legacy_code text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''); legacy_email text:=gen_random_uuid()||'@example.invalid'; original_secret uuid;
BEGIN
  IF has_table_privilege('authenticated','staff_acquisition.invitations','SELECT')
    OR has_function_privilege('anon','public.staff_claim_invitation(text)','EXECUTE')
    OR has_function_privilege('anon','public.staff_admin_invite(text,text,text,text,text)','EXECUTE')
  THEN RAISE EXCEPTION 'Invitation privileges unsafe'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
    (admin_id,admin_id||'@example.invalid',now()),(agent,email,now()),(wrong_user,wrong_user||'@example.invalid',now());
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_id,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(admin_sid,admin_id,now(),'aal2'),(agent_sid,agent,now(),'aal1'),(wrong_sid,wrong_user,now(),'aal2');
  admin_claims:=jsonb_build_object('sub',admin_id::text,'role','authenticated','aal','aal2','session_id',admin_sid::text);
  agent_claims:=jsonb_build_object('sub',agent::text,'role','authenticated','aal','aal2','session_id',agent_sid::text);
  other_claims:=jsonb_build_object('sub',wrong_user::text,'role','authenticated','aal','aal2','session_id',wrong_sid::text);
  PERFORM set_config('request.jwt.claims',other_claims::text,true);
  BEGIN PERFORM public.staff_admin_invite(email,'QA','sales_agent','contract',NULL); RAISE EXCEPTION 'Non-admin invited'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  BEGIN PERFORM public.staff_admin_invite(email,'QA','super_admin','contract',NULL); RAISE EXCEPTION 'Platform privilege granted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  inv:=public.staff_admin_invite(upper(email),'QA agent','sales_agent','contract','QA');
  staff:=(inv->>'staff_id')::uuid; code:=inv->>'code';
  SELECT vault_secret_id INTO original_secret FROM staff_acquisition.invitations WHERE staff_id=staff;
  IF original_secret IS NULL OR NOT EXISTS(SELECT FROM vault.secrets WHERE id=original_secret AND secret<>code) THEN RAISE EXCEPTION 'Encrypted invitation missing'; END IF;
  IF has_function_privilege('anon','public.staff_admin_reveal_invitation(uuid,boolean)','EXECUTE') THEN RAISE EXCEPTION 'Anonymous reveal granted'; END IF;
  IF public.staff_admin_reveal_invitation(staff,false)->>'code' IS DISTINCT FROM code THEN RAISE EXCEPTION 'Cannot reopen code'; END IF;
  IF public.staff_admin_reveal_invitation(staff,true)->>'code' IS DISTINCT FROM code THEN RAISE EXCEPTION 'Modern code rotated'; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(public.staff_admin_directory()->'staff') x WHERE x?'code' OR x?'token_hash' OR x?'vault_secret_id') THEN RAISE EXCEPTION 'Directory leaked secret'; END IF;
  IF NOT EXISTS(SELECT FROM staff_acquisition.admin_audit WHERE staff_id=staff AND action='invitation_revealed' AND actor_id=admin_id) THEN RAISE EXCEPTION 'Reveal not audited'; END IF;
  PERFORM set_config('request.jwt.claims',other_claims::text,true);
  BEGIN PERFORM public.staff_admin_reveal_invitation(staff,false); RAISE EXCEPTION 'Non-admin reveal'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(admin_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_admin_reveal_invitation(staff,false); RAISE EXCEPTION 'AAL1 reveal'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  INSERT INTO staff_acquisition.staff_directory(id,staff_code,display_name,workspace_role,employment_type) VALUES(legacy_staff,'DQ-'||upper(left(replace(legacy_staff::text,'-',''),20)),'Legacy QA','support','contract');
  INSERT INTO staff_acquisition.invitations(staff_id,email,token_hash,expires_at) VALUES(legacy_staff,legacy_email,sha256(convert_to(legacy_code,'UTF8')),now()+interval '1 day');
  IF public.staff_admin_reveal_invitation(legacy_staff,false)->>'status'<>'legacy' THEN RAISE EXCEPTION 'Legacy code not detected'; END IF;
  revealed:=public.staff_admin_reveal_invitation(legacy_staff,true);
  IF revealed->>'status'<>'ready' OR revealed->>'code'=legacy_code OR public.staff_check_invitation(legacy_email,legacy_code)
    OR NOT public.staff_check_invitation(legacy_email,revealed->>'code') THEN RAISE EXCEPTION 'Legacy replacement failed'; END IF;
  IF NOT EXISTS(SELECT FROM staff_acquisition.admin_audit WHERE staff_id=legacy_staff AND action='invitation_replaced') THEN RAISE EXCEPTION 'Legacy replacement not audited'; END IF;
  IF NOT public.staff_check_invitation(email,code) OR public.staff_check_invitation(other_email,code) OR public.staff_check_invitation(email,repeat('0',64)) THEN RAISE EXCEPTION 'Email binding failed'; END IF;
  IF EXISTS(SELECT FROM staff_acquisition.referral_codes WHERE staff_id=staff) THEN RAISE EXCEPTION 'Premature referral'; END IF;
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.staff_admin_directory()->'staff') x WHERE x->>'id'=staff::text AND x->>'email'=email AND x->>'status'='invited') THEN RAISE EXCEPTION 'Pending directory missing'; END IF;
  BEGIN PERFORM public.staff_admin_invite(email,'Duplicate','sales_agent','contract',NULL); RAISE EXCEPTION 'Duplicate accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN PERFORM public.staff_admin_provision_existing(email,'Bypass','sales_agent','contract',NULL); RAISE EXCEPTION 'Pending bypass accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',other_claims::text,true);
  IF public.staff_claim_invitation(code)<>'invalid' THEN RAISE EXCEPTION 'Wrong email accepted'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  IF public.staff_claim_invitation(code)<>'mfa_required' THEN RAISE EXCEPTION 'Live AAL1 bypass'; END IF;
  UPDATE auth.sessions SET aal='aal2' WHERE id=agent_sid;
  PERFORM set_config('request.jwt.claims',(agent_claims||jsonb_build_object('aal','aal1'))::text,true);
  IF public.staff_claim_invitation(code)<>'mfa_required' THEN RAISE EXCEPTION 'JWT AAL1 bypass'; END IF;
  PERFORM set_config('request.jwt.claims',(agent_claims||jsonb_build_object('session_id',wrong_sid::text))::text,true);
  IF public.staff_claim_invitation(code)<>'invalid' THEN RAISE EXCEPTION 'Other session accepted'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  IF public.staff_claim_invitation(code)<>'activated' THEN RAISE EXCEPTION 'Claim failed'; END IF;
  IF public.staff_claim_invitation(code)<>'invalid' THEN RAISE EXCEPTION 'Replay accepted'; END IF;
  IF public.staff_check_invitation(email,code) OR public.get_my_staff_workspace()->>'status'<>'ready' THEN RAISE EXCEPTION 'Activation gate failed'; END IF;
  IF NOT EXISTS(SELECT FROM staff_acquisition.referral_codes WHERE staff_id=staff) OR NOT EXISTS(SELECT FROM staff_acquisition.admin_audit WHERE staff_id=staff AND action='activate' AND actor_id=agent) THEN RAISE EXCEPTION 'Missing referral or audit'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  IF public.staff_admin_reveal_invitation(staff,false)->>'status'<>'unavailable' OR EXISTS(SELECT FROM vault.secrets WHERE id=original_secret) THEN RAISE EXCEPTION 'Consumed secret not erased'; END IF;
  cancelled:=public.staff_admin_invite(other_email,'QA cancelled','support','contract',NULL);
  IF NOT public.staff_admin_deactivate((cancelled->>'staff_id')::uuid) THEN RAISE EXCEPTION 'Cancellation failed'; END IF;
  IF public.staff_admin_reveal_invitation((cancelled->>'staff_id')::uuid,false)->>'status'<>'unavailable' OR EXISTS(SELECT FROM vault.secrets WHERE name='staff_invitation_'||(cancelled->>'staff_id')) THEN RAISE EXCEPTION 'Cancelled secret not erased'; END IF;
  IF public.staff_check_invitation(other_email,cancelled->>'code') THEN RAISE EXCEPTION 'Cancelled code accepted'; END IF;
  expired:=public.staff_admin_invite(other_email,'QA expired','support','contract',NULL);
  UPDATE staff_acquisition.invitations SET created_at=now()-interval '4 days',expires_at=now()-interval '1 day' WHERE staff_id=(expired->>'staff_id')::uuid;
  IF public.staff_admin_reveal_invitation((expired->>'staff_id')::uuid,false)->>'status'<>'unavailable' THEN RAISE EXCEPTION 'Expired code revealed'; END IF;
  IF public.staff_check_invitation(other_email,expired->>'code') THEN RAISE EXCEPTION 'Expired invitation accepted'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$,'staff invitation: admin MFA, email binding, expiry, cancellation, claim MFA and replay; encrypted reopen, legacy replace, terminal erasure');
SELECT * FROM finish();
ROLLBACK;
