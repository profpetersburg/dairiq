-- Rolled-back synthetic tests only. No provider calls or outbound notifications.
BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(6);
SELECT ok(NOT has_function_privilege('authenticated','public.set_marketplace_paystack_split_activation(uuid,boolean,text,uuid,uuid,text)','EXECUTE'),'browser cannot directly toggle activation RPC');
SELECT ok(NOT has_function_privilege('authenticated','public.reserve_marketplace_paystack_split(uuid,uuid,text,text)','EXECUTE'),'buyer cannot reserve arbitrary split');
SELECT ok(NOT has_function_privilege('authenticated','public.confirm_marketplace_paystack_split(text,text,bigint,text,text,text,bigint,text)','EXECUTE'),'buyer cannot confirm payment');
SELECT ok(NOT has_table_privilege('authenticated','public.marketplace_paystack_split_ledger','SELECT'),'private financial ledger not directly exposed');
SELECT ok(NOT (SELECT enabled FROM public.marketplace_paystack_split_settings WHERE id),'default off');
UPDATE public.marketplace_paystack_split_settings SET provider_domain='live' WHERE id;
SELECT lives_ok($test$
DO $fixture$
DECLARE
 buyer uuid:=gen_random_uuid(); supplier uuid:=gen_random_uuid(); admin_user uuid:=gen_random_uuid();
 o uuid; l public.marketplace_paystack_split_ledger; ref text; case_id uuid; kind integer;
 b record; expected_refund numeric; t_id text; setup public.marketplace_paystack_split_setup_requests; collection_code text; collection_result jsonb;
BEGIN
 INSERT INTO auth.users(id,email) VALUES(buyer,buyer||'@example.invalid'),(supplier,supplier||'@example.invalid'),(admin_user,admin_user||'@example.invalid');
 INSERT INTO public.suppliers(id,user_id,legal_name,physical_address,status) VALUES(supplier,supplier,'Synthetic live split supplier','Synthetic pickup, Eldoret','APPROVED');
 INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_user,'SUPER_ADMIN');
 FOR kind IN 1..6 LOOP
   o:=gen_random_uuid();
   PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
   INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,fulfilment_method,status,currency,subtotal,total_amount,commission_amount,supplier_payable,wallet_applied_amount,balance_due_amount)
   VALUES(o,'QA-SPLIT-'||o,buyer,supplier,CASE WHEN kind=5 THEN 'DELIVERY' ELSE 'COLLECTION' END,'PENDING_PAYMENT','KES',2000,2000,100,1900,
     CASE WHEN kind=6 THEN 100 ELSE 0 END,CASE WHEN kind=6 THEN 1900 ELSE 2000 END);
   INSERT INTO public.marketplace_order_items(order_id,supplier_id,product_name,quantity,list_unit_price,unit_price,line_total)
   VALUES(o,supplier,'Synthetic feed',1,2000,2000,2000);
   PERFORM set_config('request.jwt.claim.sub','',true);
   IF kind=1 THEN
     BEGIN
       PERFORM public.reserve_marketplace_paystack_split(o,buyer,'ACCT_testSynthetic','990001');
       RAISE EXCEPTION 'Default off did not block reservation';
     EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
     BEGIN
       PERFORM public.set_marketplace_paystack_split_activation(buyer,true,'live',NULL,NULL,'Unauthorized synthetic activation');
       RAISE EXCEPTION 'Buyer enabled global split';
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     PERFORM public.set_marketplace_paystack_split_activation(admin_user,true,'live',NULL,NULL,'Synthetic global activation');
     IF NOT (SELECT enabled FROM public.marketplace_paystack_split_settings WHERE id) THEN RAISE EXCEPTION 'Global activation failed'; END IF;
     BEGIN
       PERFORM public.reserve_marketplace_paystack_split(o,buyer,'ACCT_testSynthetic','990001');
       RAISE EXCEPTION 'Missing supplier setup did not block reservation';
     EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
     IF EXISTS(SELECT 1 FROM public.marketplace_payments WHERE order_id=o) THEN RAISE EXCEPTION 'Missing setup created a payment'; END IF;
     setup:=public.submit_marketplace_paystack_setup(supplier,supplier,'Synthetic live split supplier','68','Synthetic bank','6047',
       repeat('a',64),'synthetic-encrypted-bank-fixture',repeat('b',64));
     PERFORM public.review_marketplace_paystack_setup(setup.id,admin_user,true,'Synthetic independent bank approval');
     PERFORM public.claim_marketplace_paystack_setup(setup.id);
     PERFORM public.record_marketplace_paystack_setup(setup.id,'ACCT_testSynthetic','990001','READY',NULL);
     IF (SELECT checkout_enabled FROM public.marketplace_paystack_split_accounts WHERE supplier_id=supplier) THEN RAISE EXCEPTION 'Provider approval silently activated checkout'; END IF;
     BEGIN
       PERFORM public.reserve_marketplace_paystack_split(o,buyer,'ACCT_testSynthetic','990001');
       RAISE EXCEPTION 'Unenrolled supplier entered bank split';
     EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
     IF EXISTS(SELECT 1 FROM public.marketplace_payments WHERE order_id=o) THEN RAISE EXCEPTION 'Unenrolled supplier created split payment'; END IF;
     BEGIN
       PERFORM public.set_marketplace_paystack_split_activation(supplier,true,'live',supplier,setup.id,'Unauthorized self activation');
       RAISE EXCEPTION 'Supplier self activated';
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     BEGIN
       PERFORM public.set_marketplace_paystack_split_activation(admin_user,true,'live',supplier,gen_random_uuid(),'Synthetic stale approval');
       RAISE EXCEPTION 'Stale request entered split';
     EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
     PERFORM public.set_marketplace_paystack_split_activation(admin_user,true,'live',supplier,setup.id,'Synthetic supplier activation');
     IF NOT (SELECT checkout_enabled FROM public.marketplace_paystack_split_accounts WHERE supplier_id=supplier) THEN RAISE EXCEPTION 'Supplier activation failed'; END IF;
     IF NOT EXISTS(SELECT 1 FROM public.marketplace_audit_events WHERE actor_user_id=admin_user AND supplier_id=supplier AND action='PAYSTACK_BANK_SPLIT_ACTIVATION' AND new_value->>'enabled'='true') THEN RAISE EXCEPTION 'Activation audit missing'; END IF;
   END IF;
   IF kind IN (5,6) THEN
     BEGIN
       PERFORM public.reserve_marketplace_paystack_split(o,buyer,'ACCT_testSynthetic','990001');
       RAISE EXCEPTION 'Delivery or wallet order entered split pilot';
     EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
     CONTINUE;
   END IF;
   l:=public.reserve_marketplace_paystack_split(o,buyer,'ACCT_testSynthetic','990001');
   ref:=l.reference;
   IF l.provider_domain<>'live' THEN RAISE EXCEPTION 'Live route not frozen'; END IF;
   BEGIN
     UPDATE public.marketplace_paystack_split_ledger SET provider_domain='test' WHERE order_id=o;
     RAISE EXCEPTION 'Mutable provider domain';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   BEGIN
     UPDATE public.marketplace_paystack_split_settings SET enabled=false,provider_domain='test' WHERE id;
     RAISE EXCEPTION 'Mode change after reservation accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   IF l.gross_minor<>200000 OR l.supplier_minor<>190000 OR l.commission_minor<>10000 OR l.processing_fee_minor IS NOT NULL THEN RAISE EXCEPTION 'Split does not reconcile'; END IF;
   BEGIN
     PERFORM public.reserve_marketplace_paystack_split(o,buyer,'ACCT_testSynthetic','990001');
     RAISE EXCEPTION 'Duplicate reservation accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   BEGIN
     INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status)
     VALUES(o,buyer,supplier,2000,'KES','MPESA','mpesa','PENDING');
     RAISE EXCEPTION 'Direct Till fallback accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   IF kind=3 THEN
     PERFORM public.fail_marketplace_paystack_split(ref,'Synthetic Paystack failure');
     IF (SELECT status FROM public.marketplace_payments WHERE id=l.payment_id)<>'FAILED'
        OR (SELECT status FROM public.marketplace_orders WHERE id=o)<>'PENDING_PAYMENT' THEN RAISE EXCEPTION 'Failed charge marked paid'; END IF;
     CONTINUE;
   END IF;
   IF kind=4 THEN
     -- A legitimate provider success after cancellation must not resurrect the order.
     PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
     UPDATE public.marketplace_orders SET status='CANCELLED',cancellation_reason='Synthetic late payment cancellation' WHERE id=o;
     PERFORM set_config('request.jwt.claim.sub','',true);
   END IF;
   t_id:=(990010+kind)::text;
   BEGIN
     PERFORM public.confirm_marketplace_payment(l.payment_id,ref);
     RAISE EXCEPTION 'Legacy confirmation bypassed provider verification';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   BEGIN
     PERFORM public.confirm_marketplace_paystack_split(ref,t_id,199999,'KES','live','990001',3000,'card');
     RAISE EXCEPTION 'Mismatched amount accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   BEGIN
     PERFORM public.confirm_marketplace_paystack_split(ref,t_id,200000,'KES','test','990001',3000,'card');
     RAISE EXCEPTION 'Test domain accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   -- This is a simulated payment verification, not evidence from Paystack.
   IF kind=1 THEN
     PERFORM public.set_marketplace_paystack_split_activation(admin_user,false,'live',supplier,setup.id,'Synthetic supplier pause');
     PERFORM public.set_marketplace_paystack_split_activation(admin_user,false,'live',NULL,NULL,'Synthetic global pause');
   END IF;
   l:=public.confirm_marketplace_paystack_split(ref,t_id,200000,'KES','live','990001',3000,'card');
   IF kind=1 THEN
     PERFORM public.set_marketplace_paystack_split_activation(admin_user,true,'live',NULL,NULL,'Synthetic global resume');
     PERFORM public.set_marketplace_paystack_split_activation(admin_user,true,'live',supplier,setup.id,'Synthetic supplier resume');
   END IF;
   PERFORM public.confirm_marketplace_paystack_split(ref,t_id,200000,'KES','live','990001',3000,'card');
   IF l.dairiq_net_minor<>7000 OR l.processing_fee_minor<>3000 OR l.settlement_state<>'UNVERIFIED'
      OR l.payment_state<>'VERIFIED' OR (SELECT count(*) FROM public.marketplace_paystack_split_ledger WHERE order_id=o)<>1
      OR EXISTS(SELECT 1 FROM public.marketplace_ledger_entries WHERE order_id=o) THEN
     RAISE EXCEPTION 'Wrong fee, settlement, or duplicate legacy ledger';
   END IF;
   IF kind=4 THEN
     IF (SELECT status FROM public.marketplace_orders WHERE id=o)<>'CANCELLED'
        OR NOT EXISTS(SELECT 1 FROM public.marketplace_refund_cases WHERE order_id=o) THEN RAISE EXCEPTION 'Late cancelled payment not routed for review'; END IF;
     CONTINUE;
   END IF;
   IF (SELECT status FROM public.marketplace_orders WHERE id=o)<>'PAID' THEN RAISE EXCEPTION 'Verified payment did not mark order paid'; END IF;
   PERFORM set_config('request.jwt.claim.sub',supplier::text,true);
   IF NOT EXISTS(SELECT 1 FROM public.my_marketplace_paystack_split_sales() WHERE gross_minor=200000 AND supplier_minor=190000) THEN RAISE EXCEPTION 'Supplier split visibility missing'; END IF;
   -- Complete the synthetic sale through the same buyer-code path as the live portal.
   PERFORM public.transition_order_status(o,'ACCEPTED',NULL);
   PERFORM public.transition_order_status(o,'PREPARING',NULL);
   PERFORM public.transition_order_status(o,'DISPATCHED',NULL);
   PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
   collection_code:=public.get_my_collection_code(o);
   IF collection_code IS NULL THEN RAISE EXCEPTION 'Buyer collection code missing'; END IF;
   PERFORM set_config('request.jwt.claim.sub',supplier::text,true);
   collection_result:=public.verify_buyer_collection_code(o,collection_code);
   IF collection_result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Collection confirmation failed: %',collection_result->>'error'; END IF;
   UPDATE public.marketplace_orders SET delivered_at=now()-interval '120 days' WHERE id=o;
   SELECT * INTO b FROM public.supplier_available_balance();
   IF b.available<>0 THEN RAISE EXCEPTION 'Split became withdrawable'; END IF;
   BEGIN
     PERFORM public.request_supplier_payout(1900,NULL);
     RAISE EXCEPTION 'Duplicate supplier payout accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   PERFORM set_config('request.jwt.claim.sub',admin_user::text,true);
   PERFORM public.compute_settlement(supplier,now()-interval '365 days',now());
   IF EXISTS(SELECT 1 FROM public.supplier_settlement_items WHERE order_id=o) THEN RAISE EXCEPTION 'Split included in settlement batch'; END IF;
   UPDATE public.marketplace_orders SET status='CANCELLED',cancellation_reason='Synthetic cancellation for refund' WHERE id=o;
   SELECT id INTO case_id FROM public.marketplace_refund_cases WHERE order_id=o LIMIT 1;
   IF case_id IS NULL THEN RAISE EXCEPTION 'Cancellation did not create refund review'; END IF;
   PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
   IF EXISTS(SELECT 1 FROM public.get_buyer_cancelled_refund_choices(o)) THEN RAISE EXCEPTION 'Split cancellation offered wallet credit'; END IF;
   BEGIN
     PERFORM public.credit_marketplace_refund_to_wallet(case_id);
     RAISE EXCEPTION 'Split wallet refund accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   PERFORM set_config('request.jwt.claim.sub',admin_user::text,true);
   expected_refund:=CASE WHEN kind=1 THEN 2000 ELSE 500 END;
   PERFORM public.platform_decide_marketplace_refund_case(case_id,'APPROVE',expected_refund,'Synthetic refund approval');
   BEGIN
     PERFORM public.platform_confirm_marketplace_refund(case_id,'QA-REFUND-'||o,'Synthetic no provider funding');
     RAISE EXCEPTION 'Legacy refund confirmation accepted';
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
   IF (SELECT approved_amount FROM public.marketplace_refund_cases WHERE id=case_id)<>expected_refund
      OR (SELECT status FROM public.marketplace_refund_cases WHERE id=case_id)<>'APPROVED'
      OR EXISTS(SELECT 1 FROM public.marketplace_ledger_entries WHERE order_id=o AND entry_type='REFUND') THEN
     RAISE EXCEPTION 'Full/partial refund was not held for recovery evidence';
   END IF;
 END LOOP;
END
$fixture$;
$test$,'synthetic split: failure, duplicate, payout exclusion, late cancellation, review-only full and partial refunds, eligibility');
SELECT * FROM finish();
ROLLBACK;
