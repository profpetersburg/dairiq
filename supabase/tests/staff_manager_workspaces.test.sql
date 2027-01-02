BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  admin_id uuid:=gen_random_uuid(); admin_sid uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid();
  user_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,8));
  staff_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,8));
  session_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,8));
  roles text[]:=ARRAY['regional_manager','regional_manager','sales_manager','sales_manager','sales_agent','sales_agent','sales_agent','finance'];
  qa_org uuid:=gen_random_uuid(); outsider_org uuid:=gen_random_uuid(); qa_plan uuid:=gen_random_uuid(); sub_id uuid; payment_id uuid:=gen_random_uuid();
  period date:=date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date;
  admin_claims jsonb; claims jsonb[]:=ARRAY[]::jsonb[]; report jsonb; options jsonb; i integer;
  ref text; outside_ref text;
BEGIN
  IF has_function_privilege('anon','public.get_my_staff_team_report(date,integer,integer)','EXECUTE')
    OR has_function_privilege('authenticated','staff_acquisition.manager_team(uuid)','EXECUTE')
    OR has_function_privilege('anon','public.staff_admin_assign_manager(uuid,uuid,uuid,text,text,text)','EXECUTE')
    OR has_table_privilege('authenticated','staff_acquisition.staff_directory','UPDATE')
  THEN RAISE EXCEPTION 'Unsafe manager privileges'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at) SELECT g,g||'@example.invalid',now() FROM unnest(user_ids||ARRAY[admin_id,buyer]) g;
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_id,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(admin_sid,admin_id,now(),'aal2');
  admin_claims:=jsonb_build_object('sub',admin_id::text,'role','authenticated','aal','aal2','session_id',admin_sid::text);
  FOR i IN 1..8 LOOP
    INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(session_ids[i],user_ids[i],now(),'aal2');
    INSERT INTO staff_acquisition.staff_directory(id,auth_user_id,staff_code,display_name,workspace_role,employment_type,status)
    VALUES(staff_ids[i],user_ids[i],'DQ-'||left(upper(replace(staff_ids[i]::text,'-','')),20),'Manager QA '||i,roles[i],'contract','active');
    claims:=array_append(claims,jsonb_build_object('sub',user_ids[i]::text,'role','authenticated','aal','aal2','session_id',session_ids[i]::text));
  END LOOP;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  IF NOT public.staff_admin_assign_manager(staff_ids[3],staff_ids[1],NULL,'Rift Valley',NULL,'QA initial assignment')
    OR NOT public.staff_admin_assign_manager(staff_ids[4],staff_ids[2],NULL,'Central',NULL,'QA initial assignment')
    OR NOT public.staff_admin_assign_manager(staff_ids[5],staff_ids[3],NULL,'Eldoret',NULL,'QA initial assignment')
    OR NOT public.staff_admin_assign_manager(staff_ids[6],staff_ids[4],NULL,'Nairobi',NULL,'QA initial assignment')
    OR NOT public.staff_admin_assign_manager(staff_ids[7],staff_ids[1],NULL,'Kitale',NULL,'QA initial assignment')
  THEN RAISE EXCEPTION 'Assignment failed'; END IF;
  options:=public.staff_admin_team_options(staff_ids[5],'Manager QA',50,0);
  IF options->'currentManager'->>'id' IS DISTINCT FROM staff_ids[3]::text OR options->>'territory'<>'Eldoret'
    OR NOT EXISTS(SELECT FROM jsonb_array_elements(options->'managers') e WHERE e->>'id'=staff_ids[1]::text)
    OR EXISTS(SELECT FROM jsonb_array_elements(options->'managers') e WHERE e->>'id'=staff_ids[6]::text)
  THEN RAISE EXCEPTION 'Manager choices/current assignment incorrect: %',options; END IF;
  IF public.staff_admin_assign_manager(staff_ids[5],staff_ids[3],staff_ids[3],'Eldoret','Eldoret','QA no-op')
  THEN RAISE EXCEPTION 'Unchanged assignment was written'; END IF;
  BEGIN PERFORM public.staff_admin_assign_manager(staff_ids[5],staff_ids[4],NULL,'Eldoret','Eldoret','QA stale');
    RAISE EXCEPTION 'Stale assignment accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.staff_admin_assign_manager(staff_ids[1],staff_ids[3],NULL,NULL,NULL,'QA cycle attempt');
    RAISE EXCEPTION 'Cycle accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_assign_manager(staff_ids[5],staff_ids[8],staff_ids[3],NULL,'Eldoret','QA Finance manager');
    RAISE EXCEPTION 'Invalid manager role accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_assign_manager(staff_ids[3],staff_ids[3],staff_ids[1],NULL,'Rift Valley','QA self');
    RAISE EXCEPTION 'Self assignment accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- Real evidence views, synthetic identities only. These inserts are rolled back and contact no providers.
  ref:=upper(replace(gen_random_uuid()::text,'-','')); outside_ref:=upper(replace(gen_random_uuid()::text,'-',''));
  INSERT INTO staff_acquisition.referral_codes(code,staff_id) VALUES(ref,staff_ids[5]),(outside_ref,staff_ids[6]);
  PERFORM set_config('request.jwt.claims','{}',true);
  INSERT INTO public.organisations(id,name,owner_user_id) VALUES(qa_org,'QA team farm',buyer),(outsider_org,'QA outside farm',buyer);
  INSERT INTO staff_acquisition.attributions(acquisition_type,subject_id,staff_id,referral_code,attributed_at) VALUES
    ('farmer',qa_org,staff_ids[5],ref,now()),('farmer',outsider_org,staff_ids[6],outside_ref,now());
  INSERT INTO public.subscription_plans(id,name,monthly_price,annual_price,currency) VALUES(qa_plan,'QA manager plan '||qa_plan,1000,12000,'KES');
  INSERT INTO public.org_subscriptions(org_id,plan_id,status,billing_cycle) VALUES(qa_org,qa_plan,'ACTIVE','monthly') ON CONFLICT(org_id) DO UPDATE SET plan_id=excluded.plan_id,status='ACTIVE' RETURNING id INTO sub_id;
  INSERT INTO public.payments(id,org_id,subscription_id,plan_id,user_id,amount,currency,payment_method,provider,status,billing_cycle,provider_ref,paystack_reference,created_at,completed_at)
    VALUES(payment_id,qa_org,sub_id,qa_plan,buyer,1000,'KES','card','paystack','COMPLETED','monthly','qa-'||payment_id,'qa-'||payment_id,now(),now());
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  PERFORM public.staff_admin_set_monthly_target(staff_ids[5],period,'farmer',2,0,'QA team target');
  PERFORM public.staff_admin_set_monthly_target(staff_ids[6],period,'farmer',9,0,'QA outside target');
  -- Sales manager: exactly the direct agent, team KPI totals independent of pagination.
  PERFORM set_config('request.jwt.claims',claims[3]::text,true);
  report:=public.get_my_staff_team_report(period,1,0);
  IF report->>'totalStaff'<>'1' OR report->'staff'->0->>'id' IS DISTINCT FROM staff_ids[5]::text
    OR report->'summary'->>'referred'<>'1' OR report->'summary'->>'qualified'<>'1'
    OR report->'summary'->>'target'<>'2' OR report->'summary'->>'targetActual'<>'1'
    OR report->'summary'->>'remaining'<>'1' OR report->'summary'->>'firstSalesMinor'<>'100000'
    OR report->'categories'->0->>'targetActual'<>'1' OR report::text ~ 'earnedMinor|paidMinor|recovery|reference|email|phone|evidence'
  THEN RAISE EXCEPTION 'Scoped performance/target mismatch or private data leak: %',report; END IF;
  report:=public.get_my_staff_team_report(period,1,1);
  IF jsonb_array_length(report->'staff')<>0 OR report->'summary'->>'referred'<>'1' THEN RAISE EXCEPTION 'Pagination changed totals'; END IF;
  BEGIN PERFORM public.staff_admin_team_options(staff_ids[5]); RAISE EXCEPTION 'Manager accessed admin options'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_assign_manager(staff_ids[5],NULL,staff_ids[3],NULL,'Eldoret','QA forbidden'); RAISE EXCEPTION 'Manager changed assignment'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff_ids[5],period,'farmer',3,1,'QA forbidden'); RAISE EXCEPTION 'Manager changed target'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_sales_performance(period,staff_ids[6]); RAISE EXCEPTION 'Manager opened unrelated staff report'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_commission_ledger(staff_ids[5]); RAISE EXCEPTION 'Manager opened subordinate commission'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Regional manager sees own managers and agents, but not another region.
  PERFORM set_config('request.jwt.claims',claims[1]::text,true);
  report:=public.get_my_staff_team_report(period,25,0);
  IF report->>'totalStaff'<>'3' OR report->'summary'->>'target'<>'2' OR report->'summary'->>'referred'<>'1'
    OR EXISTS(SELECT FROM jsonb_array_elements(report->'staff') e WHERE e->>'id' IN (staff_ids[2]::text,staff_ids[4]::text,staff_ids[6]::text))
  THEN RAISE EXCEPTION 'Regional isolation failed: %',report; END IF;
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  report:=public.get_my_staff_team_report(period);
  IF report->>'totalStaff'<>'2' OR report->'summary'->>'target'<>'9' OR report->'summary'->>'qualified'<>'0'
  THEN RAISE EXCEPTION 'Other regional scope incorrect: %',report; END IF;
  FOR i IN 5..8 LOOP
    PERFORM set_config('request.jwt.claims',claims[i]::text,true);
    BEGIN PERFORM public.get_my_staff_team_report(period); RAISE EXCEPTION 'Non-manager accessed team data'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  PERFORM set_config('request.jwt.claims',(claims[1]||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.get_my_staff_team_report(period); RAISE EXCEPTION 'AAL1 accessed team data'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  PERFORM public.staff_admin_assign_manager(staff_ids[5],staff_ids[4],staff_ids[3],'Nairobi','Eldoret','QA reassigned');
  IF (SELECT staff_id FROM staff_acquisition.attributions WHERE acquisition_type='farmer' AND subject_id=qa_org) IS DISTINCT FROM staff_ids[5]
    OR (SELECT count(*) FROM staff_acquisition.admin_audit WHERE staff_id=staff_ids[5] AND action='reporting_line_changed')<>2
  THEN RAISE EXCEPTION 'Reassignment changed attribution or lost audit'; END IF;
  PERFORM set_config('request.jwt.claims',claims[3]::text,true);
  IF public.get_my_staff_team_report(period)->>'totalStaff'<>'0' THEN RAISE EXCEPTION 'Former manager retained access'; END IF;
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  report:=public.get_my_staff_team_report(period);
  IF report->>'totalStaff'<>'3' OR report->'summary'->>'target'<>'11' OR report->'summary'->>'firstSalesMinor'<>'100000'
  THEN RAISE EXCEPTION 'New reporting line lacks scoped data'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  PERFORM public.staff_admin_deactivate(staff_ids[4]);
  BEGIN PERFORM public.staff_admin_assign_manager(staff_ids[7],staff_ids[4],staff_ids[1],NULL,'Kitale','QA inactive manager'); RAISE EXCEPTION 'Inactive manager accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims[4]::text,true);
  BEGIN PERFORM public.get_my_staff_team_report(period); RAISE EXCEPTION 'Deactivated manager retained access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  report:=public.get_my_staff_team_report(period);
  IF report->>'totalStaff'<>'1' OR report->'summary'->>'target'<>'0' THEN RAISE EXCEPTION 'Inactive intermediary retained regional access to agents'; END IF;
  BEGIN PERFORM public.get_my_staff_team_report((period+interval '1 month')::date); RAISE EXCEPTION 'Future sales month accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  UPDATE auth.sessions SET created_at=now()-interval '2 days' WHERE id=session_ids[2];
  BEGIN PERFORM public.get_my_staff_team_report(period); RAISE EXCEPTION 'Expired manager session accessed team data'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$,'staff manager hierarchy: scoped sales, targets, reporting, reassignment, permissions, MFA and deactivation');
SELECT * FROM finish();
ROLLBACK;
