BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  admin_id uuid:=gen_random_uuid(); admin_sid uuid:=gen_random_uuid(); user_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,5));
  staff_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,5)); session_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,5));
  roles text[]:=ARRAY['sales_manager','sales_agent','sales_agent','regional_manager','finance'];
  refs text[]:=ARRAY(SELECT upper(replace(gen_random_uuid()::text,'-','')) FROM generate_series(1,5));
  admin_claims jsonb; claims jsonb[]:=ARRAY[]::jsonb[]; i integer;
  lead_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,4));
  applicants uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,4));
  kinds text[]:=ARRAY['farmer','driver','vet','supplier'];
  outside_lead uuid:=gen_random_uuid(); outside_contact uuid:=gen_random_uuid(); moved_lead uuid:=gen_random_uuid(); moved_contact uuid:=gen_random_uuid();
  wrong_lead uuid:=gen_random_uuid(); wrong_contact uuid:=gen_random_uuid(); late_lead uuid:=gen_random_uuid(); late_contact uuid:=gen_random_uuid();
  subject uuid; qa_org uuid; qa_plan uuid:=gen_random_uuid(); qa_sub uuid; qa_payment uuid:=gen_random_uuid();
  today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date; output jsonb; lead jsonb; version_no integer;
BEGIN
  IF has_table_privilege('authenticated','staff_acquisition.crm_leads','SELECT')
    OR has_table_privilege('service_role','staff_acquisition.crm_events','INSERT')
    OR has_table_privilege('authenticated','staff_acquisition.crm_signup_links','UPDATE')
    OR has_function_privilege('anon','public.staff_crm_list(boolean,text,text,text,boolean,integer,integer)','EXECUTE')
    OR has_function_privilege('authenticated','staff_acquisition.crm_scope(boolean)','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe CRM grants'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at) SELECT u,u||'@example.invalid',now() FROM unnest(user_ids||ARRAY[admin_id]) u;
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_id,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(admin_sid,admin_id,now(),'aal2');
  admin_claims:=jsonb_build_object('sub',admin_id::text,'role','authenticated','aal','aal2','session_id',admin_sid::text);
  FOR i IN 1..5 LOOP
    INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(session_ids[i],user_ids[i],now(),'aal2');
    INSERT INTO staff_acquisition.staff_directory(id,auth_user_id,staff_code,display_name,workspace_role,employment_type,status)
    VALUES(staff_ids[i],user_ids[i],'DQ-'||left(refs[i],20),'CRM QA '||i,roles[i],'contract','active');
    INSERT INTO staff_acquisition.referral_codes(code,staff_id) VALUES(refs[i],staff_ids[i]);
    claims:=array_append(claims,jsonb_build_object('sub',user_ids[i]::text,'role','authenticated','aal','aal2','session_id',session_ids[i]::text));
  END LOOP;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  PERFORM public.staff_admin_assign_manager(staff_ids[2],staff_ids[1],NULL,'Eldoret',NULL,'QA initial');
  PERFORM public.staff_admin_assign_manager(staff_ids[1],staff_ids[4],NULL,'Rift Valley',NULL,'QA initial');
  PERFORM public.staff_crm_create(true,outside_lead,staff_ids[3],'farmer','Outside QA',outside_contact||'@example.invalid',NULL,'Central',today,NULL,true);
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  FOR i IN 1..4 LOOP
    IF public.staff_crm_create(false,lead_ids[i],NULL,kinds[i],'CRM QA prospect '||i,upper(applicants[i]||'@example.invalid'),NULL,'Eldoret',today,'QA consented lead',true)<>lead_ids[i] THEN RAISE EXCEPTION 'Lead creation failed'; END IF;
  END LOOP;
  IF public.staff_crm_create(false,lead_ids[1],NULL,'farmer','CRM QA prospect 1',applicants[1]||'@example.invalid',NULL,'Eldoret',today,'QA consented lead',true)<>lead_ids[1]
    OR (SELECT count(*) FROM staff_acquisition.crm_events WHERE lead_id=lead_ids[1])<>1
  THEN RAISE EXCEPTION 'Create idempotency failed'; END IF;
  BEGIN PERFORM public.staff_crm_create(false,gen_random_uuid(),NULL,'farmer','Duplicate',applicants[1]||'@example.invalid',NULL,NULL,NULL,NULL,true);
    RAISE EXCEPTION 'Duplicate lead accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN PERFORM public.staff_crm_create(false,gen_random_uuid(),NULL,'driver','No permission','p@example.invalid',NULL,NULL,NULL,NULL,false);
    RAISE EXCEPTION 'Permission not required'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_crm_create(false,gen_random_uuid(),NULL,'driver','No contact',NULL,NULL,NULL,NULL,NULL,true);
    RAISE EXCEPTION 'Missing contact accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  output:=public.staff_crm_list(false,NULL,NULL,'',true,1,0);
  IF output->'summary'->>'total'<>'4' OR output->'summary'->>'due'<>'4' OR output->>'total'<>'4' OR jsonb_array_length(output->'leads')<>1
  THEN RAISE EXCEPTION 'Pipeline due/pagination mismatch: %',output; END IF;
  IF public.staff_crm_update(false,lead_ids[1],1,'CRM QA prospect 1',applicants[1]||'@example.invalid',NULL,'Eldoret','contacted',today+1,'Called and agreed a follow up')<>2
  THEN RAISE EXCEPTION 'Stage update failed'; END IF;
  BEGIN PERFORM public.staff_crm_update(false,lead_ids[1],1,'CRM QA prospect 1',applicants[1]||'@example.invalid',NULL,'Eldoret','interested',NULL,NULL);
    RAISE EXCEPTION 'Stale edit accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.staff_crm_update(false,lead_ids[1],2,'CRM QA prospect 1',applicants[1]||'@example.invalid',NULL,'Eldoret','qualified',NULL,NULL);
    RAISE EXCEPTION 'Manual qualification accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_crm_history(false,outside_lead); RAISE EXCEPTION 'Cross-team history accessed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_crm_update(false,outside_lead,1,'Forbidden',outside_contact||'@example.invalid',NULL,NULL,'contacted',NULL,NULL);
    RAISE EXCEPTION 'Cross-team update accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_crm_assign(false,lead_ids[1],2,staff_ids[1],'Forbidden agent transfer'); RAISE EXCEPTION 'Agent transfer accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.staff_crm_create(false,moved_lead,NULL,'supplier','Moved QA',moved_contact||'@example.invalid',NULL,NULL,today,NULL,true);
  PERFORM public.staff_crm_create(false,wrong_lead,NULL,'driver','Wrong role QA',wrong_contact||'@example.invalid',NULL,NULL,today,NULL,true);
  -- Manager only sees assigned team and can reassign to self, not outside the team.
  PERFORM set_config('request.jwt.claims',claims[1]::text,true);
  IF public.staff_crm_list(false)->'summary'->>'total'<>'6' OR public.staff_crm_assignable(false)->>'total'<>'2'
  THEN RAISE EXCEPTION 'Manager scope mismatch'; END IF;
  BEGIN PERFORM public.staff_crm_assign(false,moved_lead,1,staff_ids[3],'Outside team'); RAISE EXCEPTION 'Cross-team assignment accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF public.staff_crm_assign(false,moved_lead,1,staff_ids[1],'Manager will follow up')<>2 THEN RAISE EXCEPTION 'Transfer failed'; END IF;
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  IF public.staff_crm_list(false)->'summary'->>'total'<>'5' THEN RAISE EXCEPTION 'Former owner retained reassigned lead'; END IF;
  PERFORM set_config('request.jwt.claims',claims[4]::text,true);
  IF public.staff_crm_list(false)->'summary'->>'total'<>'6' THEN RAISE EXCEPTION 'Region scope mismatch'; END IF;
  PERFORM set_config('request.jwt.claims',claims[3]::text,true);
  IF public.staff_crm_list(false)->'summary'->>'total'<>'1' THEN RAISE EXCEPTION 'Unrelated agent scope mismatch'; END IF;
  PERFORM set_config('request.jwt.claims',claims[5]::text,true);
  BEGIN PERFORM public.staff_crm_list(false); RAISE EXCEPTION 'Finance CRM access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(claims[2]||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_crm_list(false); RAISE EXCEPTION 'AAL1 CRM access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Signup observation and real attributed profile insertion, for all four account types.
  UPDATE public.marketplace_delivery_settings SET allow_self_registered_drivers=true WHERE id;
  FOR i IN 1..4 LOOP
    INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
      VALUES(applicants[i],applicants[i]||'@example.invalid',now(),jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type',kinds[i],'code',refs[2])));
    IF NOT EXISTS(SELECT FROM staff_acquisition.crm_signup_links WHERE lead_id=lead_ids[i] AND auth_user_id=applicants[i] AND subject_id IS NULL)
    THEN RAISE EXCEPTION 'Missing signup match %',kinds[i]; END IF;
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',applicants[i]::text,'role','authenticated')::text,true);
    IF i=1 THEN INSERT INTO public.farms(name,user_id,country,currency) VALUES('QA CRM Farm',applicants[i],'Kenya','KES') RETURNING org_id INTO qa_org; subject:=qa_org;
    ELSIF i=2 THEN SELECT (public.register_as_driver('QA CRM Driver','+254700123456',applicants[i]||'@example.invalid')).id INTO subject;
    ELSIF i=3 THEN INSERT INTO public.veterinarian_profiles(user_id,full_name,registration_number,qualification) VALUES(applicants[i],'QA CRM Vet',applicants[i]::text,'QA') RETURNING id INTO subject;
    ELSE INSERT INTO public.suppliers(user_id,legal_name) VALUES(applicants[i],'QA CRM Supplier') RETURNING id INTO subject;
    END IF;
    IF NOT EXISTS(SELECT FROM staff_acquisition.crm_signup_links WHERE lead_id=lead_ids[i] AND subject_id=subject AND registered_at IS NOT NULL)
      OR NOT EXISTS(SELECT FROM staff_acquisition.attributions WHERE acquisition_type=kinds[i] AND subject_id=subject AND staff_id=staff_ids[2])
    THEN RAISE EXCEPTION 'Missing registration evidence %',kinds[i]; END IF;
  END LOOP;
  -- Same verified email and old assigned owner's referral can match after reassignment, without shifting attribution.
  INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES(moved_contact,moved_contact||'@example.invalid',now(),
    jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type','supplier','code',refs[2])));
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',moved_contact::text,'role','authenticated')::text,true);
  INSERT INTO public.suppliers(user_id,legal_name) VALUES(moved_contact,'QA reassigned supplier') RETURNING id INTO subject;
  IF NOT EXISTS(SELECT FROM staff_acquisition.crm_signup_links WHERE lead_id=moved_lead AND subject_id=subject AND referral_staff_id=staff_ids[2])
    OR NOT EXISTS(SELECT FROM staff_acquisition.attributions WHERE subject_id=subject AND staff_id=staff_ids[2])
  THEN RAISE EXCEPTION 'Reassignment shifted or lost original referral'; END IF;
  -- Wrong acquisition type or a referral captured before lead creation must not link; signup still works.
  INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES(wrong_contact,wrong_contact||'@example.invalid',now(),
    jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type','supplier','code',refs[2])));
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',wrong_contact::text,'role','authenticated')::text,true);
  INSERT INTO public.suppliers(user_id,legal_name) VALUES(wrong_contact,'QA different category');
  IF EXISTS(SELECT FROM staff_acquisition.crm_signup_links WHERE lead_id=wrong_lead) THEN RAISE EXCEPTION 'Wrong acquisition linked'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES(late_contact,late_contact||'@example.invalid',now(),
    jsonb_build_object('dairiq_staff_referral',jsonb_build_object('type','supplier','code',refs[2])));
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  PERFORM public.staff_crm_create(false,late_lead,NULL,'supplier','Late QA',late_contact||'@example.invalid',NULL,NULL,NULL,NULL,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',late_contact::text,'role','authenticated')::text,true);
  INSERT INTO public.suppliers(user_id,legal_name) VALUES(late_contact,'QA later lead');
  IF EXISTS(SELECT FROM staff_acquisition.crm_signup_links WHERE lead_id=late_lead) THEN RAISE EXCEPTION 'Retroactive lead linkage'; END IF;
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  output:=public.staff_crm_list(false,'registered');
  IF output->>'total'<>'4' OR output->'summary'->>'qualified'<>'0' THEN RAISE EXCEPTION 'Registration KPI incorrect: %',output; END IF;
  BEGIN PERFORM public.staff_crm_update(false,lead_ids[1],2,'CRM QA prospect 1',wrong_contact||'@example.invalid',NULL,'Eldoret','contacted',today,NULL);
    RAISE EXCEPTION 'Linked email overwritten'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- Qualified only from verified subscription evidence; payout remains untouched.
  INSERT INTO public.subscription_plans(id,name,monthly_price,annual_price,currency) VALUES(qa_plan,'QA CRM plan '||qa_plan,1000,12000,'KES');
  INSERT INTO public.org_subscriptions(org_id,plan_id,status,billing_cycle) VALUES(qa_org,qa_plan,'ACTIVE','monthly')
    ON CONFLICT(org_id) DO UPDATE SET plan_id=excluded.plan_id,status='ACTIVE' RETURNING id INTO qa_sub;
  INSERT INTO public.payments(id,org_id,subscription_id,plan_id,user_id,amount,currency,payment_method,provider,status,billing_cycle,provider_ref,paystack_reference,created_at,completed_at)
    VALUES(qa_payment,qa_org,qa_sub,qa_plan,applicants[1],1000,'KES','card','paystack','COMPLETED','monthly','qa-'||qa_payment,'qa-'||qa_payment,now(),now());
  output:=public.staff_crm_list(false,'qualified');
  IF output->>'total'<>'1' OR output->'leads'->0->>'id'<>lead_ids[1]::text
    OR EXISTS(SELECT FROM staff_acquisition.commission_earnings WHERE staff_id=staff_ids[2])
  THEN RAISE EXCEPTION 'Qualification/payment isolation failed: %',output; END IF;
  UPDATE public.payments SET status='FAILED' WHERE id=qa_payment;
  IF public.staff_crm_list(false,'qualified')->>'total'<>'0' THEN RAISE EXCEPTION 'Invalidated payment still qualifies lead'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  PERFORM public.staff_admin_deactivate(staff_ids[2]);
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  BEGIN PERFORM public.staff_crm_list(false); RAISE EXCEPTION 'Deactivated staff CRM access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  IF public.staff_crm_history(true,lead_ids[1])->>'total'<>'2' THEN RAISE EXCEPTION 'Lead history not preserved'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$,'CRM lead permissions, audit, reassignment, duplicate prevention, all-four referral signup, verified conversion and commission isolation');
SELECT * FROM finish();
ROLLBACK;
