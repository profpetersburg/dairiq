BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE admin_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); other_sid uuid:=gen_random_uuid();
  email text:=gen_random_uuid()||'@example.invalid'; claims jsonb; inv jsonb; pending jsonb;
  again jsonb; staff uuid; attempt uuid; second uuid; expired jsonb;
BEGIN
  IF has_table_privilege('authenticated','staff_acquisition.invitation_email_attempts','SELECT')
    OR has_function_privilege('anon','public.staff_admin_prepare_invitation_email(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.staff_finish_invitation_email(uuid,text,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.staff_finish_invitation_email(uuid,text,text)','EXECUTE')
    THEN RAISE EXCEPTION 'Unsafe invitation email grants'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(admin_id,admin_id||'@example.invalid',now()),(other_id,other_id||'@example.invalid',now());
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_id,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(sid,admin_id,now(),'aal2'),(other_sid,other_id,now(),'aal2');
  claims:=jsonb_build_object('sub',admin_id::text,'role','authenticated','aal','aal2','session_id',sid::text);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  inv:=public.staff_admin_invite(email,'QA staff invitation','sales_agent','contract',NULL);
  staff:=(inv->>'staff_id')::uuid;
  PERFORM set_config('request.jwt.claims',(claims||jsonb_build_object('sub',other_id::text,'session_id',other_sid::text))::text,true);
  BEGIN PERFORM public.staff_admin_prepare_invitation_email(staff); RAISE EXCEPTION 'Non-admin send'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_admin_prepare_invitation_email(staff); RAISE EXCEPTION 'AAL1 send'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims::text,true);
  pending:=public.staff_admin_prepare_invitation_email(staff);
  IF pending->>'status' IS DISTINCT FROM 'ready' OR pending->>'email' IS DISTINCT FROM email
    OR pending->>'code' IS DISTINCT FROM inv->>'code' OR pending->>'expires_at' IS DISTINCT FROM inv->>'expires_at'
    THEN RAISE EXCEPTION 'Prepare did not bind to original invitation'; END IF;
  attempt:=(pending->>'attempt_id')::uuid;
  IF public.staff_admin_prepare_invitation_email(staff)->>'status' IS DISTINCT FROM 'rate_limited' THEN RAISE EXCEPTION 'Duplicate send allowed'; END IF;
  BEGIN PERFORM public.staff_finish_invitation_email(attempt,'accepted','fake'); RAISE EXCEPTION 'Admin forged provider status'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  IF public.staff_finish_invitation_email(attempt,'failed',NULL) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Provider failure not recorded'; END IF;
  IF public.staff_finish_invitation_email(attempt,'accepted','fake') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Outcome overwritten'; END IF;
  UPDATE staff_acquisition.invitation_email_attempts SET requested_at=now()-interval '2 minutes' WHERE id=attempt;
  PERFORM set_config('request.jwt.claims',claims::text,true);
  again:=public.staff_admin_prepare_invitation_email(staff); second:=(again->>'attempt_id')::uuid;
  IF again->>'status' IS DISTINCT FROM 'ready' OR second IS NOT DISTINCT FROM attempt OR again->>'code' IS DISTINCT FROM inv->>'code'
    OR again->>'expires_at' IS DISTINCT FROM inv->>'expires_at' THEN RAISE EXCEPTION 'Resend rotated or extended invitation'; END IF;
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  IF public.staff_finish_invitation_email(second,'accepted','qa-provider-ref') IS DISTINCT FROM true THEN RAISE EXCEPTION 'Provider acceptance not recorded'; END IF;
  PERFORM set_config('request.jwt.claims',claims::text,true);
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.staff_admin_directory()->'staff') r WHERE r->>'id'=staff::text AND r->>'invitation_email_status'='accepted' AND NOT r?'code' AND NOT r?'provider_id') THEN RAISE EXCEPTION 'Directory status missing or leaked secret'; END IF;
  PERFORM public.staff_admin_deactivate(staff);
  IF public.staff_admin_prepare_invitation_email(staff)->>'status' IS DISTINCT FROM 'unavailable' THEN RAISE EXCEPTION 'Cancelled invitation sent'; END IF;
  expired:=public.staff_admin_invite(gen_random_uuid()||'@example.invalid','QA expired','support','contract',NULL);
  UPDATE staff_acquisition.invitations SET created_at=now()-interval '2 days',expires_at=now()-interval '1 second' WHERE staff_id=(expired->>'staff_id')::uuid;
  IF public.staff_admin_prepare_invitation_email((expired->>'staff_id')::uuid)->>'status' IS DISTINCT FROM 'unavailable' THEN RAISE EXCEPTION 'Expired invitation sent'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$, 'staff invitation email authorization, cooldown, resend and terminal status');
SELECT * FROM finish();
ROLLBACK;
