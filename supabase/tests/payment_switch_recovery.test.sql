BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(4);
SELECT ok(NOT has_function_privilege('authenticated','public.activate_paystack_subscription(uuid,uuid,text,uuid,text)','EXECUTE'),'only trusted reconciliation may activate subscriptions');
SELECT is((SELECT count(*)::int FROM pg_trigger WHERE tgname IN ('trg_payment_switch_subscription','trg_payment_switch_marketplace')),2,'both direct payment reservations guarded');
SELECT lives_ok($test$
DO $fixture$
DECLARE
 buyer uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid(); org uuid:=gen_random_uuid(); plan uuid:=gen_random_uuid();
 order_a uuid:=gen_random_uuid(); order_b uuid:=gen_random_uuid(); sub_a uuid:=gen_random_uuid(); market_a uuid:=gen_random_uuid(); market_b uuid:=gen_random_uuid();
 ref text:='qa-switch-'||gen_random_uuid(); mr text:='qa-market-'||gen_random_uuid(); mr2 text:='qa-market-'||gen_random_uuid();
 first_renewal timestamptz; result jsonb; paid public.marketplace_payments; previous_direct uuid:=gen_random_uuid();
BEGIN
 INSERT INTO auth.users(id,email) VALUES(buyer,buyer||'@example.invalid'),(seller,seller||'@example.invalid');
 INSERT INTO public.organisations(id,name,owner_user_id) VALUES(org,'QA switch farm',buyer);
 INSERT INTO public.subscription_plans(id,name,monthly_price,annual_price,currency,entitlements) VALUES(plan,'QA switch plan '||plan,100,1200,'KES','{"max_animals":{"enabled":true,"limit":50}}');
 INSERT INTO public.suppliers(id,user_id,legal_name,physical_address,status) VALUES(seller,seller,'QA switch seller','Synthetic address','APPROVED');
 PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
 INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,fulfilment_method,status,currency,subtotal,total_amount,commission_amount,supplier_payable,wallet_applied_amount,balance_due_amount)
 VALUES(order_a,'QA-SW-'||order_a,buyer,seller,'COLLECTION','PENDING_PAYMENT','KES',100,100,5,95,0,100),
       (order_b,'QA-SW-'||order_b,buyer,seller,'COLLECTION','PENDING_PAYMENT','KES',100,100,5,95,0,100);
 PERFORM set_config('request.jwt.claim.sub','',true);
 INSERT INTO public.payments(id,org_id,user_id,plan_id,amount,currency,payment_method,provider,status,billing_cycle,paystack_reference)
 VALUES(sub_a,org,buyer,plan,100,'KES','card','paystack','PENDING','monthly',ref);
 INSERT INTO public.marketplace_payments(id,order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,provider_checkout_id,created_at)
 VALUES(market_a,order_a,buyer,seller,100,'KES','CARD','paystack','PENDING',mr,now()-interval '1 hour'),
       (market_b,order_b,buyer,seller,100,'KES','CARD','paystack','PENDING',mr2,now()-interval '1 hour');
 UPDATE public.platform_payment_provider_settings SET paystack_enabled=false,mpesa_enabled=true,updated_at=now() WHERE id;
 -- Age is not proof of failure.
 PERFORM public.reconcile_stale_marketplace_payments(5,order_a);
 IF (SELECT status FROM public.marketplace_payments WHERE id=market_a)<>'PENDING' THEN RAISE EXCEPTION 'Pending Paystack was expired by age'; END IF;
 BEGIN
   INSERT INTO public.payments(org_id,user_id,plan_id,amount,currency,payment_method,provider,status,billing_cycle)
   VALUES(org,buyer,plan,100,'KES','mpesa','mpesa','PENDING','monthly');
   RAISE EXCEPTION 'Subscription duplicate reservation allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN invalid_parameter_value OR raise_exception THEN NULL; END;
 BEGIN
   INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status)
   VALUES(order_a,buyer,seller,100,'KES','MPESA','mpesa','PENDING');
   RAISE EXCEPTION 'Marketplace duplicate reservation allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN invalid_parameter_value OR raise_exception THEN NULL; END;
 -- Simulate verified terminal evidence for only these generated references.
 UPDATE public.payments SET status='FAILED',failure_reason='PAYSTACK_CONFIRMED_TERMINAL: abandoned' WHERE id=sub_a;
 paid:=public.fail_marketplace_payment(market_a,'PAYSTACK_CONFIRMED_TERMINAL: abandoned',jsonb_build_object('reference',mr,'status','abandoned'));
 IF paid.status<>'FAILED' THEN RAISE EXCEPTION 'Abandonment not closed'; END IF;
 -- Keep the older failed direct attempt for reconciliation; its original
 -- unique key must not prevent a retry, and a second live retry must block.
 INSERT INTO public.marketplace_payments(id,order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,idempotency_key)
 VALUES(previous_direct,order_a,buyer,seller,100,'KES','MPESA','mpesa','FAILED','mkt-order-'||order_a);
 INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,idempotency_key)
 VALUES(order_a,buyer,seller,100,'KES','MPESA','mpesa','PENDING','mkt-order-'||order_a||'-retry-'||previous_direct);
 BEGIN
   INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,idempotency_key)
   VALUES(order_a,buyer,seller,100,'KES','MPESA','mpesa','PENDING','mkt-order-'||order_a||'-retry-'||previous_direct);
   RAISE EXCEPTION 'Duplicate M-Pesa retry reservation allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation OR invalid_parameter_value OR raise_exception THEN NULL; END;
 -- Confirm a late success before any new STK has been issued.
 result:=public.activate_paystack_subscription(org,plan,'monthly',sub_a,ref);
 IF NOT coalesce((result->>'success')::boolean,false) THEN RAISE EXCEPTION 'Late subscription success was not reconciled: %',result; END IF;
 SELECT renews_at INTO first_renewal FROM public.org_subscriptions WHERE org_id=org;
 result:=public.activate_paystack_subscription(org,plan,'monthly',sub_a,ref);
 IF NOT coalesce((result->>'already_processed')::boolean,false) OR first_renewal IS DISTINCT FROM (SELECT renews_at FROM public.org_subscriptions WHERE org_id=org) THEN RAISE EXCEPTION 'Late subscription success replay extended access'; END IF;
 BEGIN
   INSERT INTO public.payments(org_id,user_id,plan_id,amount,currency,payment_method,provider,status,billing_cycle)
   VALUES(org,buyer,plan,100,'KES','mpesa','mpesa','PENDING','monthly');
   RAISE EXCEPTION 'Completed subscription allowed new direct collection' USING ERRCODE='XX000';
 EXCEPTION WHEN invalid_parameter_value OR raise_exception THEN NULL; END;
 paid:=public.confirm_marketplace_payment(market_b,mr2,jsonb_build_object('reference',mr2,'status','success','amount',10000,'currency','KES'));
 IF paid.status<>'SUCCEEDED' THEN RAISE EXCEPTION 'Marketplace late success not settled'; END IF;
 paid:=public.confirm_marketplace_payment(market_b,mr2,jsonb_build_object('reference',mr2,'status','success','amount',10000,'currency','KES'));
 IF (SELECT count(*) FROM public.marketplace_ledger_entries WHERE order_id=order_b AND entry_type='SALE')<>1 THEN RAISE EXCEPTION 'Marketplace posted duplicate sale'; END IF;
 BEGIN
   INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status)
   VALUES(order_b,buyer,seller,100,'KES','MPESA','mpesa','PENDING');
   RAISE EXCEPTION 'Completed order allowed new direct collection' USING ERRCODE='XX000';
 EXCEPTION WHEN invalid_parameter_value OR raise_exception THEN NULL; END;
 UPDATE public.platform_payment_provider_settings SET paystack_enabled=true,mpesa_enabled=true WHERE id;
END $fixture$;
$test$,'isolated subscription and marketplace mode switch, verified abandonment and late success replay protections');
SELECT ok((SELECT mpesa_enabled AND paystack_enabled FROM public.platform_payment_provider_settings WHERE id),'Both restored in transaction');
SELECT * FROM finish();
ROLLBACK;
