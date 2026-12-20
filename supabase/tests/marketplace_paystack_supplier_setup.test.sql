BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(5);
SELECT ok(NOT has_table_privilege('authenticated','public.marketplace_paystack_split_destinations','SELECT'),'encrypted bank data is private');
SELECT ok(NOT has_table_privilege('authenticated','public.marketplace_paystack_split_setup_requests','SELECT'),'review records are private');
SELECT ok(NOT has_function_privilege('authenticated','public.review_marketplace_paystack_setup(uuid,uuid,boolean,text)','EXECUTE'),'supplier cannot self-approve using RPC');
SELECT ok(NOT has_function_privilege('authenticated','public.record_marketplace_paystack_setup(uuid,text,text,text,text)','EXECUTE'),'supplier cannot self-verify mapping');
SELECT lives_ok($test$
DO $fixture$
DECLARE s uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid();
 a uuid; r public.marketplace_paystack_split_setup_requests; r2 public.marketplace_paystack_split_setup_requests;
 r3 public.marketplace_paystack_split_setup_requests; claim jsonb; oid uuid;
BEGIN
 INSERT INTO auth.users(id,email) VALUES(s,s||'@example.invalid'),(other,other||'@example.invalid'),(reviewer,reviewer||'@example.invalid');
 INSERT INTO public.suppliers(id,user_id,legal_name,physical_address,status) VALUES(s,s,'Synthetic supplier','Synthetic pickup','APPROVED'),(other,other,'Other synthetic supplier','Synthetic pickup','APPROVED');
 INSERT INTO public.platform_users(user_id,platform_role) VALUES(reviewer,'SUPER_ADMIN');
 BEGIN
  PERFORM public.submit_marketplace_paystack_setup(s,s,'Synthetic supplier','68','Synthetic bank','6047',repeat('a',64),'synthetic-encryption-fixture',repeat('b',64));
  RAISE EXCEPTION 'Disabled pilot accepted submission';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE public.marketplace_paystack_split_settings SET enabled=true;
 BEGIN
  PERFORM public.submit_marketplace_paystack_setup(s,other,'Synthetic supplier','68','Synthetic bank','6047',repeat('a',64),'synthetic-encryption-fixture',repeat('b',64));
  RAISE EXCEPTION 'Other supplier submitted bank change';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.supplier_payout_accounts(supplier_id,method,account_holder_name,bank_name,account_number_masked,account_number_hash,account_number_last4,status,currency,verified_at,verified_by,is_default)
  VALUES(s,'BANK','Synthetic supplier','Synthetic bank','******6047',repeat('b',64),'6047','VERIFIED','KES',now(),reviewer,true) RETURNING id INTO a;
 r:=public.submit_marketplace_paystack_setup(s,s,'Synthetic supplier','68','Synthetic bank','6047',repeat('a',64),'synthetic-encryption-fixture',repeat('b',64));
 IF r.existing_verified_account_id IS DISTINCT FROM a OR r.review_state<>'PENDING' THEN RAISE EXCEPTION 'Existing verified bank not matched or approval bypassed'; END IF;
 r2:=public.submit_marketplace_paystack_setup(s,s,'Synthetic supplier','68','Synthetic bank','6047',repeat('a',64),'synthetic-encryption-fixture',repeat('b',64));
 IF r.id<>r2.id OR (SELECT count(*) FROM public.marketplace_paystack_split_destinations WHERE supplier_id=s)<>1 THEN RAISE EXCEPTION 'Retry duplicated setup'; END IF;
 BEGIN
  PERFORM public.claim_marketplace_paystack_setup(r.id);
  RAISE EXCEPTION 'Unapproved setup claimed';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM public.review_marketplace_paystack_setup(r.id,s,true,'Synthetic self approval');
  RAISE EXCEPTION 'Supplier self-review accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 r:=public.review_marketplace_paystack_setup(r.id,reviewer,true,'Synthetic bank verification');
 IF r.reviewed_by IS DISTINCT FROM reviewer OR r.reviewed_at IS NULL THEN RAISE EXCEPTION 'Missing review audit'; END IF;
 claim:=public.claim_marketplace_paystack_setup(r.id);
 IF claim->>'mode'<>'CREATE' THEN RAISE EXCEPTION 'Initial claim should create'; END IF;
 claim:=public.claim_marketplace_paystack_setup(r.id);
 IF claim->>'mode'<>'RECONCILE' THEN RAISE EXCEPTION 'Duplicate claim would create another subaccount'; END IF;
 PERFORM public.record_marketplace_paystack_setup(r.id,'ACCT_testSetupOne','992001','PENDING_VERIFICATION','Synthetic provider pending');
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_split_accounts WHERE supplier_id=s AND enabled) THEN RAISE EXCEPTION 'API creation enabled unverified account'; END IF;
 claim:=public.claim_marketplace_paystack_setup(r.id);
 IF claim->>'mode'<>'VERIFY' THEN RAISE EXCEPTION 'Existing provider mapping not reused'; END IF;
 PERFORM public.record_marketplace_paystack_setup(r.id,'ACCT_testSetupOne','992001','NEEDS_ATTENTION','Synthetic verification failure');
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_split_accounts WHERE supplier_id=s AND enabled) THEN RAISE EXCEPTION 'Verification failure enabled split checkout'; END IF;
 PERFORM public.record_marketplace_paystack_setup(r.id,'ACCT_testSetupOne','992001','READY',NULL);
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_accounts WHERE supplier_id=s AND enabled AND setup_request_id=r.id AND subaccount_code='ACCT_testSetupOne') THEN RAISE EXCEPTION 'Verified mapping not enabled'; END IF;
 r2:=public.submit_marketplace_paystack_setup(s,s,'Synthetic supplier','69','Another synthetic bank','1234',repeat('c',64),'synthetic-encryption-fixture-two',repeat('d',64));
 IF r2.id=r.id OR r2.review_state<>'PENDING' OR r2.reviewed_by IS NOT NULL OR r2.existing_verified_account_id IS NOT NULL THEN RAISE EXCEPTION 'Changed bank bypassed fresh approval'; END IF;
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_split_accounts WHERE supplier_id=s AND enabled) THEN RAISE EXCEPTION 'Old mapping stayed enabled after change'; END IF;
 PERFORM public.record_marketplace_paystack_setup(r.id,'ACCT_testSetupOne','992001','READY',NULL);
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_split_accounts WHERE supplier_id=s AND enabled) THEN RAISE EXCEPTION 'Stale provider response enabled a superseded revision'; END IF;
 r2:=public.review_marketplace_paystack_setup(r2.id,reviewer,true,'Synthetic bank change approval');
 claim:=public.claim_marketplace_paystack_setup(r2.id);
 IF claim->>'mode'<>'CREATE' THEN RAISE EXCEPTION 'Changed bank must use new provider destination'; END IF;
 PERFORM public.record_marketplace_paystack_setup(r2.id,'ACCT_testSetupTwo','992002','READY',NULL);
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_accounts WHERE supplier_id=s AND enabled AND subaccount_code='ACCT_testSetupTwo') THEN RAISE EXCEPTION 'New approved destination not enabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_destinations WHERE id=r.destination_id AND provider_code='ACCT_testSetupOne') THEN RAISE EXCEPTION 'Old provider destination overwritten'; END IF;
 IF r2.reviewed_by<>reviewer OR r2.review_reason<>'Synthetic bank change approval' THEN RAISE EXCEPTION 'Bank change approver not recorded'; END IF;
 r3:=public.submit_marketplace_paystack_setup(s,s,'Synthetic supplier','68','Synthetic bank','6047',repeat('a',64),'synthetic-encryption-fixture',repeat('b',64));
 IF r3.review_state<>'PENDING' OR r3.destination_id<>r.destination_id THEN RAISE EXCEPTION 'Returning to prior destination should reuse identity but require reapproval'; END IF;
 PERFORM public.review_marketplace_paystack_setup(r3.id,reviewer,true,'Synthetic prior destination reapproval');
 claim:=public.claim_marketplace_paystack_setup(r3.id);
 IF claim->>'mode'<>'VERIFY' THEN RAISE EXCEPTION 'Prior mapping would be duplicated'; END IF;
 PERFORM public.record_marketplace_paystack_setup(r3.id,'ACCT_testSetupOne','992001','READY',NULL);
 IF (SELECT count(*) FROM public.marketplace_paystack_split_destinations WHERE supplier_id=s)<>2 THEN RAISE EXCEPTION 'More than two bank versions created'; END IF;
 -- Manual mapping cannot bypass approval: an unmapped supplier has no ready setup.
 PERFORM set_config('request.jwt.claim.sub',other::text,true);
 oid:=gen_random_uuid();
 INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,fulfilment_method,status,currency,subtotal,total_amount,commission_amount,supplier_payable,wallet_applied_amount,balance_due_amount)
   VALUES(oid,'QA-SETUP-'||oid,other,other,'COLLECTION','PENDING_PAYMENT','KES',2000,2000,100,1900,0,2000);
 INSERT INTO public.marketplace_order_items(order_id,supplier_id,product_name,quantity,list_unit_price,unit_price,line_total)
   VALUES(oid,other,'Synthetic feed',1,2000,2000,2000);
 PERFORM set_config('request.jwt.claim.sub','',true);
 INSERT INTO public.marketplace_paystack_split_accounts(supplier_id,subaccount_code,provider_account_id,verified_at,enabled)
   VALUES(other,'ACCT_unapprovedSetup','992003',now(),true);
 BEGIN
   PERFORM public.reserve_marketplace_paystack_split(oid,other,'ACCT_unapprovedSetup','992003');
   RAISE EXCEPTION 'Unapproved mapping created payment';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.marketplace_payments WHERE order_id=oid) THEN RAISE EXCEPTION 'Unapproved mapping left charge reservation'; END IF;
END
$fixture$;
$test$,'supplier confirmation and review, missing verification, duplicate claim, error, change/reapproval, reuse, manual mapping block');
SELECT * FROM finish();
ROLLBACK;
