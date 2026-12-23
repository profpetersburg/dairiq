BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  cohort_month date:=date_trunc('month',(now()-interval '2 days') AT TIME ZONE 'Africa/Nairobi')::date;
  targets jsonb; target_kind text; future_month date; report jsonb; expected_sales_count integer:=1; expected_sales_minor bigint:=200000; previous_sub uuid; previous_payment uuid:=gen_random_uuid(); other_org uuid:=gen_random_uuid(); previous_org uuid:=gen_random_uuid(); buyer3 uuid:=gen_random_uuid(); buyer4 uuid:=gen_random_uuid();
  bank_profile uuid:=gen_random_uuid(); mpesa_profile uuid:=gen_random_uuid(); replacement uuid:=gen_random_uuid(); corrected uuid:=gen_random_uuid();
  checker uuid:=gen_random_uuid(); checker_sid uuid:=gen_random_uuid(); checker_staff uuid:=gen_random_uuid(); checker_claims jsonb; admin uuid:=gen_random_uuid(); agent uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); buyer2 uuid:=gen_random_uuid();
  driver_user uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid(); vet_user uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  admin_sid uuid:=gen_random_uuid(); agent_sid uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); other_staff uuid:=gen_random_uuid();
  ref text:=upper(replace(gen_random_uuid()::text,'-','')); ref2 text:=upper(replace(gen_random_uuid()::text,'-',''));
  org uuid:=gen_random_uuid(); org2 uuid:=gen_random_uuid(); plan uuid:=gen_random_uuid(); sub uuid; sub2 uuid;
  driver uuid:=gen_random_uuid(); supplier uuid:=gen_random_uuid(); vet uuid:=gen_random_uuid(); farm uuid:=gen_random_uuid(); billing uuid:=gen_random_uuid();
  pay1 uuid:=gen_random_uuid(); pay2 uuid:=gen_random_uuid(); renewal uuid:=gen_random_uuid(); ord uuid; payment uuid; assignment uuid; first_order uuid; first_market_payment uuid; wallet uuid;
  consult uuid; invoice uuid; vet_pay uuid; first_vet_pay uuid; i integer; out jsonb; admin_claims jsonb; agent_claims jsonb; snap record; refs jsonb; earning uuid; first_earning uuid; driver_earning uuid; ledger jsonb; rule_id uuid; reviewed_evidence jsonb; attempt1 uuid:=gen_random_uuid(); attempt2 uuid:=gen_random_uuid(); attempt3 uuid:=gen_random_uuid(); month_start date:=date_trunc('month',now() AT TIME ZONE 'Africa/Nairobi')::date; paid_date date:=(now() AT TIME ZONE 'Africa/Nairobi')::date; payout_ref text:='QA-'||gen_random_uuid(); rec1 uuid; rec2 uuid; rr1 text:='QA-'||gen_random_uuid(); rr2 text:='QA-'||gen_random_uuid(); stmt jsonb; attempt4 uuid:=gen_random_uuid(); earning2 uuid;
