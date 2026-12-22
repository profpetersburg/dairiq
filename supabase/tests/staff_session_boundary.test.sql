BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  agent uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid();
  sid uuid:=gen_random_uuid(); other_sid uuid:=gen_random_uuid();
  claims jsonb;
BEGIN
  IF has_function_privilege('anon','public.get_my_staff_workspace()','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.get_my_staff_workspace()','EXECUTE')
  THEN RAISE EXCEPTION 'Invalid staff RPC privileges'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at)
  VALUES(agent,agent||'@example.invalid',now()),(other_user,other_user||'@example.invalid',now());
  INSERT INTO auth.sessions(id,user_id,created_at,aal)
  VALUES(sid,agent,now(),'aal1'),(other_sid,other_user,now(),'aal2');
  INSERT INTO staff_acquisition.staff_directory(auth_user_id,staff_code,display_name,workspace_role,employment_type)
  VALUES(agent,'DQ-QA-STAFF-MFA','Synthetic staff','sales_agent','contract');
  claims := jsonb_build_object('sub',agent::text,'role','authenticated','aal','aal1','session_id',sid::text);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'not_authorized'
  THEN RAISE EXCEPTION 'An invitation alone allowed access'; END IF;
  UPDATE staff_acquisition.staff_directory SET status='active' WHERE auth_user_id=agent;
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'mfa_required'
    OR public.get_my_staff_workspace() ? 'staff'
  THEN RAISE EXCEPTION 'Unverified session exposed staff data'; END IF;
  claims := claims || jsonb_build_object('aal','aal2');
  PERFORM set_config('request.jwt.claims',claims::text,true);
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'mfa_required'
  THEN RAISE EXCEPTION 'AAL2 token without matching session assurance was accepted'; END IF;
  UPDATE auth.sessions SET aal='aal2' WHERE id=sid;
  IF public.get_my_staff_workspace()#>>'{staff,staffCode}' IS DISTINCT FROM 'DQ-QA-STAFF-MFA'
  THEN RAISE EXCEPTION 'Valid staff session did not receive its own profile'; END IF;
  PERFORM set_config('request.jwt.claims',(claims || jsonb_build_object('session_id',other_sid::text))::text,true);
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'sign_in'
  THEN RAISE EXCEPTION 'An unrelated session was accepted'; END IF;
  PERFORM set_config('request.jwt.claims',claims::text,true);
  UPDATE auth.sessions SET created_at=now()-interval '26 hours' WHERE id=sid;
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'reauthenticate'
  THEN RAISE EXCEPTION 'Daily expiry was ignored'; END IF;
  UPDATE auth.sessions SET created_at=now() WHERE id=sid;
  UPDATE staff_acquisition.staff_directory SET status='deactivated',deactivated_at=now() WHERE auth_user_id=agent;
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'not_authorized'
  THEN RAISE EXCEPTION 'Deactivated staff session retained access'; END IF;
  DELETE FROM auth.sessions WHERE id=sid;
  IF public.get_my_staff_workspace()->>'status' IS DISTINCT FROM 'sign_in'
  THEN RAISE EXCEPTION 'Revoked session retained access'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$, 'staff sign-in: invitation, bound MFA, cutoff and immediate deactivation');
SELECT * FROM finish();
ROLLBACK;
