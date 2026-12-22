BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE admin_id uuid:=gen_random_uuid(); existing_id uuid:=gen_random_uuid(); new_id uuid:=gen_random_uuid();
  admin_sid uuid:=gen_random_uuid(); existing_sid uuid:=gen_random_uuid(); new_sid uuid:=gen_random_uuid();
  existing_email text:=existing_id||'@example.invalid'; new_email text:=new_id||'@example.invalid';
  admin_claims jsonb; existing_claims jsonb; new_claims jsonb; old_inv jsonb; new_inv jsonb;
BEGIN
  IF has_function_privilege('authenticated','public.staff_admin_provision_existing(text,text,text,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.staff_admin_provision_existing(text,text,text,text,text)','EXECUTE')
    OR has_function_privilege('service_role','public.staff_admin_provision_existing(text,text,text,text,text)','EXECUTE')
  THEN RAISE EXCEPTION 'Direct provisioning exposed'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(admin_id,admin_id||'@example.invalid',now()),(existing_id,existing_email,now());
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_id,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(admin_sid,admin_id,now(),'aal2'),(existing_sid,existing_id,now(),'aal1');
  admin_claims:=jsonb_build_object('role','authenticated','sub',admin_id::text,'session_id',admin_sid::text,'aal','aal2');
  existing_claims:=jsonb_build_object('role','authenticated','sub',existing_id::text,'session_id',existing_sid::text,'aal','aal1');
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  old_inv:=public.staff_admin_invite(existing_email,'QA existing','sales_agent','contract',NULL);
  new_inv:=public.staff_admin_invite(new_email,'QA new','support','contract',NULL);
  IF NOT public.staff_check_invitation(new_email,new_inv->>'code') THEN RAISE EXCEPTION 'New email invitation precheck failed'; END IF;
  PERFORM set_config('request.jwt.claims',existing_claims::text,true);
  IF public.get_my_staff_workspace()->>'status'<>'not_authorized' THEN RAISE EXCEPTION 'Access before acceptance'; END IF;
  IF public.staff_claim_invitation(new_inv->>'code')<>'invalid' THEN RAISE EXCEPTION 'Wrong account accepted'; END IF;
  IF public.staff_claim_invitation(old_inv->>'code')<>'mfa_required' THEN RAISE EXCEPTION 'Existing staff bypassed MFA'; END IF;
  UPDATE auth.sessions SET aal='aal2' WHERE id=existing_sid;
  PERFORM set_config('request.jwt.claims',(existing_claims||jsonb_build_object('aal','aal2'))::text,true);
  IF public.staff_claim_invitation(old_inv->>'code')<>'activated' THEN RAISE EXCEPTION 'Existing invited account could not activate'; END IF;
  IF public.get_my_staff_workspace()->>'status'<>'ready' THEN RAISE EXCEPTION 'Existing invited workspace unavailable'; END IF;
  IF public.staff_claim_invitation(old_inv->>'code')<>'invalid' THEN RAISE EXCEPTION 'Replay accepted'; END IF;
  INSERT INTO auth.users(id,email) VALUES(new_id,new_email);
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(new_sid,new_id,now(),'aal1');
  new_claims:=jsonb_build_object('role','authenticated','sub',new_id::text,'session_id',new_sid::text,'aal','aal1');
  PERFORM set_config('request.jwt.claims',new_claims::text,true);
  IF public.staff_claim_invitation(new_inv->>'code')<>'invalid' THEN RAISE EXCEPTION 'Unverified email accepted'; END IF;
  UPDATE auth.users SET email_confirmed_at=now() WHERE id=new_id;
  IF public.staff_claim_invitation(new_inv->>'code')<>'mfa_required' THEN RAISE EXCEPTION 'New staff bypassed MFA'; END IF;
  UPDATE auth.sessions SET aal='aal2' WHERE id=new_sid;
  PERFORM set_config('request.jwt.claims',(new_claims||jsonb_build_object('aal','aal2'))::text,true);
  IF public.staff_claim_invitation(new_inv->>'code')<>'activated' THEN RAISE EXCEPTION 'New invited account could not activate'; END IF;
  IF public.get_my_staff_workspace()->>'status'<>'ready' THEN RAISE EXCEPTION 'New invited workspace unavailable'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$,'existing and new accounts require an invitation, verified email and MFA; legacy direct provisioning denied');
SELECT * FROM finish();
ROLLBACK;
