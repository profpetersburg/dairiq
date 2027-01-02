-- Isolated subscription renewal fixtures; all rows are rolled back.
BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(1);
INSERT INTO auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
VALUES
 ('72910000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','renewal-owner@fixture.invalid','',now(),'{}','{}',now(),now()),
 ('72910000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','renewal-outsider@fixture.invalid','',now(),'{}','{}',now(),now());
INSERT INTO public.subscription_plans (id,name,monthly_price,annual_price,currency,is_active,entitlements)
VALUES
 ('72920000-0000-4000-8000-000000000001','Renewal regression free',0,0,'KES',true,'{"max_animals":{"enabled":true,"limit":1}}'),
 ('72920000-0000-4000-8000-000000000002','Renewal regression paid',1000,10000,'KES',true,'{"max_animals":{"enabled":true,"limit":20},"max_farms":{"enabled":true,"limit":2}}'),
 ('72920000-0000-4000-8000-000000000003','Renewal regression other free',0,0,'KES',true,'{"max_animals":{"enabled":true,"limit":1}}'),
 ('72920000-0000-4000-8000-000000000004','Renewal regression smaller paid',500,5000,'KES',true,'{"animals":{"enabled":true,"limit":1}}');
INSERT INTO public.organisations (id,name,owner_user_id)
SELECT ('72930000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 'Renewal regression fixture '||i, '72910000-0000-4000-8000-000000000001'::uuid
FROM generate_series(1,13) i;
INSERT INTO public.org_memberships (org_id,user_id,role,status)
SELECT id,'72910000-0000-4000-8000-000000000001'::uuid,'ORG_OWNER','ACTIVE'
FROM public.organisations WHERE id::text LIKE '72930000-0000-4000-8000-%'
ON CONFLICT (org_id,user_id) DO NOTHING;
INSERT INTO public.org_subscriptions (org_id,plan_id,status,billing_cycle,paid_through_at,renews_at,access_restricted_at,trial_ends_at,payment_method)
SELECT ('72930000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 CASE WHEN i IN (1,2,6,7,12) THEN '72920000-0000-4000-8000-000000000001'::uuid ELSE '72920000-0000-4000-8000-000000000002'::uuid END,
 CASE WHEN i=10 THEN 'CANCELLED' WHEN i IN (4,8,9) THEN 'ACTIVE' WHEN i=6 THEN 'TRIAL' WHEN i=7 THEN 'CANCELLED' ELSE 'EXPIRED' END,
 'monthly',
 CASE WHEN i IN (4,8,9,10) THEN now()+interval '1 day' ELSE now()-interval '1 day' END,
 CASE WHEN i IN (4,8,9,10) THEN now()+interval '1 day' ELSE now()-interval '1 day' END,
 CASE WHEN i IN (4,8,9,10) THEN NULL ELSE now()-interval '1 day' END,
 CASE WHEN i=6 THEN now()-interval '1 day' ELSE NULL END,
 CASE WHEN i IN (1,2,6,7,12) THEN 'free' ELSE 'card' END
FROM generate_series(1,13) i
ON CONFLICT (org_id) DO UPDATE SET plan_id=excluded.plan_id,status=excluded.status,billing_cycle=excluded.billing_cycle,paid_through_at=excluded.paid_through_at,renews_at=excluded.renews_at,access_restricted_at=excluded.access_restricted_at,trial_ends_at=excluded.trial_ends_at,payment_method=excluded.payment_method;
UPDATE public.org_subscriptions SET pending_plan_id='72920000-0000-4000-8000-000000000001',pending_billing_cycle='monthly',pending_change_requested_at=now()-interval '2 days' WHERE org_id IN ('72930000-0000-4000-8000-000000000004','72930000-0000-4000-8000-000000000005');

INSERT INTO public.farms (id,name,location,user_id,org_id,timezone)
VALUES ('72940000-0000-4000-8000-000000000001','Renewal regression farm','Eldoret','72910000-0000-4000-8000-000000000001','72930000-0000-4000-8000-000000000001','Africa/Nairobi');
INSERT INTO public.farm_memberships (farm_id,user_id,role,status)
VALUES ('72940000-0000-4000-8000-000000000001','72910000-0000-4000-8000-000000000001','FARM_OWNER','ACTIVE')
ON CONFLICT (farm_id,user_id) DO NOTHING;

-- Herd count is organisation-wide. Sold animals do not consume allowance.
INSERT INTO public.farms (id,name,location,user_id,org_id,timezone)
VALUES
 ('72940000-0000-4000-8000-000000000002','Herd fixture A','Eldoret','72910000-0000-4000-8000-000000000001','72930000-0000-4000-8000-000000000008','Africa/Nairobi'),
 ('72940000-0000-4000-8000-000000000003','Herd fixture B','Eldoret','72910000-0000-4000-8000-000000000001','72930000-0000-4000-8000-000000000008','Africa/Nairobi'),
 ('72940000-0000-4000-8000-000000000004','Herd fixture C','Eldoret','72910000-0000-4000-8000-000000000001','72930000-0000-4000-8000-000000000009','Africa/Nairobi');
INSERT INTO public.animals(farm_id,tag,status) VALUES
 ('72940000-0000-4000-8000-000000000002','eligible-A','Lactating'),
 ('72940000-0000-4000-8000-000000000003','eligible-B','Dry'),
 ('72940000-0000-4000-8000-000000000003','eligible-sold','Sold'),
 ('72940000-0000-4000-8000-000000000004','late-A','Lactating'),
 ('72940000-0000-4000-8000-000000000004','late-B','Dry');
UPDATE public.org_subscriptions SET status='EXPIRED',paid_through_at=now()-interval '1 day',renews_at=now()-interval '1 day',access_restricted_at=now() WHERE org_id IN ('72930000-0000-4000-8000-000000000008','72930000-0000-4000-8000-000000000009');
INSERT INTO public.payments(id,org_id,plan_id,amount,currency,provider,payment_method,status,billing_cycle,paystack_reference)
VALUES
 ('72950000-0000-4000-8000-000000000001','72930000-0000-4000-8000-000000000008','72920000-0000-4000-8000-000000000002',1000,'KES','paystack','card','PENDING','monthly','fixture-plan-eligible'),
 ('72950000-0000-4000-8000-000000000002','72930000-0000-4000-8000-000000000009','72920000-0000-4000-8000-000000000004',500,'KES','paystack','card','PENDING','monthly','fixture-plan-ineligible'),
 ('72950000-0000-4000-8000-000000000003','72930000-0000-4000-8000-000000000010','72920000-0000-4000-8000-000000000002',1000,'KES','paystack','card','PENDING','monthly','fixture-prepaid-cancelled'),
 ('72950000-0000-4000-8000-000000000004','72930000-0000-4000-8000-000000000011','72920000-0000-4000-8000-000000000002',1000,'KES','paystack','card','PENDING','monthly','fixture-unresolved');

SELECT set_config('request.jwt.claim.sub','72910000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
 free_id uuid := '72920000-0000-4000-8000-000000000001';
 paid_id uuid := '72920000-0000-4000-8000-000000000002';
 other_free uuid := '72920000-0000-4000-8000-000000000003';
 r jsonb;
BEGIN
 IF public.check_subscription_entitlement('72930000-0000-4000-8000-000000000001')->'has_access' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'expired farm unexpectedly entitled'; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000001',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'expired monthly free renewal failed: %',r; END IF;
 IF public.check_subscription_entitlement('72930000-0000-4000-8000-000000000001')->'has_access' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'renewed farm not entitled'; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000002',free_id,'annual','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'expired annual free renewal failed: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000003',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'eligible expired paid downgrade denied: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000003',paid_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'direct paid activation permitted: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000004',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'early scheduled paid downgrade permitted: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000005',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'due scheduled free downgrade rejected: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000006',other_free,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'eligible different free tier denied after expiry: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000006',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'expired Starter trial renewal failed: %',r; END IF;
 r:=public.activate_subscription('72930000-0000-4000-8000-000000000012',free_id,'annual','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'free activation failed: %',r; END IF;
 r:=public.activate_subscription('72930000-0000-4000-8000-000000000012',free_id,'annual','free',0,'KES');
 IF r->>'paid_through_at' IS NULL OR (r->>'paid_through_at')::timestamptz IS DISTINCT FROM now()+interval '1 year' THEN RAISE EXCEPTION 'free renewal banked time: %',r; END IF;
 r:=public.activate_subscription('72930000-0000-4000-8000-000000000012',free_id,'monthly','free',0,'KES');
 IF (r->>'paid_through_at')::timestamptz IS DISTINCT FROM now()+interval '1 year' THEN RAISE EXCEPTION 'free shorter cycle removed existing time: %',r; END IF;
 r:=public.activate_subscription('72930000-0000-4000-8000-000000000011',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'false'::jsonb OR r->>'error' NOT LIKE '%unresolved%' THEN RAISE EXCEPTION 'unresolved payment did not block free activation: %',r; END IF;
 r:=public.subscription_plan_eligibility('72930000-0000-4000-8000-000000000008',free_id,'monthly');
 IF r->'eligible' IS DISTINCT FROM 'false'::jsonb OR r->>'active_animals' <> '2' THEN RAISE EXCEPTION 'organisation herd eligibility failed: %',r; END IF;
 r:=public.activate_subscription('72930000-0000-4000-8000-000000000008',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'oversize expired herd accepted: %',r; END IF;
 r:=public.subscription_plan_eligibility('72930000-0000-4000-8000-000000000004',free_id,'monthly');
 IF r->>'action' IS DISTINCT FROM 'schedule' THEN RAISE EXCEPTION 'early downgrade not scheduled: %',r; END IF;
 r:=public.schedule_plan_change('72930000-0000-4000-8000-000000000004',free_id,'monthly');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'eligible downgrade scheduling failed: %',r; END IF;
 BEGIN
   PERFORM public.run_daily_feed_automation('72940000-0000-4000-8000-000000000002',current_date);
   RAISE EXCEPTION 'expired feed automation was permitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; WHEN raise_exception THEN IF SQLERRM='expired feed automation was permitted' THEN RAISE; END IF; END;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000007',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'cancelled free renewal failed: %',r; END IF;
END;
$test$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','72910000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $test$
DECLARE r jsonb;
BEGIN
 r:=public.activate_subscription('72930000-0000-4000-8000-000000000001','72920000-0000-4000-8000-000000000001','monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'unrelated caller could renew: %',r; END IF;
END;
$test$;
RESET ROLE;
DO $payment$
DECLARE r jsonb; before_end timestamptz;
BEGIN
 UPDATE public.platform_payment_provider_settings SET paystack_enabled=true,mpesa_enabled=true WHERE id;
 INSERT INTO public.payments(id,org_id,plan_id,amount,currency,provider,payment_method,status,billing_cycle,paystack_reference) VALUES ('72950000-0000-4000-8000-000000000005','72930000-0000-4000-8000-000000000012','72920000-0000-4000-8000-000000000002',1000,'KES','paystack','card','PENDING','monthly','fixture-free-upgrade');
 r:=public.activate_paystack_subscription('72930000-0000-4000-8000-000000000012','72920000-0000-4000-8000-000000000002','monthly','72950000-0000-4000-8000-000000000005','fixture-free-upgrade');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb OR (SELECT paid_through_at FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000012') IS DISTINCT FROM now()+interval '1 month' THEN RAISE EXCEPTION 'free plan time carried into paid upgrade: %',r; END IF;
 INSERT INTO public.payments(id,org_id,plan_id,amount,currency,provider,payment_method,status,billing_cycle,failure_reason) VALUES ('72950000-0000-4000-8000-000000000006','72930000-0000-4000-8000-000000000013','72920000-0000-4000-8000-000000000002',1000,'KES','mpesa','mpesa','PROCESSING','monthly','RECONCILIATION_REQUIRED: verified legacy receipt');
 BEGIN
  INSERT INTO public.payments(org_id,plan_id,amount,currency,provider,payment_method,status,billing_cycle,paystack_reference) VALUES ('72930000-0000-4000-8000-000000000013','72920000-0000-4000-8000-000000000002',1000,'KES','paystack','card','PENDING','monthly','fixture-blocked-new-payment');
  RAISE EXCEPTION 'new collection permitted during M-Pesa reconciliation';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 r:=public.activate_paystack_subscription('72930000-0000-4000-8000-000000000008','72920000-0000-4000-8000-000000000002','monthly','72950000-0000-4000-8000-000000000001','fixture-plan-eligible');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'eligible paid confirmation failed: %',r; END IF;
 SELECT paid_through_at INTO before_end FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000008';
 r:=public.activate_paystack_subscription('72930000-0000-4000-8000-000000000008','72920000-0000-4000-8000-000000000002','monthly','72950000-0000-4000-8000-000000000001','fixture-plan-eligible');
 IF r->'already_processed' IS DISTINCT FROM 'true'::jsonb OR (SELECT paid_through_at FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000008') IS DISTINCT FROM before_end THEN RAISE EXCEPTION 'duplicate payment changed entitlement'; END IF;
 UPDATE public.payments SET status='FAILED',failure_reason='PAYSTACK_CONFIRMED_TERMINAL: abandoned' WHERE id='72950000-0000-4000-8000-000000000002';
 UPDATE public.platform_payment_provider_settings SET paystack_enabled=false,mpesa_enabled=true WHERE id;
 r:=public.activate_paystack_subscription('72930000-0000-4000-8000-000000000009','72920000-0000-4000-8000-000000000004','monthly','72950000-0000-4000-8000-000000000002','fixture-plan-ineligible');
 IF r->'reconciliation_required' IS DISTINCT FROM 'true'::jsonb OR (SELECT status FROM public.payments WHERE id='72950000-0000-4000-8000-000000000002') IS DISTINCT FROM 'PROCESSING' THEN RAISE EXCEPTION 'late ineligible payment not held: %',r; END IF;
 IF (SELECT status FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000009') IS DISTINCT FROM 'EXPIRED' THEN RAISE EXCEPTION 'late ineligible plan activated'; END IF;
 r:=public.activate_paystack_subscription('72930000-0000-4000-8000-000000000010','72920000-0000-4000-8000-000000000002','monthly','72950000-0000-4000-8000-000000000003','fixture-prepaid-cancelled');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb OR (SELECT paid_through_at FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000010') IS DISTINCT FROM now()+interval '1 day'+interval '1 month' THEN RAISE EXCEPTION 'cancelled prepaid renewal lost paid time: %',r; END IF;
END;
$payment$;
DO $test$
BEGIN
 IF (SELECT count(*) FROM public.org_subscriptions WHERE org_id::text LIKE '72930000-0000-4000-8000-%' AND status='ACTIVE' AND access_restricted_at IS NULL AND paid_through_at > now() AND plan_id='72920000-0000-4000-8000-000000000001') <> 6 THEN RAISE EXCEPTION 'free subscriptions not restored'; END IF;
 IF (SELECT paid_through_at FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000001') IS DISTINCT FROM now()+interval '1 month' THEN RAISE EXCEPTION 'monthly entitlement duration incorrect'; END IF;
 IF (SELECT paid_through_at FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000002') IS DISTINCT FROM now()+interval '1 year' THEN RAISE EXCEPTION 'annual entitlement duration incorrect'; END IF;
 IF (SELECT count(*) FROM public.payments WHERE org_id::text LIKE '72930000-0000-4000-8000-%' AND amount=0 AND status='COMPLETED' AND provider='free') <> 10 THEN RAISE EXCEPTION 'zero-cost payment ledger mismatch'; END IF;
 IF EXISTS (SELECT 1 FROM public.payments WHERE org_id::text LIKE '72930000-0000-4000-8000-%' AND provider='free' AND amount<>0) THEN RAISE EXCEPTION 'unexpected nonzero free payment'; END IF;
 IF has_function_privilege('anon','public.subscription_plan_eligibility(uuid,uuid,text)','EXECUTE') OR has_function_privilege('authenticated','public.subscription_plan_decision(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'eligibility helper grants too broad'; END IF;
 IF has_function_privilege('anon','public.activate_subscription(uuid,uuid,text,text,numeric,text,text)','EXECUTE') THEN RAISE EXCEPTION 'anonymous role has activation access'; END IF;
END;
$test$;
SELECT pass('Eligible plan switching, herd limits, expiry, Paystack confirmation and replay safeguards passed');
SELECT * FROM finish();
ROLLBACK;
