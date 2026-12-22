BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(5);
SELECT ok(NOT (SELECT enabled FROM public.marketplace_paystack_mpesa_settings WHERE id),'M-PESA pilot default off');
SELECT ok(NOT has_table_privilege('authenticated','public.marketplace_paystack_mpesa_destinations','SELECT'),'recipient details private');
SELECT ok(NOT has_function_privilege('authenticated','public.reserve_mpesa_pilot_withdrawal(uuid,uuid,bigint)','EXECUTE'),'no client payout reservation');
SELECT ok(NOT has_function_privilege('authenticated','public.record_mpesa_pilot_return(uuid,uuid,bigint,text)','EXECUTE'),'no client restoration');
SELECT lives_ok($test$
DO $fixture$
DECLARE b uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 d uuid; d2 uuid; o uuid; first_o uuid; second_o uuid; l public.marketplace_paystack_split_ledger;
 w public.marketplace_paystack_mpesa_withdrawals; q public.marketplace_paystack_mpesa_withdrawals; n bigint; i integer; refund_case uuid; collection_code text; collection_result jsonb;
BEGIN
 INSERT INTO auth.users(id,email) VALUES(b,b||'@example.invalid'),(s,s||'@example.invalid'),(a,a||'@example.invalid'),(other,other||'@example.invalid');
 INSERT INTO public.suppliers(id,user_id,legal_name,physical_address,status,country) VALUES(s,s,'Synthetic supplier','Synthetic pickup','APPROVED','Kenya');
 INSERT INTO public.platform_users(user_id,platform_role) VALUES(a,'SUPER_ADMIN');
 BEGIN
  PERFORM public.submit_mpesa_pilot_destination(s,s,'WALLET','Synthetic supplier',repeat('a',64),'encrypted-synthetic','5678');
  RAISE EXCEPTION 'Flag off did not block';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE public.marketplace_paystack_mpesa_settings SET enabled=true,funding_confirmed_until=now()+interval '1 hour',funding_evidence='Synthetic manual payout confirmation',transfer_confirmed_until=now()+interval '1 hour',transfer_evidence='Synthetic provider fee agreement';
 d:=public.submit_mpesa_pilot_destination(s,s,'WALLET','Synthetic supplier',repeat('a',64),'encrypted-synthetic','5678');
 d2:=public.submit_mpesa_pilot_destination(s,s,'WALLET','Synthetic supplier',repeat('a',64),'encrypted-synthetic','5678');
 IF d<>d2 THEN RAISE EXCEPTION 'Duplicate destination'; END IF;
 BEGIN
  PERFORM public.review_mpesa_pilot_destination(d,s,true,'Synthetic self-approval');
  RAISE EXCEPTION 'Self approval accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.review_mpesa_pilot_destination(d,a,true,'Synthetic independent ownership evidence');
 IF (public.claim_mpesa_pilot_recipient(d)->>'mode')<>'CREATE' OR (public.claim_mpesa_pilot_recipient(d)->>'mode')<>'RECONCILE' THEN RAISE EXCEPTION 'Duplicate recipient creation'; END IF;
 PERFORM public.record_mpesa_pilot_recipient(d,'RCP_syntheticMpesa','90001',false);
 IF (SELECT provider_state FROM public.marketplace_paystack_mpesa_destinations WHERE id=d)='READY' THEN RAISE EXCEPTION 'Creation alone ready'; END IF;
 PERFORM public.record_mpesa_pilot_recipient(d,'RCP_syntheticMpesa','90001',true);
 IF (public.claim_mpesa_pilot_recipient(d)->>'mode')<>'VERIFY' THEN RAISE EXCEPTION 'Recipient not reused'; END IF;
 -- Quote schedule is an explicitly synthetic, approved fixture, not a live tariff.
 INSERT INTO public.marketplace_paystack_mpesa_tariffs(kind,bands,confirmed_until,confirmed_by,provider_evidence)
 VALUES('WALLET','[{"min_minor":1000,"max_minor":150000,"fee_minor":2000},{"min_minor":150001,"max_minor":2000000,"fee_minor":4000}]',now()+interval '1 hour',a,'Synthetic fee agreement');
 IF (SELECT fee_minor FROM public.mpesa_pilot_fee_quote('WALLET',100000))<>2000
 OR (SELECT net_minor FROM public.mpesa_pilot_fee_quote('WALLET',152000))<>150000
 OR EXISTS(SELECT 1 FROM public.mpesa_pilot_fee_quote('WALLET',152001))
 OR (SELECT fee_minor FROM public.mpesa_pilot_fee_quote('WALLET',154001))<>4000
 THEN RAISE EXCEPTION 'Incorrect net-based tariff tiers'; END IF;
 FOR i IN 1..2 LOOP
  o:=gen_random_uuid();
  IF i=1 THEN first_o:=o; ELSE second_o:=o; END IF;
  PERFORM set_config('request.jwt.claim.sub',b::text,true);
  INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,fulfilment_method,status,currency,subtotal,total_amount,commission_amount,supplier_payable,wallet_applied_amount,balance_due_amount)
  VALUES(o,'QA-MPESA-'||o,b,s,'COLLECTION','PENDING_PAYMENT','KES',2000,2000,100,1900,0,2000);
  INSERT INTO public.marketplace_order_items(order_id,supplier_id,product_name,quantity,list_unit_price,unit_price,line_total)
  VALUES(o,s,'Synthetic feed',1,2000,2000,2000);
  PERFORM set_config('request.jwt.claim.sub','',true);
  BEGIN
   INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status) VALUES(o,b,s,2000,'KES','MPESA','mpesa','PENDING');
   RAISE EXCEPTION 'Direct Till allowed';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  l:=public.reserve_marketplace_paystack_mpesa(o,b,d);
  IF l.route<>'MPESA_TRANSFER' OR l.subaccount_code IS NOT NULL OR l.provider_account_id IS NOT NULL OR l.supplier_minor<>190000 OR l.commission_minor<>10000 THEN RAISE EXCEPTION 'Wrong route or commission'; END IF;
  BEGIN
   PERFORM public.confirm_marketplace_payment(l.payment_id,l.reference);
   RAISE EXCEPTION 'Unverified payment paid';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  l:=public.confirm_marketplace_paystack_split(l.reference,(990200+i)::text,200000,'KES','test',NULL,3000,'card');
  PERFORM public.confirm_marketplace_paystack_split(l.reference,(990200+i)::text,200000,'KES','test',NULL,3000,'card');
  IF l.dairiq_net_minor<>7000 OR EXISTS(SELECT 1 FROM public.marketplace_ledger_entries WHERE order_id=o) THEN RAISE EXCEPTION 'Legacy ledger or commission incorrect'; END IF;
  IF EXISTS(SELECT 1 FROM public.mpesa_pilot_earnings(s)) AND i=1 THEN RAISE EXCEPTION 'Uncollected funds available'; END IF;
  PERFORM set_config('request.jwt.claim.sub',s::text,true);
  -- Complete the synthetic sale through the same buyer-code path as the live portal.
   PERFORM public.transition_order_status(o,'ACCEPTED',NULL);
   PERFORM public.transition_order_status(o,'PREPARING',NULL);
   PERFORM public.transition_order_status(o,'DISPATCHED',NULL);
   PERFORM set_config('request.jwt.claim.sub',b::text,true);
   collection_code:=public.get_my_collection_code(o);
   IF collection_code IS NULL THEN RAISE EXCEPTION 'Buyer collection code missing'; END IF;
   PERFORM set_config('request.jwt.claim.sub',s::text,true);
   collection_result:=public.verify_buyer_collection_code(o,collection_code);
   IF collection_result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Collection confirmation failed: %',collection_result->>'error'; END IF;
   UPDATE public.marketplace_orders SET delivered_at=now()-interval '120 days' WHERE id=o;
  PERFORM set_config('request.jwt.claim.sub','',true);
  BEGIN
   PERFORM public.record_mpesa_pilot_collection(o,other);
   RAISE EXCEPTION 'Non-buyer collection confirmation accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.record_mpesa_pilot_collection(o,b);
  IF (SELECT count(*) FROM public.marketplace_paystack_mpesa_collections WHERE order_id=o AND buyer_user_id=b)<>1 THEN RAISE EXCEPTION 'Code handover did not record one buyer collection'; END IF;
  IF EXISTS(SELECT 1 FROM public.mpesa_pilot_earnings(s) WHERE order_id=o) THEN RAISE EXCEPTION 'Unfunded earnings available'; END IF;
  PERFORM public.record_mpesa_pilot_funding(o,a,197000,'Synthetic credit evidence '||o);
  IF NOT EXISTS(SELECT 1 FROM public.mpesa_pilot_earnings(s) WHERE order_id=o AND available_minor=190000) THEN RAISE EXCEPTION 'Eligible earnings missing'; END IF;
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  PERFORM public.compute_settlement(s,now()-interval '365 days',now());
  IF EXISTS(SELECT 1 FROM public.supplier_settlement_items WHERE order_id=o) THEN RAISE EXCEPTION 'Legacy payout duplicate'; END IF;
  PERFORM set_config('request.jwt.claim.sub',s::text,true);
  IF EXISTS(SELECT 1 FROM public.my_marketplace_paystack_split_sales()) THEN RAISE EXCEPTION 'Merchant sale shown as bank split'; END IF;
  PERFORM set_config('request.jwt.claim.sub','',true);
 END LOOP;
 SET CONSTRAINTS guard_mpesa_pilot_payment_reservation IMMEDIATE;
 -- Full refund before withdrawal: remove its entire earnings from eligibility pending recovery.
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 UPDATE public.marketplace_orders SET status='CANCELLED',cancellation_reason='Synthetic pre-withdrawal cancellation' WHERE id=second_o;
 PERFORM set_config('request.jwt.claim.sub','',true);
 IF EXISTS(SELECT 1 FROM public.mpesa_pilot_earnings(s) WHERE order_id=second_o) THEN RAISE EXCEPTION 'Cancelled proceeds withdrawable'; END IF;
 w:=public.quote_mpesa_pilot_withdrawal(s,s,100000);
 IF w.net_minor<>98000 OR w.fee_minor<>2000 OR w.gross_minor<>100000 THEN RAISE EXCEPTION 'Quote does not reconcile'; END IF;
 BEGIN
  PERFORM public.reserve_mpesa_pilot_withdrawal(w.id,s,99999);
  RAISE EXCEPTION 'Insufficient provider balance allowed';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE public.marketplace_paystack_mpesa_tariffs SET revision=gen_random_uuid() WHERE kind='WALLET';
 BEGIN
  PERFORM public.reserve_mpesa_pilot_withdrawal(w.id,s,1000000);
  RAISE EXCEPTION 'Changed fee revision accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 w:=public.quote_mpesa_pilot_withdrawal(s,s,100000);
 w:=public.reserve_mpesa_pilot_withdrawal(w.id,s,1000000);
 IF NOT public.can_submit_mpesa_pilot_transfer(w.id) OR w.status<>'RESERVED' OR (SELECT available_minor FROM public.mpesa_pilot_earnings(s) WHERE order_id=first_o)<>90000 THEN RAISE EXCEPTION 'Gross not reserved exactly once'; END IF;
 BEGIN
  PERFORM public.reserve_mpesa_pilot_withdrawal(w.id,s,1000000);
  RAISE EXCEPTION 'Duplicate transfer claim';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM public.quote_mpesa_pilot_withdrawal(s,s,100000);
  RAISE EXCEPTION 'Overspent earnings';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.record_mpesa_pilot_transfer(w.reference,'TRF_synthetic1','success',4000);
 IF NOT public.mpesa_pilot_recovery_block(s) OR (SELECT status FROM public.marketplace_paystack_mpesa_withdrawals WHERE id=w.id)<>'REVIEW' THEN RAISE EXCEPTION 'Fee mismatch marked paid'; END IF;
 PERFORM public.record_mpesa_pilot_transfer(w.reference,'TRF_synthetic1','success',2000);
 PERFORM public.record_mpesa_pilot_transfer(w.reference,'TRF_synthetic1','success',2000);
 IF (SELECT status FROM public.marketplace_paystack_mpesa_withdrawals WHERE id=w.id)<>'PAID' THEN RAISE EXCEPTION 'Verified success missing'; END IF;
 IF (SELECT available_minor FROM public.mpesa_pilot_earnings(s) WHERE order_id=first_o)<>90000 THEN RAISE EXCEPTION 'Fee deducted twice'; END IF;
 PERFORM public.record_mpesa_pilot_transfer(w.reference,'TRF_synthetic1','reversed',2000);
 IF (SELECT available_minor FROM public.mpesa_pilot_earnings(s) WHERE order_id=first_o)<>90000 THEN RAISE EXCEPTION 'Assumed reversal credited'; END IF;
 PERFORM public.record_mpesa_pilot_return(w.id,a,98000,'Synthetic principal returned '||w.id);
 PERFORM public.record_mpesa_pilot_return(w.id,a,98000,'Synthetic principal returned '||w.id);
 IF (SELECT available_minor FROM public.mpesa_pilot_earnings(s) WHERE order_id=first_o)<>188000 THEN RAISE EXCEPTION 'Incorrect reversal restoration or double credit'; END IF;
 q:=public.quote_mpesa_pilot_withdrawal(s,s,100000);
 q:=public.reserve_mpesa_pilot_withdrawal(q.id,s,1000000);
 PERFORM public.record_mpesa_pilot_transfer(q.reference,'TRF_synthetic2','failed',0);
 IF (SELECT available_minor FROM public.mpesa_pilot_earnings(s) WHERE order_id=first_o)<>88000 THEN RAISE EXCEPTION 'Assumed failure restoration'; END IF;
 PERFORM public.record_mpesa_pilot_return(q.id,a,100000,'Synthetic failure credit '||q.id);
 IF (SELECT available_minor FROM public.mpesa_pilot_earnings(s) WHERE order_id=first_o)<>188000 THEN RAISE EXCEPTION 'Failure credit not restored'; END IF;
 -- A refund after an already-paid/reserved withdrawal freezes all further payout.
 q:=public.quote_mpesa_pilot_withdrawal(s,s,100000);
 q:=public.reserve_mpesa_pilot_withdrawal(q.id,s,1000000);
 PERFORM public.record_mpesa_pilot_transfer(q.reference,'TRF_synthetic3','success',2000);
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 UPDATE public.marketplace_orders SET status='CANCELLED',cancellation_reason='Synthetic post-withdrawal refund' WHERE id=first_o;
 PERFORM set_config('request.jwt.claim.sub','',true);
 IF NOT public.mpesa_pilot_recovery_block(s) THEN RAISE EXCEPTION 'Post-withdrawal refund recovery not blocked'; END IF;
 SELECT id INTO refund_case FROM public.marketplace_refund_cases WHERE order_id=first_o LIMIT 1;
 IF refund_case IS NULL THEN RAISE EXCEPTION 'Missing refund review case'; END IF;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 PERFORM public.platform_decide_marketplace_refund_case(refund_case,'APPROVE',500,'Synthetic partial refund after withdrawal');
 BEGIN
  PERFORM public.platform_confirm_marketplace_refund(refund_case,'QA-MPESA-REFUND','Synthetic no provider recovery evidence');
  RAISE EXCEPTION 'Refund bypassed recovery hold';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','',true);
 IF EXISTS(SELECT 1 FROM public.mpesa_pilot_earnings(s)) THEN RAISE EXCEPTION 'Refunded or cancelled earnings remained eligible'; END IF;
END
$fixture$;
$test$,'synthetic M-PESA recipient, separate route, funding, collection, quote, reservation, duplicate, reversal, failure and refund holds');
SELECT * FROM finish();
ROLLBACK;