BEGIN
  IF has_table_privilege('authenticated','staff_acquisition.commission_review_snapshots','SELECT')
    OR has_table_privilege('service_role','staff_acquisition.commission_review_snapshots','INSERT')
    OR has_function_privilege('anon','public.staff_admin_capture_commission_review(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','staff_acquisition.calculate_commission_preview(uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe commission privileges'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at)
    SELECT v,v||'@example.invalid',now() FROM unnest(ARRAY[admin,agent,buyer,buyer2,driver_user,seller,vet_user,outsider,checker,buyer3,buyer4]) v;
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(admin_sid,admin,now(),'aal2'),(agent_sid,agent,now(),'aal2'),(checker_sid,checker,now(),'aal2');
  INSERT INTO staff_acquisition.staff_directory(id,auth_user_id,staff_code,display_name,workspace_role,employment_type,status) VALUES
    (staff,agent,'DQ-'||left(ref,20),'QA agent','sales_agent','contract','active'),(other_staff,outsider,'DQ-'||left(ref2,20),'QA other','sales_agent','contract','active'),(checker_staff,checker,'DQ-'||left(upper(replace(checker::text,'-','')),20),'QA finance','finance','contract','active');
  INSERT INTO staff_acquisition.referral_codes(code,staff_id) VALUES(ref,staff),(ref2,other_staff);
  INSERT INTO public.organisations(id,name,owner_user_id) VALUES(org,'QA commission farm',buyer),(org2,'QA commission farm MPESA',buyer2);
  INSERT INTO public.organisations(id,name,owner_user_id) VALUES(other_org,'QA report month start',buyer3),(previous_org,'QA report previous month',buyer4);
  INSERT INTO public.subscription_plans(id,name,monthly_price,annual_price,currency) VALUES(plan,'QA commission plan '||plan,1000,12000,'KES');
  INSERT INTO public.org_subscriptions(org_id,plan_id,status,billing_cycle) VALUES(org,plan,'ACTIVE','monthly') ON CONFLICT(org_id) DO UPDATE SET plan_id=excluded.plan_id,status='ACTIVE' RETURNING id INTO sub;
  INSERT INTO public.org_subscriptions(org_id,plan_id,status,billing_cycle) VALUES(org2,plan,'ACTIVE','monthly') ON CONFLICT(org_id) DO UPDATE SET plan_id=excluded.plan_id,status='ACTIVE' RETURNING id INTO sub2;
  INSERT INTO public.farms(id,name,user_id,org_id,country,currency) VALUES(farm,'QA commission farm',buyer,org,'Kenya','KES');
  INSERT INTO public.suppliers(id,user_id,legal_name,physical_address,status) VALUES(supplier,seller,'QA supplier','QA address','APPROVED');
  INSERT INTO public.delivery_drivers(id,user_id,full_name,phone,verification_status) VALUES(driver,driver_user,'QA driver','+254700123499','VERIFIED');
  INSERT INTO public.veterinarian_profiles(id,user_id,full_name,registration_number,qualification,verification_status,reviewed_by,reviewed_at) VALUES(vet,vet_user,'QA vet',vet_user::text,'DVM','APPROVED',admin,now());
  INSERT INTO public.vet_billing_accounts(id,account_type,owner_user_id) VALUES(billing,'INDIVIDUAL',vet_user);
  INSERT INTO staff_acquisition.attributions(acquisition_type,subject_id,staff_id,referral_code,attributed_at) VALUES
    ('farmer',org,staff,ref,now()-interval '2 days'),('farmer',org2,staff,ref,now()-interval '2 days'),
    ('supplier',supplier,staff,ref,now()-interval '2 days'),('driver',driver,staff,ref,now()-interval '2 days'),
    ('vet',vet,staff,ref,now()-interval '2 days'),
    ('farmer',other_org,other_staff,ref2,cohort_month::timestamp AT TIME ZONE 'Africa/Nairobi'),
    ('farmer',previous_org,other_staff,ref2,(cohort_month::timestamp AT TIME ZONE 'Africa/Nairobi')-interval '1 microsecond');
  INSERT INTO public.payments(id,org_id,subscription_id,plan_id,user_id,amount,currency,payment_method,provider,status,billing_cycle,provider_ref,paystack_reference,created_at,completed_at)
  VALUES(pay1,org,sub,plan,buyer,1000,'KES','card','paystack','COMPLETED','monthly','qa-'||pay1,'qa-'||pay1,now()-interval '1 hour',now()-interval '1 hour'),
    (renewal,org,sub,plan,buyer,1200,'KES','card','paystack','COMPLETED','monthly','qa-'||renewal,'qa-'||renewal,now(),now());
  INSERT INTO public.payments(id,org_id,subscription_id,plan_id,user_id,amount,currency,payment_method,provider,status,billing_cycle,mpesa_receipt_number,result_code,completed_at)
    VALUES(pay2,org2,sub2,plan,buyer2,2000,'KES','mpesa','mpesa','COMPLETED','monthly','qa-'||pay2,0,now());
  IF (SELECT sum(estimated_minor) FROM staff_acquisition.calculate_commission_preview(staff))<>45000
     OR (SELECT sum(progress) FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type='farmer')<>2
  THEN RAISE EXCEPTION 'First subscription / both providers failed'; END IF;
  report:=staff_acquisition.sales_performance(staff,cohort_month,25,0);
  IF report->'summary'->>'referred'<>'5' OR report->'summary'->>'qualified'<>'2' OR report->'summary'->>'firstSubscriptionMinor'<>'300000'
     OR report->'summary'->>'earnedMinor'<>'0' OR report->'summary'->>'paidMinor'<>'0'
  THEN RAISE EXCEPTION 'Pre-qualification reporting incorrect: %',report; END IF;
  -- A cancelled/pending/unverified or wrong-value order must never count. Use actual source records.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',buyer::text,'role','authenticated')::text,true);
  FOR i IN 1..6 LOOP
    ord:=gen_random_uuid();payment:=gen_random_uuid();assignment:=gen_random_uuid();
    IF i=1 THEN first_order:=ord;first_market_payment:=payment;END IF;
    INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,fulfilment_method,status,currency,subtotal,total_amount,commission_amount,supplier_payable,wallet_applied_amount,balance_due_amount,delivered_at,payment_id)
      VALUES(ord,'QA-C-'||ord,buyer,supplier,'DELIVERY','DELIVERED','KES',100,100,5,95,0,100,now(),payment);
    INSERT INTO public.marketplace_payments(id,order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,provider_ref,verified_at,verification_source,raw_callback)
      VALUES(payment,ord,buyer,supplier,100,'KES','CARD','paystack','SUCCEEDED','qa-'||payment,now(),'CALLBACK',
        CASE WHEN i=6 THEN '{"domain":"test"}'::jsonb ELSE '{}'::jsonb END);
    INSERT INTO public.delivery_assignments(id,order_id,supplier_id,driver_id,assigned_by,status,journey_stage,completed_at)
      VALUES(assignment,ord,supplier,driver,seller,'ASSIGNED','OFFERED',NULL);
    INSERT INTO public.delivery_confirmation_codes(assignment_id,driver_id,verified_at) VALUES(assignment,driver,now());
    UPDATE public.delivery_assignments SET status='COMPLETED',journey_stage='COMPLETED',completed_at=now() WHERE id=assignment;
    IF i=4 AND EXISTS(SELECT FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type IN ('driver','supplier') AND estimated_minor<>0)
    THEN RAISE EXCEPTION 'Premature partner qualification'; END IF;
  END LOOP;
  IF (SELECT sum(estimated_minor) FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type IN ('driver','supplier'))<>200000
     OR (SELECT sum(progress) FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type IN ('driver','supplier'))<>10
  THEN RAISE EXCEPTION 'Delivery/supplier threshold or test exclusion failed'; END IF;
  -- Payment amount mismatch invalidates both order and delivery.
  UPDATE public.marketplace_payments SET amount=99 WHERE id=first_market_payment;
  IF EXISTS(SELECT FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type IN ('driver','supplier') AND estimated_minor<>0) THEN RAISE EXCEPTION 'Wrong paid amount counted'; END IF;
  INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency) VALUES(buyer,'KES') RETURNING id INTO wallet;
  UPDATE public.marketplace_orders SET wallet_applied_amount=40,balance_due_amount=60 WHERE id=first_order;
  UPDATE public.marketplace_payments SET amount=60 WHERE id=first_market_payment;
  IF EXISTS(SELECT FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type IN ('driver','supplier') AND estimated_minor<>0) THEN RAISE EXCEPTION 'Unproven wallet portion counted'; END IF;
  INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,idempotency_key,description) VALUES(wallet,buyer,'DEBIT',40,'KES',first_order,'order-wallet:'||first_order,'QA checkout debit');
  IF (SELECT sum(estimated_minor) FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type IN ('driver','supplier'))<>200000 THEN RAISE EXCEPTION 'Verified mixed wallet order not counted'; END IF;
  FOR i IN 1..4 LOOP
    consult:=gen_random_uuid();invoice:=gen_random_uuid();vet_pay:=gen_random_uuid();
    IF i=1 THEN first_vet_pay:=vet_pay; END IF;
    INSERT INTO public.vet_consultations(id,farm_id,veterinarian_user_id,scheduled_at,reason,status,completed_at)
      VALUES(consult,farm,vet_user,now()-make_interval(mins=>i),'QA commercial consultation','COMPLETED',now());
    INSERT INTO public.vet_consultation_invoices(id,consultation_id,farm_id,veterinarian_user_id,billing_account_id,invoice_number,currency,gross_amount,commission_percent,platform_commission,vet_net_amount,status,paid_at)
      VALUES(invoice,consult,farm,vet_user,billing,'QA-'||invoice,'KES',100,10,10,90,'PAID',now());
    INSERT INTO public.vet_payment_transactions(id,invoice_id,provider,provider_reference,amount,currency,status,confirmed_at,provider_payload)
      VALUES(vet_pay,invoice,'PAYSTACK','qa-'||vet_pay,100,'KES','SUCCEEDED',now(),CASE WHEN i=4 THEN '{"data":{"domain":"test"}}'::jsonb ELSE '{}'::jsonb END);
    IF i=2 AND EXISTS(SELECT FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type='vet' AND estimated_minor<>0)
    THEN RAISE EXCEPTION 'Premature vet qualification'; END IF;
  END LOOP;
  IF (SELECT estimated_minor FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type='vet')<>100000
     OR (SELECT progress FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type='vet')<>3
  THEN RAISE EXCEPTION 'Vet threshold/test exclusion failed'; END IF;
  admin_claims:=jsonb_build_object('sub',admin::text,'role','authenticated','aal','aal2','session_id',admin_sid::text);
  checker_claims:=jsonb_build_object('sub',checker::text,'role','authenticated','aal','aal2','session_id',checker_sid::text);
  agent_claims:=jsonb_build_object('sub',agent::text,'role','authenticated','aal','aal2','session_id',agent_sid::text);
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  out:=public.get_my_staff_commission_preview();
  IF (out->>'estimatedMinor')::bigint<>345000 OR (out->>'payable')::boolean THEN RAISE EXCEPTION 'Own preview incorrect: %',out; END IF;
  IF has_function_privilege('authenticated','staff_acquisition.sales_performance(uuid,date,integer,integer)','EXECUTE')
    OR has_function_privilege('anon','public.get_my_staff_sales_performance(date)','EXECUTE')
    OR has_function_privilege('anon','public.staff_admin_sales_performance(date,uuid,integer,integer)','EXECUTE')
    OR has_function_privilege('service_role','public.staff_admin_sales_performance(date,uuid,integer,integer)','EXECUTE')
  THEN RAISE EXCEPTION 'Sales reporting grants unsafe'; END IF;
  report:=public.get_my_staff_sales_performance(cohort_month);
  IF report->'summary'->>'referred'<>'5' OR report->'summary'->>'qualified'<>'5' OR report->'summary'->>'unconfigured'<>'0'
    OR report->'summary'->>'firstSubscriptionMinor'<>'300000' OR jsonb_array_length(report->'categories')<>4
    OR jsonb_array_length(report->'staff')<>0 OR report->>'totalStaff'<>'0'
    OR EXISTS(SELECT FROM jsonb_array_elements(report->'categories') c
       WHERE c->>'qualified' IS DISTINCT FROM CASE WHEN c->>'acquisitionType'='farmer' THEN '2' ELSE '1' END)
  THEN RAISE EXCEPTION 'Own cohort conversion, threshold or privacy failed: %',report; END IF;
  BEGIN PERFORM public.staff_admin_sales_performance(cohort_month); RAISE EXCEPTION 'Agent accessed team report'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_sales_performance(cohort_month,other_staff); RAISE EXCEPTION 'Agent accessed another staff report'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  BEGIN PERFORM public.staff_admin_sales_performance(cohort_month); RAISE EXCEPTION 'Finance accessed team report'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF public.get_my_staff_sales_performance(cohort_month)->'summary'->>'referred'<>'0' THEN RAISE EXCEPTION 'Finance own report leaked'; END IF;
  PERFORM set_config('request.jwt.claims',(agent_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.get_my_staff_sales_performance(cohort_month); RAISE EXCEPTION 'AAL1 own report permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(admin_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_admin_sales_performance(cohort_month); RAISE EXCEPTION 'AAL1 admin report permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  -- Targets use the same referral cohort, but freeze the rule threshold and the assigned count.
  future_month:=(month_start+interval '1 month')::date;
  IF has_table_privilege('authenticated','staff_acquisition.monthly_target_revisions','SELECT')
    OR has_table_privilege('service_role','staff_acquisition.monthly_target_revisions','INSERT')
    OR has_function_privilege('authenticated','staff_acquisition.monthly_target_report(uuid,date,boolean,integer,integer)','EXECUTE')
    OR has_function_privilege('anon','public.staff_admin_set_monthly_target(uuid,date,text,numeric,integer,text)','EXECUTE')
    OR has_function_privilege('anon','public.get_my_staff_monthly_targets(date)','EXECUTE')
    OR has_function_privilege('anon','public.staff_admin_monthly_targets(date,uuid,integer,integer)','EXECUTE')
  THEN RAISE EXCEPTION 'Target permissions unsafe'; END IF;
  targets:=public.staff_admin_monthly_targets(month_start,staff);
  IF targets->'summary'->>'configured'<>'0' OR targets->'summary'->>'target'<>'0'
     OR jsonb_array_length(targets->'categories')<>4 THEN RAISE EXCEPTION 'Unassigned targets incorrect'; END IF;
  IF cohort_month=month_start THEN
    FOR target_kind IN SELECT unnest(ARRAY['farmer','driver','vet','supplier']) LOOP
      PERFORM public.staff_admin_set_monthly_target(staff,cohort_month,target_kind,
        CASE WHEN target_kind='farmer' THEN 1 ELSE 2 END,0,'QA initial cohort goal');
    END LOOP;
    PERFORM public.staff_admin_set_monthly_target(other_staff,cohort_month,'farmer',1,0,'QA unqualified goal');
  ELSE
    -- On the first two days of a month the acquisition fixture belongs to the previous month.
    -- Seed only synthetic historical target revisions to test closed-month achievement.
    INSERT INTO staff_acquisition.monthly_target_revisions(staff_id,period,acquisition_type,revision,target_count,rule_id,rule_version,threshold,reason,set_by)
      SELECT staff,cohort_month,r.acquisition_type,1,CASE WHEN r.acquisition_type='farmer' THEN 1 ELSE 2 END,r.id,r.version,r.threshold,'QA historical fixture',admin
      FROM (SELECT DISTINCT ON(acquisition_type) * FROM staff_acquisition.rule_versions ORDER BY acquisition_type,version DESC) r;
    INSERT INTO staff_acquisition.monthly_target_revisions(staff_id,period,acquisition_type,revision,target_count,rule_id,rule_version,threshold,reason,set_by)
      SELECT other_staff,cohort_month,'farmer',1,1,r.id,r.version,r.threshold,'QA historical fixture',admin
      FROM staff_acquisition.rule_versions r WHERE r.acquisition_type='farmer' ORDER BY r.version DESC LIMIT 1;
  END IF;
  targets:=public.staff_admin_monthly_targets(cohort_month,staff);
  IF targets->'summary'->>'target'<>'7' OR targets->'summary'->>'actual'<>'5' OR targets->'summary'->>'remaining'<>'3'
    OR targets->'summary'->>'configured'<>'4' OR targets->'categories'->0->>'actual'<>'2'
    OR targets->'categories'->0->>'remaining'<>'0' OR targets->'categories'->1->>'threshold'<>'5'
    OR jsonb_array_length(targets->'categories'->0->'history')<>1
  THEN RAISE EXCEPTION 'Individual target achievement or threshold incorrect: %',targets; END IF;
  targets:=public.staff_admin_monthly_targets(cohort_month,NULL,1,0);
  IF targets->'summary'->>'target'<>'8' OR targets->'summary'->>'actual'<>'5' OR targets->'summary'->>'remaining'<>'4'
    OR targets->'summary'->>'targetedStaff'<>'2' OR targets->'summary'->>'configured'<>'5'
    OR jsonb_array_length(targets->'staff')<>1 OR targets->'staff'->0->>'id'<>staff::text
    OR jsonb_array_length(targets->'categories'->0->'history')<>0
  THEN RAISE EXCEPTION 'Team target totals, surplus gap or pagination incorrect: %',targets; END IF;
  targets:=public.staff_admin_monthly_targets(cohort_month,NULL,1,1);
  IF targets->'summary'->>'target'<>'8' OR targets->'staff'->0->>'id'<>other_staff::text THEN RAISE EXCEPTION 'Target pagination changed team totals'; END IF;
  IF public.staff_admin_set_monthly_target(staff,future_month,'driver',3,0,'QA plan next month')<>1
  THEN RAISE EXCEPTION 'Future target not created'; END IF;
  IF public.staff_admin_set_monthly_target(staff,future_month,'driver',4,1,'QA revised plan')<>2
  THEN RAISE EXCEPTION 'Target revision failed'; END IF;
  IF public.staff_admin_set_monthly_target(staff,future_month,'driver',4,2,'QA unchanged plan')<>2
  THEN RAISE EXCEPTION 'Unchanged target duplicated'; END IF;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'driver',5,1,'QA stale plan'); RAISE EXCEPTION 'Stale target overwrite permitted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  IF public.staff_admin_set_monthly_target(staff,future_month,'driver',NULL,2,'QA remove plan')<>3
  THEN RAISE EXCEPTION 'Target removal failed'; END IF;
  targets:=public.staff_admin_monthly_targets(future_month,staff);
  IF targets->'summary'->>'configured'<>'0' OR targets->'categories'->1->>'revision'<>'3'
    OR jsonb_array_length(targets->'categories'->1->'history')<>3
  THEN RAISE EXCEPTION 'Removed target history lost'; END IF;
  IF public.staff_admin_set_monthly_target(staff,future_month,'driver',2,3,'QA restore plan')<>4
  THEN RAISE EXCEPTION 'Target restore failed'; END IF;
  targets:=public.staff_admin_monthly_targets(future_month,staff);
  IF targets->'summary'->>'target'<>'2' OR targets->'summary'->>'actual'<>'0' OR targets->'summary'->>'remaining'<>'2'
    OR targets->'categories'->1->>'threshold'<>'5' OR jsonb_array_length(targets->'categories'->1->'history')<>4
    OR (SELECT count(*) FROM staff_acquisition.admin_audit WHERE staff_id=staff AND action='sales_target_changed' AND detail->>'period'=future_month::text)<>4
  THEN RAISE EXCEPTION 'Future target, revision audit, or zero actual incorrect'; END IF;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'vet',0,0,'QA zero target'); RAISE EXCEPTION 'Zero target permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'vet',1.5,0,'QA fractional target'); RAISE EXCEPTION 'Fractional target permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'vet',1000001,0,'QA excessive target'); RAISE EXCEPTION 'Excessive target permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'vet',NULL,0,'QA absent target'); RAISE EXCEPTION 'Absent target removed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,(month_start-interval '1 month')::date,'vet',2,0,'QA historical edit'); RAISE EXCEPTION 'Closed month target edited'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,(month_start+interval '13 months')::date,'vet',2,0,'QA invalid future'); RAISE EXCEPTION 'Target outside horizon permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month+1,'vet',2,0,'QA invalid date'); RAISE EXCEPTION 'Non-month target permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'unknown',2,0,'QA invalid type'); RAISE EXCEPTION 'Unknown type target permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'vet',2,0,' '); RAISE EXCEPTION 'Missing target reason permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(gen_random_uuid(),future_month,'vet',2,0,'QA unknown staff'); RAISE EXCEPTION 'Unknown staff target permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  targets:=public.get_my_staff_monthly_targets(cohort_month);
  IF targets->'summary'->>'actual'<>'5' OR targets->'summary'->>'target'<>'7'
    OR (targets->>'editable')::boolean OR jsonb_array_length(targets->'staff')<>0
    OR EXISTS(SELECT FROM jsonb_array_elements(targets->'categories') c WHERE jsonb_array_length(c->'history')<>0)
  THEN RAISE EXCEPTION 'Own target privacy incorrect: %',targets; END IF;
  BEGIN PERFORM public.staff_admin_monthly_targets(cohort_month,other_staff); RAISE EXCEPTION 'Agent accessed other staff targets'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'vet',2,0,'QA unauthorized'); RAISE EXCEPTION 'Agent edited target'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  BEGIN PERFORM public.staff_admin_monthly_targets(cohort_month); RAISE EXCEPTION 'Finance accessed team targets'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'vet',2,0,'QA unauthorized'); RAISE EXCEPTION 'Finance edited target'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF public.get_my_staff_monthly_targets(cohort_month)->'summary'->>'configured'<>'0' THEN RAISE EXCEPTION 'Finance self target leakage'; END IF;
  PERFORM set_config('request.jwt.claims',(agent_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.get_my_staff_monthly_targets(cohort_month); RAISE EXCEPTION 'AAL1 own targets permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(admin_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_admin_monthly_targets(cohort_month); RAISE EXCEPTION 'AAL1 admin targets permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'vet',2,0,'QA AAL1'); RAISE EXCEPTION 'AAL1 target edit permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  -- Additional synthetic closed-month goal for an older referral that has not yet converted.
  INSERT INTO staff_acquisition.monthly_target_revisions(staff_id,period,acquisition_type,revision,target_count,rule_id,rule_version,threshold,reason,set_by)
      SELECT other_staff,(cohort_month-interval '1 month')::date,'farmer',1,1,r.id,r.version,r.threshold,'QA older cohort',admin
      FROM staff_acquisition.rule_versions r WHERE r.acquisition_type='farmer' ORDER BY r.version DESC LIMIT 1;
  IF public.staff_admin_monthly_targets((cohort_month-interval '1 month')::date,other_staff)->'summary'->>'actual'<>'0'
  THEN RAISE EXCEPTION 'Unconverted historical target counted'; END IF;
  report:=public.staff_admin_sales_performance(month_start,staff);
  IF date_trunc('month',(now()-interval '1 hour') AT TIME ZONE 'Africa/Nairobi')::date=month_start THEN
    expected_sales_count:=2;
    expected_sales_minor:=300000;
  END IF;
  IF (report->'summary'->>'firstSalesCount')::int<>expected_sales_count
     OR (report->'summary'->>'firstSalesMinor')::bigint<>expected_sales_minor
  THEN RAISE EXCEPTION 'First subscription sale month or renewal exclusion incorrect: %',report; END IF;
  report:=public.staff_admin_sales_performance(cohort_month,NULL,1,0);
  IF report->'summary'->>'referred'<>'6' OR report->'summary'->>'qualified'<>'5' OR jsonb_array_length(report->'staff')<>1
     OR report->'staff'->0->>'id'<>staff::text OR (report->>'totalStaff')::int<3
  THEN RAISE EXCEPTION 'Team aggregation or first page incorrect: %',report; END IF;
  report:=public.staff_admin_sales_performance(cohort_month,NULL,1,1);
  IF report->'summary'->>'referred'<>'6' OR report->'staff'->0->>'id'<>other_staff::text THEN RAISE EXCEPTION 'Pagination or totals broken'; END IF;
  report:=public.staff_admin_sales_performance(cohort_month,other_staff);
  IF report->'summary'->>'referred'<>'1' OR report->'summary'->>'qualified'<>'0' OR report->'summary'->>'firstSubscriptionMinor'<>'0'
  THEN RAISE EXCEPTION 'Nairobi month start boundary or staff isolation incorrect'; END IF;
  report:=public.staff_admin_sales_performance((cohort_month-interval '1 month')::date,other_staff);
  IF report->'summary'->>'referred'<>'1' OR report->'summary'->>'qualified'<>'0' THEN RAISE EXCEPTION 'Previous month end boundary incorrect'; END IF;
  BEGIN PERFORM public.staff_admin_sales_performance(month_start+1); RAISE EXCEPTION 'Non-month report accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_sales_performance((month_start+interval '1 month')::date); RAISE EXCEPTION 'Future report accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_sales_performance(cohort_month,gen_random_uuid()); RAISE EXCEPTION 'Unknown staff report accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_admin_capture_commission_review(staff); RAISE EXCEPTION 'Agent captured admin review'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_commission_preview(other_staff); RAISE EXCEPTION 'Agent accessed others'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  out:=public.staff_admin_capture_commission_review(staff);
  IF (out->>'captured')::int<>5 THEN RAISE EXCEPTION 'Snapshot capture incorrect: %',out; END IF;
  out:=public.staff_admin_capture_commission_review(staff);
  IF (out->>'captured')::int<>0 THEN RAISE EXCEPTION 'Duplicate snapshot'; END IF;
  IF (public.staff_admin_commission_preview(other_staff)->>'estimatedMinor')::bigint<>0 THEN RAISE EXCEPTION 'Cross-staff leakage'; END IF;
  IF public.staff_admin_create_commission_rule('supplier',1,5,NULL,200000,'QA snapshot preservation')<>2 THEN RAISE EXCEPTION 'Commission rule version not advanced'; END IF;
  out:=public.staff_admin_commission_preview(staff);
  IF (out->>'estimatedMinor')::bigint<>395000 OR (out->>'snapshotMinor')::bigint<>345000 THEN RAISE EXCEPTION 'Rate snapshot not frozen'; END IF;

  -- Every snapshot needs its exact rate authorization and a live external reconciliation for every event.
  IF has_table_privilege('authenticated','staff_acquisition.commission_earnings','SELECT') OR
     has_table_privilege('service_role','staff_acquisition.commission_earnings','INSERT') OR
     has_function_privilege('anon','public.staff_admin_approve_commission_earning(text,uuid,jsonb,boolean,text,jsonb)','EXECUTE')
  THEN RAISE EXCEPTION 'Ledger privileges unsafe'; END IF;
  ledger:=public.staff_admin_commission_ledger(staff);
  IF (ledger->'summary'->>'pendingMinor')::bigint<>345000 OR (ledger->'summary'->>'approvedMinor')::bigint<>0
    OR jsonb_array_length(ledger->'entries')<>5 THEN RAISE EXCEPTION 'Pending ledger incorrect'; END IF;
  SELECT s.rule_id INTO rule_id FROM staff_acquisition.commission_review_snapshots s WHERE s.acquisition_type='farmer' AND s.subject_id=org;
  BEGIN PERFORM public.staff_admin_approve_commission_earning('farmer',org,jsonb_build_object(pay1::text,'QA reconciliation'),true,'QA approve',staff_acquisition.commission_evidence('farmer',ARRAY[pay1]));
    RAISE EXCEPTION 'Unauthorized rate approved'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_admin_authorize_commission_rule(rule_id,'QA unauthorized'); RAISE EXCEPTION 'Agent authorized rate'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_commission_ledger(other_staff); RAISE EXCEPTION 'Agent read admin ledger'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(admin_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_admin_authorize_commission_rule(rule_id,'QA AAL1'); RAISE EXCEPTION 'AAL1 authorization'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  FOR snap IN SELECT DISTINCT s.rule_id FROM staff_acquisition.commission_review_snapshots s LOOP
    IF NOT public.staff_admin_authorize_commission_rule(snap.rule_id,'QA rate reviewed') THEN RAISE EXCEPTION 'Rule authorization failed'; END IF;
    IF public.staff_admin_authorize_commission_rule(snap.rule_id,'QA duplicate') THEN RAISE EXCEPTION 'Duplicate authorization'; END IF;
  END LOOP;
  BEGIN PERFORM public.staff_admin_approve_commission_earning('farmer',org,jsonb_build_object(pay1::text,'QA reconciliation'),false,'QA no attestation',staff_acquisition.commission_evidence('farmer',ARRAY[pay1]));
    RAISE EXCEPTION 'Unattested earning approved'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_approve_commission_earning('farmer',org,jsonb_build_object(renewal::text,'QA wrong event'),true,'QA wrong event',staff_acquisition.commission_evidence('farmer',ARRAY[pay1]));
    RAISE EXCEPTION 'Wrong evidence approved'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  UPDATE public.payments SET status='REFUNDED' WHERE id=pay1;
  BEGIN PERFORM public.staff_admin_approve_commission_earning('farmer',org,jsonb_build_object(pay1::text,'QA stale'),true,'QA stale',staff_acquisition.commission_evidence('farmer',ARRAY[pay1]));
    RAISE EXCEPTION 'Stale snapshot approved'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  UPDATE public.payments SET status='COMPLETED' WHERE id=pay1;
  reviewed_evidence:=staff_acquisition.commission_evidence('farmer',ARRAY[pay1]);
  UPDATE public.payments SET paystack_reference='qa-review-race' WHERE id=pay1;
  BEGIN PERFORM public.staff_admin_approve_commission_earning('farmer',org,jsonb_build_object(pay1::text,'QA stale view'),true,'QA changed payment',reviewed_evidence);
    RAISE EXCEPTION 'Changed since review evidence approved'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  UPDATE public.payments SET paystack_reference='qa-'||pay1 WHERE id=pay1;
  -- Verify no self-approval even if a staff member later gains the platform admin role.
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(agent,'SUPER_ADMIN');
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_admin_approve_commission_earning('farmer',org,jsonb_build_object(pay1::text,'QA self'),true,'QA self',staff_acquisition.commission_evidence('farmer',ARRAY[pay1]));
    RAISE EXCEPTION 'Self-approval'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  DELETE FROM public.platform_users WHERE user_id=agent;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  FOR snap IN SELECT * FROM staff_acquisition.commission_review_snapshots LOOP
    SELECT jsonb_object_agg(ev.id::text,'QA synthetic reconciliation '||ev.id::text) INTO refs FROM unnest(snap.evidence_ids) ev(id);
    earning:=public.staff_admin_approve_commission_earning(snap.acquisition_type,snap.subject_id,refs,true,'QA synthetic commercial evidence',staff_acquisition.commission_evidence(snap.acquisition_type,snap.evidence_ids));
    IF snap.subject_id=org THEN first_earning:=earning; END IF;
    IF snap.acquisition_type='driver' THEN driver_earning:=earning; END IF;
    IF public.staff_admin_approve_commission_earning(snap.acquisition_type,snap.subject_id,refs,true,'QA retry',staff_acquisition.commission_evidence(snap.acquisition_type,snap.evidence_ids)) IS DISTINCT FROM earning
    THEN RAISE EXCEPTION 'Duplicate approval not idempotent'; END IF;
  END LOOP;
  ledger:=public.staff_admin_commission_ledger(staff,2,0);
  IF (ledger->'summary'->>'approvedMinor')::bigint<>345000 OR (ledger->'summary'->>'pendingMinor')::bigint<>0
    OR (ledger->'summary'->>'payableMinor')::bigint<>345000 OR jsonb_array_length(ledger->'entries')<>2
    OR (SELECT count(*) FROM staff_acquisition.commission_earnings)<>5 THEN RAISE EXCEPTION 'Approved ledger incorrect'; END IF;
  IF (SELECT (x->'summary'->>'approvedMinor')::bigint FROM (SELECT public.staff_admin_commission_ledger(other_staff) x) y)<>0 THEN RAISE EXCEPTION 'Cross staff earnings'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  ledger:=public.get_my_staff_commission_ledger();
  IF (ledger->'summary'->>'approvedMinor')::bigint<>345000 OR EXISTS(SELECT FROM jsonb_array_elements(ledger->'entries') x WHERE x?'evidence' OR x?'reconciliations' OR x?'approval_reason')
  THEN RAISE EXCEPTION 'Own ledger or data minimization failed'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);

  -- Manual payout reservation, idempotency, amount balance and recipient isolation.
  IF has_table_privilege('authenticated','staff_acquisition.payout_attempts','SELECT') OR
    has_table_privilege('service_role','staff_acquisition.payout_resolutions','INSERT') OR
    has_function_privilege('anon','public.staff_admin_reserve_commission_payout(uuid,date,text,jsonb,uuid,text)','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe payout grants'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,5000),attempt1,'QA payout'); RAISE EXCEPTION 'Agent payout permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_commission_payouts(other_staff); RAISE EXCEPTION 'Agent admin payout read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(agent,'SUPER_ADMIN');
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,5000),attempt1,'QA payout'); RAISE EXCEPTION 'Self payout permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  DELETE FROM public.platform_users WHERE user_id=agent;
  PERFORM set_config('request.jwt.claims',(admin_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,5000),attempt1,'QA payout'); RAISE EXCEPTION 'AAL1 payout permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(other_staff,month_start,'bank',jsonb_build_object(first_earning::text,5000),attempt1,'QA cross staff'); RAISE EXCEPTION 'Cross recipient allocation permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,15001),attempt1,'QA excessive'); RAISE EXCEPTION 'Excess allocation permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,(month_start-interval '1 month')::date,'bank',jsonb_build_object(first_earning::text,5000),attempt1,'QA prior month'); RAISE EXCEPTION 'Payout before approval month permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,(month_start+interval '1 month')::date,'bank',jsonb_build_object(first_earning::text,5000),attempt1,'QA future month'); RAISE EXCEPTION 'Future payout month permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,0),attempt1,'QA zero'); RAISE EXCEPTION 'Zero allocation permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,1.5),attempt1,'QA fractional'); RAISE EXCEPTION 'Fractional allocation permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- Approved, encrypted payout profiles precede any new active-staff reservation.
  IF has_table_privilege('authenticated','staff_acquisition.payout_profile_versions','SELECT')
    OR has_function_privilege('anon','public.staff_reveal_payout_destination(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','staff_acquisition.payout_profile_metadata(uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe profile privileges'; END IF;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,5000),attempt1,'QA no destination');
    RAISE EXCEPTION 'Active staff payout without approved destination'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_submit_payout_profile(gen_random_uuid(),'mpesa',0,'QA Beneficiary',NULL,'123',false,true); RAISE EXCEPTION 'Invalid phone accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.staff_submit_payout_profile(bank_profile,'bank',0,'QA Beneficiary','QA Bank','0000123456',false,true);
  PERFORM public.staff_submit_payout_profile(bank_profile,'bank',0,'QA Beneficiary','QA Bank','0000123456',false,true);
  PERFORM public.staff_submit_payout_profile(mpesa_profile,'mpesa',0,'QA Beneficiary',NULL,'0700000001',false,true);
  out:=public.get_my_staff_payout_profiles();
  IF jsonb_array_length(out)<>2 OR out::text LIKE '%0000123456%' OR out::text LIKE '%QA Beneficiary%' OR out::text LIKE '%vault_secret_id%'
    OR NOT EXISTS(SELECT FROM jsonb_array_elements(out) x WHERE x->>'id'=bank_profile::text AND x->>'last4'='3456' AND x->>'status'='pending')
  THEN RAISE EXCEPTION 'Masked own profile data incorrect'; END IF;
  BEGIN PERFORM public.staff_reveal_pending_payout_profile(bank_profile); RAISE EXCEPTION 'Staff revealed pending profile for review'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  BEGIN PERFORM public.staff_review_payout_profile(bank_profile,'approved','QA unchecked',true); RAISE EXCEPTION 'Unrevealed profile approved'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF public.staff_reveal_pending_payout_profile(bank_profile)->>'account'<>'0000123456' OR public.staff_reveal_pending_payout_profile(mpesa_profile)->>'account'<>'+254700000001'
  THEN RAISE EXCEPTION 'Vault destination normalization/reveal failed'; END IF;
  PERFORM public.staff_review_payout_profile(bank_profile,'approved','QA independently verified',true);
  PERFORM public.staff_review_payout_profile(mpesa_profile,'approved','QA independently verified',true);
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  IF public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,5000,driver_earning::text,1000),attempt1,'QA payout')<>attempt1 OR
     public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,5000,driver_earning::text,1000),attempt1,'QA payout')<>attempt1
  THEN RAISE EXCEPTION 'Reservation replay failed'; END IF;
  IF (SELECT destination_profile_id FROM staff_acquisition.payout_attempts WHERE id=attempt1) IS DISTINCT FROM bank_profile THEN RAISE EXCEPTION 'Payout destination not frozen'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_submit_payout_profile(replacement,'bank',1,'QA Changed','QA Bank','0000999999',false,true); RAISE EXCEPTION 'Open payout destination changed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,5001),attempt1,'QA payout'); RAISE EXCEPTION 'Changed replay permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,1000),attempt2,'QA concurrent'); RAISE EXCEPTION 'Second unresolved payout permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ledger:=public.staff_admin_commission_ledger(staff);
  IF (ledger->'summary'->>'reservedMinor')::bigint<>6000 OR (ledger->'summary'->>'paidMinor')::bigint<>0 OR (ledger->'summary'->>'payableMinor')::bigint<>339000 THEN RAISE EXCEPTION 'Reservation ledger incorrect'; END IF;
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(agent,'SUPER_ADMIN');
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt1,'paid',payout_ref,paid_date,'QA self payment',true); RAISE EXCEPTION 'Self payment resolution permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  DELETE FROM public.platform_users WHERE user_id=agent;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  IF has_table_privilege('authenticated','staff_acquisition.payout_authorizations','SELECT')
    OR has_table_privilege('service_role','staff_acquisition.payout_authorizations','INSERT')
    OR has_function_privilege('anon','public.staff_finance_authorize_commission_payout(uuid,text,boolean)','EXECUTE')
    OR has_function_privilege('anon','public.staff_finance_commission_payout_queue(integer,integer)','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe finance privileges'; END IF;
  BEGIN PERFORM public.staff_finance_authorize_commission_payout(attempt1,'QA self authorization',true); RAISE EXCEPTION 'Maker authorized own payout'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt1,'paid',payout_ref,paid_date,'QA maker paid',true); RAISE EXCEPTION 'Maker marked own reservation paid'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_finance_commission_payout_queue(); RAISE EXCEPTION 'Sales agent finance queue permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_finance_authorize_commission_payout(attempt1,'QA sales agent',true); RAISE EXCEPTION 'Sales agent approval permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',(checker_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_finance_commission_payout_queue(); RAISE EXCEPTION 'AAL1 finance queue permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_finance_authorize_commission_payout(attempt1,'QA AAL1',true); RAISE EXCEPTION 'AAL1 finance approval permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  UPDATE auth.sessions SET not_after=now()-interval '1 second' WHERE id=checker_sid;
  BEGIN PERFORM public.staff_finance_commission_payout_queue(); RAISE EXCEPTION 'Expired finance session permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE auth.sessions SET not_after=NULL WHERE id=checker_sid;
  BEGIN PERFORM public.staff_admin_commission_ledger(staff); RAISE EXCEPTION 'Finance general admin ledger permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(first_earning::text,1000),attempt2,'QA finance reserve'); RAISE EXCEPTION 'Finance reservation permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_commission_statement(staff,month_start); RAISE EXCEPTION 'Finance statement permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  out:=public.staff_finance_commission_payout_queue();
  IF (out->>'total')::int<>1 OR out->'entries'->0->>'approval_status'<>'awaiting_approval'
     OR NOT (out->'entries'->0->>'can_authorize')::boolean OR (out->'entries'->0->>'can_record_paid')::boolean
     OR (out->'entries'->0->>'eligible_now')::boolean THEN RAISE EXCEPTION 'Unapproved queue state incorrect: %',out; END IF;
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt1,'paid',payout_ref,paid_date,'QA unapproved paid',true); RAISE EXCEPTION 'Unapproved payout marked paid'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_finance_authorize_commission_payout(attempt1,'QA unchecked',false); RAISE EXCEPTION 'Unattested approval permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_finance_authorize_commission_payout(attempt1,'QA no frozen reveal',true); RAISE EXCEPTION 'Payout approved without destination review'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF public.staff_reveal_payout_destination(attempt1)->>'account'<>'0000123456' THEN RAISE EXCEPTION 'Frozen account mismatch'; END IF;
  IF NOT public.staff_finance_authorize_commission_payout(attempt1,'QA independent review',true) OR public.staff_finance_authorize_commission_payout(attempt1,'QA independent review',true)
  THEN RAISE EXCEPTION 'Authorization replay failed'; END IF;
  out:=public.staff_finance_commission_payout_queue();
  IF out->'entries'->0->>'approval_status'<>'authorized' OR NOT (out->'entries'->0->>'eligible_now')::boolean
    OR (out->'entries'->0->>'can_authorize')::boolean OR NOT (out->'entries'->0->>'can_record_paid')::boolean
    OR NOT EXISTS(SELECT FROM staff_acquisition.admin_audit WHERE action='commission_payout_authorized' AND actor_id=checker AND detail->>'attempt_id'=attempt1::text)
    THEN RAISE EXCEPTION 'Authorized queue or audit incorrect'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt1,'paid',payout_ref,paid_date,'QA maker paid after approval',true); RAISE EXCEPTION 'Maker marked authorized reservation paid'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt1,'failed',NULL,NULL,'QA maker failed after approval',true); RAISE EXCEPTION 'Maker closed authorized reservation'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt1,'paid',payout_ref,paid_date,'QA bank receipt',false); RAISE EXCEPTION 'Unattested payment permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF NOT public.staff_admin_resolve_commission_payout(attempt1,'paid',payout_ref,paid_date,'QA bank receipt',true) OR
     public.staff_admin_resolve_commission_payout(attempt1,'paid',lower(payout_ref),paid_date,'QA bank receipt',true)
  THEN RAISE EXCEPTION 'Payment resolution replay failed'; END IF;
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt1,'failed',NULL,NULL,'QA changed outcome',true); RAISE EXCEPTION 'Paid outcome rewritten'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF (public.staff_finance_commission_payout_queue()->>'total')::int<>0 THEN RAISE EXCEPTION 'Resolved attempt remains in queue'; END IF;
  BEGIN PERFORM public.staff_reveal_payout_destination(attempt1); RAISE EXCEPTION 'Historical full account reveal permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  PERFORM public.staff_submit_payout_profile(replacement,'bank',1,'QA Changed','QA Bank','0000999999',false,true);
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  PERFORM public.staff_review_payout_profile(replacement,'rejected','QA requires correction',false);
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  PERFORM public.staff_submit_payout_profile(corrected,'bank',2,'QA Corrected','QA Bank','0000888888',false,true);
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  PERFORM public.staff_reveal_pending_payout_profile(corrected);
  PERFORM public.staff_review_payout_profile(corrected,'approved','QA corrected ownership independently verified',true);
  IF (SELECT destination_profile_id FROM staff_acquisition.payout_attempts WHERE id=attempt1) IS DISTINCT FROM bank_profile THEN RAISE EXCEPTION 'Historical destination changed'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'mpesa',jsonb_build_object(first_earning::text,1000),attempt2,'QA second');
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  PERFORM public.staff_reveal_payout_destination(attempt2);
  PERFORM public.staff_finance_authorize_commission_payout(attempt2,'QA independent second approval',true);
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt2,'paid',' '||lower(payout_ref)||' ',paid_date,'QA duplicate reference',true); RAISE EXCEPTION 'Duplicate payment reference permitted'; EXCEPTION WHEN unique_violation THEN NULL; END;
  IF NOT public.staff_admin_resolve_commission_payout(attempt2,'failed',NULL,NULL,'QA verified failed, no money sent',true) THEN RAISE EXCEPTION 'Failure not recorded'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  ledger:=public.staff_admin_commission_ledger(staff);
  IF (ledger->'summary'->>'reservedMinor')::bigint<>0 OR (ledger->'summary'->>'paidMinor')::bigint<>6000 OR (ledger->'summary'->>'payableMinor')::bigint<>339000
    OR (SELECT count(*) FROM staff_acquisition.payout_batches WHERE staff_id=staff)<>1 THEN RAISE EXCEPTION 'Partial payout or monthly grouping incorrect'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  ledger:=public.get_my_staff_commission_payouts();
  IF (ledger->>'total')::int<>2 OR EXISTS(SELECT FROM jsonb_array_elements(ledger->'entries') x WHERE x->>'resolution_evidence' IS NOT NULL OR x->>'reservation_reason' IS NOT NULL) THEN RAISE EXCEPTION 'Payout history or privacy failed'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'mpesa',jsonb_build_object(driver_earning::text,2000),attempt3,'QA in flight');
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  UPDATE public.marketplace_payments SET status='REFUNDED' WHERE id=first_market_payment;
  BEGIN PERFORM public.staff_finance_authorize_commission_payout(attempt3,'QA changed evidence',true); RAISE EXCEPTION 'Held payout authorized'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF EXISTS(SELECT FROM staff_acquisition.payout_authorizations WHERE attempt_id=attempt3) THEN RAISE EXCEPTION 'Held authorization persisted'; END IF;
  UPDATE public.marketplace_payments SET status='SUCCEEDED' WHERE id=first_market_payment;
  PERFORM public.staff_reveal_payout_destination(attempt3);
  PERFORM public.staff_finance_authorize_commission_payout(attempt3,'QA independent third approval',true);
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);

  -- A changed provider reference must hold earnings even if the payment still qualifies structurally.
  UPDATE public.payments SET paystack_reference='qa-changed-reference' WHERE id=pay1;
  ledger:=public.staff_admin_commission_ledger(staff);
  IF (ledger->'summary'->>'heldMinor')::bigint<>15000 THEN RAISE EXCEPTION 'Changed provider evidence not held'; END IF;
  UPDATE public.payments SET paystack_reference='qa-'||pay1 WHERE id=pay1;
  -- Simulate a payment correction, order refund, and vet refund using only fixture rows.
  UPDATE public.payments SET status='REFUNDED' WHERE id=pay1;
  UPDATE public.marketplace_payments SET status='REFUNDED' WHERE id=first_market_payment;
  UPDATE public.vet_payment_transactions SET status='REFUNDED' WHERE id=first_vet_pay;
  out:=public.staff_admin_commission_preview(staff);
  IF (out->>'estimatedMinor')::bigint<>30000 OR (out->>'staleSnapshots')::int<>4
     OR (out->>'snapshotMinor')::bigint<>30000 THEN RAISE EXCEPTION 'Refund/renewal/reversal preview incorrect: %',out; END IF;
  IF (SELECT sum(estimated_minor) FROM staff_acquisition.commission_review_snapshots)<>345000 THEN RAISE EXCEPTION 'Immutable snapshot changed'; END IF;

  ledger:=public.staff_admin_commission_ledger(staff);
  IF (ledger->'summary'->>'heldMinor')::bigint<>315000 OR (ledger->'summary'->>'approvedMinor')::bigint<>30000 THEN RAISE EXCEPTION 'Refund hold incorrect: %',ledger->'summary'; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(public.staff_admin_commission_payouts(staff)->'entries') x WHERE x->>'id'=attempt3::text AND (x->>'eligible_now')::boolean) THEN RAISE EXCEPTION 'In-flight payout still shown eligible after refund'; END IF;
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  IF NOT public.staff_admin_resolve_commission_payout(attempt3,'paid','QA-'||gen_random_uuid(),paid_date,'QA confirmed in-flight transfer',true) THEN RAISE EXCEPTION 'Confirmed in-flight transfer not recorded'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  IF (public.staff_admin_commission_ledger(staff)->'summary'->>'paidReviewMinor')::bigint<>8000 THEN RAISE EXCEPTION 'Paid review amount incorrect'; END IF;
  IF NOT public.staff_admin_reverse_commission_earning(first_earning,'QA confirmed refund') OR
    public.staff_admin_reverse_commission_earning(first_earning,'QA duplicate reversal') THEN RAISE EXCEPTION 'Reversal not idempotent'; END IF;
  ledger:=public.staff_admin_commission_ledger(staff);
  IF (ledger->'summary'->>'reversedMinor')::bigint<>15000 OR (ledger->'summary'->>'heldMinor')::bigint<>300000
    OR (SELECT sum(amount_minor) FROM staff_acquisition.commission_earnings)<>345000
    OR NOT EXISTS(SELECT FROM staff_acquisition.admin_audit WHERE action='commission_earning_reversed' AND detail->>'earning_id'=first_earning::text)
  THEN RAISE EXCEPTION 'Reversal or immutable original incorrect'; END IF;
  IF (ledger->'summary'->>'recoveryMinor')::bigint<>5000 OR (ledger->'summary'->>'paidMinor')::bigint<>8000 THEN RAISE EXCEPTION 'Paid reversal history/recovery incorrect'; END IF;
  BEGIN PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object((SELECT id::text FROM staff_acquisition.commission_earnings WHERE subject_id=org2),1000),gen_random_uuid(),'QA recovery block'); RAISE EXCEPTION 'Payout allowed despite outstanding recovery'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  -- Recover independently verified receipts, never erase historical payments.
  IF has_table_privilege('authenticated','staff_acquisition.commission_recovery_receipts','SELECT')
    OR has_table_privilege('service_role','staff_acquisition.commission_recovery_allocations','INSERT')
    OR has_function_privilege('anon','public.staff_admin_record_commission_recovery(uuid,text,text,date,jsonb,text,boolean)','EXECUTE')
    OR has_function_privilege('anon','public.get_my_staff_commission_statement(date)','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe recovery or statement access'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date,jsonb_build_object(first_earning::text,2000),'QA receipt',true); RAISE EXCEPTION 'Agent recovery permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_commission_statement(other_staff,month_start); RAISE EXCEPTION 'Agent accessed others statement'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(agent,'SUPER_ADMIN');
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date,jsonb_build_object(first_earning::text,2000),'QA receipt',true); RAISE EXCEPTION 'Self recovery permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  DELETE FROM public.platform_users WHERE user_id=agent;
  PERFORM set_config('request.jwt.claims',(admin_claims||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date,jsonb_build_object(first_earning::text,2000),'QA receipt',true); RAISE EXCEPTION 'AAL1 recovery permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_admin_commission_statement(staff,month_start); RAISE EXCEPTION 'AAL1 statement permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date,jsonb_build_object(first_earning::text,2000),'QA receipt',false); RAISE EXCEPTION 'Unattested receipt permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_record_commission_recovery(other_staff,'bank',rr1,paid_date,jsonb_build_object(first_earning::text,2000),'QA receipt',true); RAISE EXCEPTION 'Cross staff recovery permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date,jsonb_build_object(driver_earning::text,2000),'QA receipt',true); RAISE EXCEPTION 'Unreversed earning recovery permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date,jsonb_build_object(first_earning::text,5001),'QA receipt',true); RAISE EXCEPTION 'Excess recovery permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date-1,jsonb_build_object(first_earning::text,2000),'QA receipt',true); RAISE EXCEPTION 'Receipt before payment permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date+1,jsonb_build_object(first_earning::text,2000),'QA receipt',true); RAISE EXCEPTION 'Future receipt permitted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',' '||lower(payout_ref)||' ',paid_date,jsonb_build_object(first_earning::text,2000),'QA receipt',true); RAISE EXCEPTION 'Payout reference reused for recovery'; EXCEPTION WHEN unique_violation THEN NULL; END;
  rec1:=public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date,jsonb_build_object(first_earning::text,2000),'QA receipt',true);
  IF rec1 IS DISTINCT FROM public.staff_admin_record_commission_recovery(staff,'bank',' '||lower(rr1)||' ',paid_date,jsonb_build_object(first_earning::text,2000),'QA receipt',true)
  THEN RAISE EXCEPTION 'Recovery replay failed'; END IF;
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank',rr1,paid_date,jsonb_build_object(first_earning::text,2001),'QA receipt',true); RAISE EXCEPTION 'Changed receipt replay permitted'; EXCEPTION WHEN unique_violation THEN NULL; END;
  ledger:=public.staff_admin_commission_ledger(staff);
  IF (ledger->'summary'->>'recoveryMinor')::bigint<>3000 OR (ledger->'summary'->>'recoveredMinor')::bigint<>2000 OR (ledger->'summary'->>'paidMinor')::bigint<>8000 THEN RAISE EXCEPTION 'Partial recovery incorrect'; END IF;
  IF NOT public.staff_admin_reverse_commission_earning(driver_earning,'QA delivery refund') THEN RAISE EXCEPTION 'Driver reversal failure'; END IF;
  rec2:=public.staff_admin_record_commission_recovery(staff,'mpesa',rr2,paid_date,jsonb_build_object(first_earning::text,3000,driver_earning::text,3000),'QA second receipt',true);
  ledger:=public.staff_admin_commission_ledger(staff);
  IF (ledger->'summary'->>'recoveryMinor')::bigint<>0 OR (ledger->'summary'->>'paidReviewMinor')::bigint<>0 OR
    (ledger->'summary'->>'recoveredMinor')::bigint<>8000 OR (ledger->'summary'->>'paidMinor')::bigint<>8000
  THEN RAISE EXCEPTION 'Full recovery or immutable payout incorrect'; END IF;
  IF rec2 IS DISTINCT FROM public.staff_admin_record_commission_recovery(staff,'mpesa',rr2,paid_date,jsonb_build_object(first_earning::text,3000,driver_earning::text,3000),'QA second receipt',true)
  THEN RAISE EXCEPTION 'Fully recovered receipt replay rejected'; END IF;
  BEGIN PERFORM public.staff_admin_record_commission_recovery(staff,'bank','QA-'||gen_random_uuid(),paid_date,jsonb_build_object(first_earning::text,1),'QA receipt',true); RAISE EXCEPTION 'Over-recovery after settlement'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  SELECT id INTO earning2 FROM staff_acquisition.commission_earnings WHERE subject_id=org2;
  PERFORM public.staff_admin_reserve_commission_payout(staff,month_start,'bank',jsonb_build_object(earning2::text,1000),attempt4,'QA post recovery');
  PERFORM set_config('request.jwt.claims',checker_claims::text,true);
  PERFORM public.staff_reveal_payout_destination(attempt4);
  PERFORM public.staff_finance_authorize_commission_payout(attempt4,'QA independent fourth approval',true);
  BEGIN PERFORM public.staff_admin_resolve_commission_payout(attempt4,'paid',lower(rr1),paid_date,'QA reused incoming ref',true); RAISE EXCEPTION 'Recovery reference reused for payout'; EXCEPTION WHEN unique_violation THEN NULL; END;
  PERFORM public.staff_admin_resolve_commission_payout(attempt4,'failed',NULL,NULL,'QA no transfer',true);
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  stmt:=public.staff_admin_commission_statement(staff,month_start);
  IF stmt->>'openingMinor'<>'0' OR stmt->>'earnedMinor'<>'345000' OR stmt->>'reversedMinor'<>'65000' OR
    stmt->>'paidMinor'<>'8000' OR stmt->>'recoveredMinor'<>'8000' OR stmt->>'closingMinor'<>'280000' OR jsonb_array_length(stmt->'entries')<>13
  THEN RAISE EXCEPTION 'Statement reconciliation incorrect: %',stmt; END IF;
  report:=public.staff_admin_sales_performance(month_start,staff);
  IF report->'summary'->>'earnedMinor'<>stmt->>'earnedMinor' OR report->'summary'->>'reversedMinor'<>stmt->>'reversedMinor'
    OR report->'summary'->>'paidMinor'<>stmt->>'paidMinor' OR report->'summary'->>'recoveredMinor'<>stmt->>'recoveredMinor'
  THEN RAISE EXCEPTION 'Performance financial activity does not reconcile to monthly statement: %',report; END IF;
  IF report->'summary'->>'firstSalesCount'<>'1' OR report->'summary'->>'firstSalesMinor'<>'200000'
  THEN RAISE EXCEPTION 'Refunded first payment or renewal counted as sale'; END IF;
  report:=public.staff_admin_sales_performance(cohort_month,staff);
  IF report->'summary'->>'referred'<>'5' OR report->'summary'->>'qualified'<>'1' OR report->'summary'->>'firstSubscriptionMinor'<>'200000'
  THEN RAISE EXCEPTION 'Refunds or renewals misreported in referral cohort: %',report; END IF;
  targets:=public.staff_admin_monthly_targets(cohort_month,staff);
  IF targets->'summary'->>'target'<>'7' OR targets->'summary'->>'actual'<>'1' OR targets->'summary'->>'remaining'<>'6'
  THEN RAISE EXCEPTION 'Refund did not reduce achievement while preserving target: %',targets; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(stmt->'entries') x WHERE x?'evidence' OR x?'recorded_by' OR x?'approved_by') THEN RAISE EXCEPTION 'Private evidence exposed'; END IF;
  IF public.staff_admin_commission_statement(other_staff,month_start)->>'closingMinor'<>'0' THEN RAISE EXCEPTION 'Cross staff statement leakage'; END IF;
  BEGIN PERFORM public.staff_admin_commission_statement(staff,month_start+1); RAISE EXCEPTION 'Non-month accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.staff_admin_commission_statement(staff,(month_start+interval '1 month')::date); RAISE EXCEPTION 'Future month accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  IF public.get_my_staff_commission_statement(month_start)->>'closingMinor'<>'280000' THEN RAISE EXCEPTION 'Own statement incorrect'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  -- This changes a synthetic fixture only, to check carryforward across months.
  UPDATE staff_acquisition.commission_earnings SET approved_at=(month_start-1)::timestamp AT TIME ZONE 'Africa/Nairobi' WHERE id=earning2;
  stmt:=public.staff_admin_commission_statement(staff,month_start);
  IF stmt->>'openingMinor'<>'30000' OR stmt->>'earnedMinor'<>'315000' OR stmt->>'closingMinor'<>'280000' THEN RAISE EXCEPTION 'Opening balance incorrect'; END IF;
  IF public.staff_admin_commission_statement(staff,(month_start-interval '1 month')::date)->>'closingMinor'<>'30000' THEN RAISE EXCEPTION 'Previous month balance incorrect'; END IF;

  report:=public.staff_admin_sales_performance(month_start,staff);
  IF report->'summary'->>'earnedMinor'<>'315000' OR report->'summary'->>'paidMinor'<>'8000' THEN RAISE EXCEPTION 'Report mixed referral month and financial event month'; END IF;
  report:=public.staff_admin_sales_performance((month_start-interval '1 month')::date,staff);
  IF report->'summary'->>'earnedMinor'<>'30000' OR report->'summary'->>'paidMinor'<>'0' THEN RAISE EXCEPTION 'Prior-month financial movements incorrect'; END IF;
  -- An older referral makes its first sale this month; it must be a current-month sale,
  -- but it must not be a new referral in the sales month.
  INSERT INTO public.org_subscriptions(org_id,plan_id,status,billing_cycle) VALUES(previous_org,plan,'ACTIVE','monthly')
    ON CONFLICT(org_id) DO UPDATE SET plan_id=excluded.plan_id,status='ACTIVE' RETURNING id INTO previous_sub;
  INSERT INTO public.payments(id,org_id,subscription_id,plan_id,user_id,amount,currency,payment_method,provider,status,billing_cycle,mpesa_receipt_number,result_code,completed_at)
    VALUES(previous_payment,previous_org,previous_sub,plan,buyer4,3000,'KES','mpesa','mpesa','COMPLETED','monthly','qa-'||previous_payment,0,now());
  report:=public.staff_admin_sales_performance(month_start,other_staff);
  IF report->'summary'->>'firstSalesCount'<>'1' OR report->'summary'->>'firstSalesMinor'<>'300000' OR report->'summary'->>'earnedMinor'<>'0'
     OR report->'summary'->>'firstSubscriptionMinor'<>'0'
  THEN RAISE EXCEPTION 'Older-referral sale incorrectly attributed to commission or referral month: %',report; END IF;
  report:=public.staff_admin_sales_performance((cohort_month-interval '1 month')::date,other_staff);
  IF report->'summary'->>'referred'<>'1' OR report->'summary'->>'qualified'<>'1' OR report->'summary'->>'firstSubscriptionMinor'<>'300000'
     OR report->'summary'->>'firstSalesCount'<>'0' THEN RAISE EXCEPTION 'Prior cohort conversion and actual sale month mixed: %',report; END IF;
  targets:=public.staff_admin_monthly_targets((cohort_month-interval '1 month')::date,other_staff);
  IF targets->'summary'->>'target'<>'1' OR targets->'summary'->>'actual'<>'1' OR (targets->>'editable')::boolean
  THEN RAISE EXCEPTION 'Late qualification not credited to original target cohort'; END IF;
  -- Changing a draft commission threshold must not redefine a previously assigned target.
  IF public.staff_admin_create_commission_rule('supplier',2,4,NULL,200000,'QA threshold change after targets')<>3
  THEN RAISE EXCEPTION 'Threshold fixture change failed'; END IF;
  targets:=public.staff_admin_monthly_targets(cohort_month,staff);
  IF targets->'categories'->3->>'threshold'<>'5' OR targets->'categories'->3->>'actual'<>'0'
     OR targets->'summary'->>'target'<>'7' THEN RAISE EXCEPTION 'Pinned target threshold changed'; END IF;
  -- Staff deactivation blocks own ledger access but keeps historical admin visibility.
  PERFORM public.staff_admin_deactivate(staff);
  targets:=public.staff_admin_monthly_targets(cohort_month,staff);
  IF targets->'summary'->>'target'<>'7' OR (targets->>'editable')::boolean THEN RAISE EXCEPTION 'Deactivated staff target history lost'; END IF;
  BEGIN PERFORM public.staff_admin_set_monthly_target(staff,future_month,'driver',2,4,'QA deactivated'); RAISE EXCEPTION 'Deactivated staff target edited'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF public.staff_admin_sales_performance(cohort_month,staff)->'summary'->>'referred'<>'5' THEN RAISE EXCEPTION 'Deactivated staff historical report lost'; END IF;
  IF (public.staff_admin_commission_ledger(staff)->'summary'->>'reversedMinor')::bigint<>65000 THEN RAISE EXCEPTION 'Historical ledger lost'; END IF;
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  BEGIN PERFORM public.get_my_staff_commission_ledger(); RAISE EXCEPTION 'Deactivated staff accessed ledger'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.get_my_staff_commission_payouts(); RAISE EXCEPTION 'Deactivated staff accessed payouts'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.get_my_staff_commission_statement(month_start); RAISE EXCEPTION 'Deactivated staff accessed statements'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.get_my_staff_sales_performance(cohort_month); RAISE EXCEPTION 'Deactivated staff accessed reporting'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.get_my_staff_monthly_targets(cohort_month); RAISE EXCEPTION 'Deactivated staff accessed targets'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$,'staff commission qualification: first verified payments, thresholds, wallet evidence, known tests, immutable snapshots, refunds, authorized earnings, manual reconciliation, monthly payouts, partial and failed allocations, duplicate references, hold and recovery, verified repayments, monthly statements, cross-reference deduplication, role isolation');
SELECT * FROM finish();
ROLLBACK;
