-- All orders, payments, users and notifications in this test are synthetic.
-- No provider calls, no real recipients, no committed wallet/ledger changes.
BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(5);
SELECT has_function('public','get_buyer_cancelled_refund_choices',ARRAY['uuid']);
SELECT has_function('public','choose_cancelled_marketplace_refund',ARRAY['uuid','text','numeric']);
SELECT ok(NOT has_function_privilege('anon','public.get_buyer_cancelled_refund_choices(uuid)','EXECUTE'),'anonymous cannot query decisions');
SELECT ok(NOT has_function_privilege('anon','public.choose_cancelled_marketplace_refund(uuid,text,numeric)','EXECUTE'),'anonymous cannot make decisions');
SELECT lives_ok($test$
DO $fixture$
DECLARE
 buyer uuid:=gen_random_uuid(); other_buyer uuid:=gen_random_uuid(); admin_user uuid:=gen_random_uuid();
 supplier uuid:=gen_random_uuid(); account uuid; oid uuid; cid uuid; payid uuid;
 wallet_order uuid; optin_order uuid; split_order uuid; default_order uuid;
 n integer; external numeric; wallet numeric; kind integer;
BEGIN
 INSERT INTO auth.users(id,email) VALUES
 (buyer,buyer||'@example.invalid'),(other_buyer,other_buyer||'@example.invalid'),(admin_user,admin_user||'@example.invalid'),(supplier,supplier||'@example.invalid');
 INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_user,'SUPER_ADMIN');
 INSERT INTO public.suppliers(id,user_id,legal_name,contact_email) VALUES(supplier,supplier,'Synthetic refund QA',supplier||'@example.invalid');
 INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency) VALUES(buyer,'KES') RETURNING id INTO account;
 -- Synthetic opening wallet credit covers the wallet-only and split debits.
 INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,idempotency_key,description)
 VALUES(account,buyer,'CREDIT',130,'KES','qa-opening:'||buyer,'Synthetic opening balance');
 PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
 FOR kind IN 1..4 LOOP
   oid:=gen_random_uuid();
   wallet:=CASE kind WHEN 1 THEN 100 WHEN 3 THEN 30 ELSE 0 END;
   external:=100-wallet;
   INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,status,currency,subtotal,total_amount,commission_amount,supplier_payable,wallet_applied_amount,balance_due_amount)
    VALUES(oid,'DQ-QA-'||oid,buyer,supplier,'PAID','KES',100,100,10,90,wallet,0);
   IF wallet>0 THEN
     INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,idempotency_key,description)
      VALUES(account,buyer,'DEBIT',wallet,'KES',oid,'order-wallet:'||oid,'Synthetic checkout');
   END IF;
   INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,idempotency_key)
    VALUES(oid,buyer,supplier,CASE WHEN external=0 THEN wallet ELSE external END,'KES',
      CASE WHEN external=0 THEN 'WALLET' ELSE 'MPESA' END,
      CASE WHEN external=0 THEN 'internal' ELSE 'synthetic-manual' END,'SUCCEEDED','qa-payment:'||oid) RETURNING id INTO payid;
   UPDATE public.marketplace_orders SET payment_id=payid WHERE id=oid;
   INSERT INTO public.marketplace_ledger_entries(entry_type,order_id,supplier_id,payment_id,debit_account,credit_account,amount,currency,description)
    VALUES('SALE',oid,supplier,payid,'BUYER','PLATFORM_COLLECTION',100,'KES','Synthetic sale');
   UPDATE public.marketplace_orders SET status='CANCELLED',cancellation_reason='Synthetic cancelled order' WHERE id=oid;
   SELECT id INTO cid FROM public.marketplace_refund_cases WHERE order_id=oid;
   IF cid IS NULL THEN RAISE EXCEPTION 'Missing cancellation case for fixture %',kind; END IF;
   IF wallet>0 AND (SELECT count(*) FROM public.marketplace_wallet_transactions WHERE idempotency_key='cancel-wallet:'||oid AND amount=wallet)<>1 THEN
     RAISE EXCEPTION 'Wrong automatic wallet return for fixture %',kind;
   END IF;
   IF kind=1 THEN
     wallet_order:=oid;
     IF EXISTS(SELECT 1 FROM public.get_buyer_cancelled_refund_choices(oid)) THEN RAISE EXCEPTION 'Wallet-only refund has action'; END IF;
     IF (SELECT status FROM public.marketplace_refund_cases WHERE id=cid)<>'WALLET_CREDITED' THEN RAISE EXCEPTION 'Wallet-only case not confirmed'; END IF;
   ELSE
     IF (SELECT amount FROM public.get_buyer_cancelled_refund_choices(oid)) IS DISTINCT FROM external THEN RAISE EXCEPTION 'Wrong external choice amount'; END IF;
     PERFORM set_config('request.jwt.claim.sub',other_buyer::text,true);
     IF EXISTS(SELECT 1 FROM public.get_buyer_cancelled_refund_choices(oid)) THEN RAISE EXCEPTION 'Other buyer could see action'; END IF;
     BEGIN
       PERFORM public.choose_cancelled_marketplace_refund(cid,'WALLET',external);
       RAISE EXCEPTION 'Other buyer could credit wallet';
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
     BEGIN
       PERFORM public.choose_cancelled_marketplace_refund(cid,'WALLET',external+1);
       RAISE EXCEPTION 'Incorrect amount accepted';
     EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
     IF kind=2 THEN
       optin_order:=oid;
       PERFORM public.choose_cancelled_marketplace_refund(cid,'WALLET',external);
       BEGIN
         PERFORM public.choose_cancelled_marketplace_refund(cid,'WALLET',external);
         RAISE EXCEPTION 'Duplicate wallet credit accepted';
       EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
       IF (SELECT count(*) FROM public.marketplace_wallet_transactions WHERE refund_case_id=cid AND transaction_type='CREDIT' AND amount=external)<>1 THEN RAISE EXCEPTION 'Incorrect wallet opt-in ledger'; END IF;
     ELSE
       IF kind=3 THEN
         split_order:=oid;
         PERFORM public.choose_cancelled_marketplace_refund(cid,'ORIGINAL_PAYMENT',external);
       ELSE
         default_order:=oid;
         -- Simulates closing the optional choice: no RPC, no money returned.
       END IF;
       IF (SELECT status FROM public.marketplace_refund_cases WHERE id=cid)<>'REQUESTED' THEN RAISE EXCEPTION 'Selection bypassed administrator review'; END IF;
       PERFORM set_config('request.jwt.claim.sub',admin_user::text,true);
       PERFORM public.platform_decide_marketplace_refund_case(cid,'APPROVE',external,'Synthetic refund approval');
       IF (SELECT count(*) FROM public.marketplace_ledger_entries WHERE order_id=oid AND entry_type='REFUND' AND payment_id IS NOT NULL)<>0 THEN RAISE EXCEPTION 'Approval alone recorded returned money'; END IF;
       -- No actual M-Pesa operation; only a synthetic confirmation of the local workflow.
       PERFORM public.platform_confirm_marketplace_refund(cid,'QA-SYNTHETIC-'||oid,'Synthetic manual confirmation only');
       BEGIN
         PERFORM public.platform_confirm_marketplace_refund(cid,'QA-SYNTHETIC-'||oid,'Duplicate synthetic confirmation');
         RAISE EXCEPTION 'Duplicate provider confirmation accepted';
       EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
       PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
       IF EXISTS(SELECT 1 FROM public.get_buyer_cancelled_refund_choices(oid)) THEN RAISE EXCEPTION 'Return confirmed but action remains'; END IF;
       IF (SELECT refund_amount FROM public.marketplace_orders WHERE id=oid) IS DISTINCT FROM 100::numeric THEN RAISE EXCEPTION 'Order does not reflect total confirmed refund'; END IF;
     END IF;
   END IF;
   IF (SELECT COALESCE(sum(amount),0) FROM public.marketplace_ledger_entries WHERE order_id=oid AND entry_type='REFUND')<>100 THEN RAISE EXCEPTION 'Refund ledger must reconcile to 100 for fixture %',kind; END IF;
 END LOOP;
 IF (SELECT COALESCE(sum(CASE WHEN transaction_type='CREDIT' THEN amount ELSE -amount END),0) FROM public.marketplace_wallet_transactions WHERE buyer_user_id=buyer)<>230 THEN RAISE EXCEPTION 'Wallet balance mismatch'; END IF;
 IF (SELECT count(*) FROM public.marketplace_notifications WHERE order_id=wallet_order AND event_type='MARKETPLACE_REFUND_REQUESTED')<>0 THEN RAISE EXCEPTION 'Supplier alert generated for automatic wallet-only return'; END IF;
 SELECT count(*) INTO n FROM public.marketplace_notifications WHERE order_id IN (optin_order,split_order,default_order) AND event_type='MARKETPLACE_REFUND_REQUESTED';
 IF n<>3 THEN RAISE EXCEPTION 'Expected one supplier request email per external-case fixture'; END IF;
END;
$fixture$;
$test$,'wallet-only, external opt-in, split original and dismissed-choice original refund reconcile; buyer scope and duplicate defenses');
SELECT * FROM finish();
ROLLBACK;
