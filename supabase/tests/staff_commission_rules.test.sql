BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE admin uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); other_sid uuid:=gen_random_uuid();
  claims jsonb; current_rule staff_acquisition.rule_versions; result integer; response jsonb; changed_id uuid;
BEGIN
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(admin,admin||'@example.invalid',now()),(outsider,outsider||'@example.invalid',now());
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(sid,admin,now(),'aal2'),(other_sid,outsider,now(),'aal2');
  claims:=jsonb_build_object('sub',admin::text,'role','authenticated','aal','aal2','session_id',sid::text);
  IF has_function_privilege('anon','public.staff_admin_commission_rules()','EXECUTE') OR has_function_privilege('anon','public.staff_admin_create_commission_rule(text,integer,integer,integer,bigint,text)','EXECUTE') OR has_table_privilege('authenticated','staff_acquisition.rule_versions','INSERT') THEN RAISE EXCEPTION 'Rule privileges unsafe'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',outsider::text,'role','authenticated','aal','aal2','session_id',other_sid::text)::text,true);
  BEGIN PERFORM public.staff_admin_commission_rules(); RAISE EXCEPTION 'Non-admin rules read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_create_commission_rule('farmer',1,1,1200,NULL,'QA'); RAISE EXCEPTION 'Non-admin rule write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_admin_commission_rules(); RAISE EXCEPTION 'AAL1 rules read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims::text,true);
  SELECT * INTO current_rule FROM staff_acquisition.rule_versions WHERE acquisition_type='farmer' ORDER BY version DESC LIMIT 1;
  BEGIN PERFORM public.staff_admin_create_commission_rule('farmer',current_rule.version,2,1200,NULL,'QA invalid'); RAISE EXCEPTION 'Farmer threshold invalid accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_create_commission_rule('driver',1,5,1200,NULL,'QA invalid'); RAISE EXCEPTION 'Partner percentage accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_create_commission_rule('farmer',current_rule.version,1,current_rule.rate_bps,NULL,'QA no-op'); RAISE EXCEPTION 'No-op accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  result:=public.staff_admin_create_commission_rule('farmer',current_rule.version,1,CASE WHEN current_rule.rate_bps=1200 THEN 1300 ELSE 1200 END,NULL,'QA new version');
  IF result<>current_rule.version+1 OR NOT EXISTS(SELECT FROM staff_acquisition.rule_versions WHERE id=current_rule.id AND rate_bps=current_rule.rate_bps) THEN RAISE EXCEPTION 'Version not immutable'; END IF;
  SELECT id INTO changed_id FROM staff_acquisition.rule_versions WHERE acquisition_type='farmer' AND version=result AND approval_state='draft' AND activation_share_bps=10000;
  IF changed_id IS NULL OR NOT EXISTS(SELECT FROM staff_acquisition.admin_audit WHERE actor_id=admin AND action='commission_rule_created' AND detail->>'new_rule_id'=changed_id::text AND detail->>'reason'='QA new version') THEN RAISE EXCEPTION 'Draft/audit missing'; END IF;
  BEGIN PERFORM public.staff_admin_create_commission_rule('farmer',current_rule.version,1,1400,NULL,'QA stale'); RAISE EXCEPTION 'Stale write accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  SELECT * INTO current_rule FROM staff_acquisition.rule_versions WHERE acquisition_type='driver' ORDER BY version DESC LIMIT 1;
  result:=public.staff_admin_create_commission_rule('driver',current_rule.version,6,NULL,65000,'QA fixed rate');
  response:=public.staff_admin_commission_rules();
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(response) j WHERE j->>'acquisition_type'='driver' AND (j->>'version')::int=result AND (j->>'fixed_minor')::bigint=65000 AND (j->>'threshold')::int=6) THEN RAISE EXCEPTION 'Fixed rule missing'; END IF;
END;
$fixture$;
$assertions$,'staff commission rules: MFA, validation, append-only versions, optimistic locking, fixed and percentage drafts, audit');
SELECT * FROM finish();
ROLLBACK;
