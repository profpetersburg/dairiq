BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  admin uuid:=gen_random_uuid(); agent uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); buyer2 uuid:=gen_random_uuid();
  driver_user uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid(); vet_user uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  admin_sid uuid:=gen_random_uuid(); agent_sid uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); other_staff uuid:=gen_random_uuid();
  ref text:=upper(replace(gen_random_uuid()::text,'-','')); ref2 text:=upper(replace(gen_random_uuid()::text,'-',''));
  org uuid:=gen_random_uuid(); org2 uuid:=gen_random_uuid(); plan uuid:=gen_random_uuid(); sub uuid; sub2 uuid;
  driver uuid:=gen_random_uuid(); supplier uuid:=gen_random_uuid(); vet uuid:=gen_random_uuid(); farm uuid:=gen_random_uuid(); billing uuid:=gen_random_uuid();
  pay1 uuid:=gen_random_uuid(); pay2 uuid:=gen_random_uuid(); renewal uuid:=gen_random_uuid(); ord uuid; payment uuid; assignment uuid; first_order uuid; first_market_payment uuid; wallet uuid;
  consult uuid; invoice uuid; vet_pay uuid; first_vet_pay uuid; i integer; out jsonb; admin_claims jsonb; agent_claims jsonb;
BEGIN
  IF has_table_privilege('authenticated','staff_acquisition.commission_review_snapshots','SELECT')
    OR has_table_privilege('service_role','staff_acquisition.commission_review_snapshots','INSERT')
    OR has_function_privilege('anon','public.staff_admin_capture_commission_review(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','staff_acquisition.calculate_commission_preview(uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe commission privileges'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at)
    SELECT v,v||'@example.invalid',now() FROM unnest(ARRAY[admin,agent,buyer,buyer2,driver_user,seller,vet_user,outsider]) v;
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(admin_sid,admin,now(),'aal2'),(agent_sid,agent,now(),'aal2');
  INSERT INTO staff_acquisition.staff_directory(id,auth_user_id,staff_code,display_name,workspace_role,employment_type,status) VALUES
    (staff,agent,'DQ-'||left(ref,20),'QA agent','sales_agent','contract','active'),(other_staff,outsider,'DQ-'||left(ref2,20),'QA other','sales_agent','contract','active');
  INSERT INTO staff_acquisition.referral_codes(code,staff_id) VALUES(ref,staff),(ref2,other_staff);
  INSERT INTO public.organisations(id,name,owner_user_id) VALUES(org,'QA commission farm',buyer),(org2,'QA commission farm MPESA',buyer2);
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
    ('vet',vet,staff,ref,now()-interval '2 days');
  INSERT INTO public.payments(id,org_id,subscription_id,plan_id,user_id,amount,currency,payment_method,provider,status,billing_cycle,provider_ref,paystack_reference,created_at,completed_at)
  VALUES(pay1,org,sub,plan,buyer,1000,'KES','card','paystack','COMPLETED','monthly','qa-'||pay1,'qa-'||pay1,now()-interval '1 hour',now()-interval '1 hour'),
    (renewal,org,sub,plan,buyer,1200,'KES','card','paystack','COMPLETED','monthly','qa-'||renewal,'qa-'||renewal,now(),now());
  INSERT INTO public.payments(id,org_id,subscription_id,plan_id,user_id,amount,currency,payment_method,provider,status,billing_cycle,mpesa_receipt_number,result_code,completed_at)
    VALUES(pay2,org2,sub2,plan,buyer2,2000,'KES','mpesa','mpesa','COMPLETED','monthly','qa-'||pay2,0,now());
  IF (SELECT sum(estimated_minor) FROM staff_acquisition.calculate_commission_preview(staff))<>45000
     OR (SELECT sum(progress) FROM staff_acquisition.calculate_commission_preview(staff) WHERE acquisition_type='farmer')<>2
  THEN RAISE EXCEPTION 'First subscription / both providers failed'; END IF;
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
  agent_claims:=jsonb_build_object('sub',agent::text,'role','authenticated','aal','aal2','session_id',agent_sid::text);
  PERFORM set_config('request.jwt.claims',agent_claims::text,true);
  out:=public.get_my_staff_commission_preview();
  IF (out->>'estimatedMinor')::bigint<>345000 OR (out->>'payable')::boolean THEN RAISE EXCEPTION 'Own preview incorrect: %',out; END IF;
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
  -- Simulate a payment correction, order refund, and vet refund using only fixture rows.
  UPDATE public.payments SET status='REFUNDED' WHERE id=pay1;
  UPDATE public.marketplace_payments SET status='REFUNDED' WHERE id=first_market_payment;
  UPDATE public.vet_payment_transactions SET status='REFUNDED' WHERE id=first_vet_pay;
  out:=public.staff_admin_commission_preview(staff);
  IF (out->>'estimatedMinor')::bigint<>30000 OR (out->>'staleSnapshots')::int<>4
     OR (out->>'snapshotMinor')::bigint<>30000 THEN RAISE EXCEPTION 'Refund/renewal/reversal preview incorrect: %',out; END IF;
  IF (SELECT sum(estimated_minor) FROM staff_acquisition.commission_review_snapshots)<>345000 THEN RAISE EXCEPTION 'Immutable snapshot changed'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$,'staff commission qualification: first verified payments, thresholds, wallet evidence, known tests, immutable snapshots, refunds, privileges');
SELECT * FROM finish();
ROLLBACK;
