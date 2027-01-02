-- Perpetual Starter regression: isolated users/orgs; never emit an external email or commit test rows.
BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
INSERT INTO auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
VALUES
 ('73110000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','starter-lifecycle-owner@fixture.invalid','',now(),'{}','{}',now(),now()),
 ('73110000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','starter-lifecycle-outsider@fixture.invalid','',now(),'{}','{}',now(),now());

-- Use the real configured Starter in live staging; CI replay may start without
-- a configured plan, so ensure a deterministic test plan only within rollback.
INSERT INTO public.subscription_plans(id,name,monthly_price,annual_price,currency,is_active,entitlements)
SELECT '73120000-0000-4000-8000-000000000001','Starter',0,0,'KES',true,
 '{"max_animals":{"enabled":true,"limit":10}}'::jsonb
WHERE NOT EXISTS(SELECT 1 FROM public.subscription_plans WHERE name='Starter');
UPDATE public.subscription_plans SET monthly_price=0,annual_price=0,is_active=true,
  entitlements='{"max_animals":{"enabled":true,"limit":10}}'::jsonb WHERE name='Starter';
INSERT INTO public.subscription_plans(id,name,monthly_price,annual_price,currency,is_active,entitlements)
VALUES ('73120000-0000-4000-8000-000000000002','Starter lifecycle fixture paid',1000,10000,'KES',true,'{"max_animals":{"enabled":true,"limit":50}}');

INSERT INTO public.organisations(id,name,owner_user_id)
SELECT ('73130000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
'Starter lifecycle fixture '||i,'73110000-0000-4000-8000-000000000001'::uuid
FROM generate_series(1,10) i;

INSERT INTO public.org_memberships(org_id,user_id,role,status)
SELECT id,'73110000-0000-4000-8000-000000000001','ORG_OWNER','ACTIVE'
FROM public.organisations WHERE id::text LIKE '73130000-0000-4000-8000-%'
ON CONFLICT(org_id,user_id) DO NOTHING;

INSERT INTO public.farms(id,name,location,user_id,org_id,timezone)
SELECT ('73140000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'Starter lifecycle farm '||i,
'Eldoret','73110000-0000-4000-8000-000000000001',
('73130000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'Africa/Nairobi'
FROM generate_series(1,10) i;
INSERT INTO public.farm_memberships(farm_id,user_id,role,status)
SELECT id,'73110000-0000-4000-8000-000000000001','FARM_OWNER','ACTIVE'
FROM public.farms WHERE id::text LIKE '73140000-0000-4000-8000-%'
ON CONFLICT(farm_id,user_id) DO NOTHING;

DO $test$
DECLARE v_starter uuid;
BEGIN
 SELECT id INTO v_starter FROM subscription_plans WHERE name='Starter' ORDER BY id LIMIT 1;
 IF NOT EXISTS(SELECT 1 FROM org_subscriptions WHERE org_id='73130000-0000-4000-8000-000000000001'
  AND plan_id=v_starter AND status='ACTIVE' AND payment_method='free'
  AND trial_ends_at IS NULL AND renews_at IS NULL AND paid_through_at IS NULL) THEN
   RAISE EXCEPTION 'new eligible organisation did not receive ongoing free Starter'; END IF;
 IF EXISTS(SELECT 1 FROM payments WHERE org_id='73130000-0000-4000-8000-000000000001')
 THEN RAISE EXCEPTION 'new free Starter created a payment'; END IF;
END $test$;

-- Temporarily use a paid allowance to seed an over-limit legacy herd, then
-- reconstruct the exact historical Starter subscription state.
UPDATE org_subscriptions SET plan_id='73120000-0000-4000-8000-000000000002',
 status='ACTIVE',payment_method='card',paid_through_at=now()+interval '10 days',renews_at=now()+interval '10 days'
 WHERE org_id IN ('73130000-0000-4000-8000-000000000005','73130000-0000-4000-8000-000000000009');
INSERT INTO public.animals(farm_id,tag,status)
SELECT '73140000-0000-4000-8000-000000000005','starter-over-'||i,'Lactating' FROM generate_series(1,11) i;
INSERT INTO public.animals(farm_id,tag,status)
SELECT '73140000-0000-4000-8000-000000000009','starter-over-active-'||i,'Lactating' FROM generate_series(1,11) i;
INSERT INTO public.animals(farm_id,tag,status)
SELECT '73140000-0000-4000-8000-000000000002','starter-eligible-'||i,'Lactating' FROM generate_series(1,10) i;
INSERT INTO public.animals(farm_id,tag,status)
VALUES ('73140000-0000-4000-8000-000000000002','starter-sold','Sold');

UPDATE org_subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE name='Starter' ORDER BY id LIMIT 1),
 status='TRIAL',payment_method=NULL,trial_started_at=now()-interval '10 days',
 trial_ends_at=CASE WHEN org_id='73130000-0000-4000-8000-000000000002' THEN now()+interval '4 days' ELSE now()-interval '1 hour' END,
 paid_through_at=NULL,renews_at=NULL
WHERE org_id IN ('73130000-0000-4000-8000-000000000002','73130000-0000-4000-8000-000000000005');
UPDATE org_subscriptions SET status='EXPIRED',payment_method=NULL,trial_started_at=now()-interval '20 days',
 trial_ends_at=now()-interval '6 days',access_restricted_at=now()-interval '6 days'
WHERE org_id='73130000-0000-4000-8000-000000000003';
UPDATE org_subscriptions SET status='ACTIVE',payment_method='free',paid_through_at=now()+interval '2 days',
 renews_at=now()+interval '2 days'
WHERE org_id='73130000-0000-4000-8000-000000000004';
UPDATE org_subscriptions SET plan_id='73120000-0000-4000-8000-000000000002',
 status='ACTIVE',payment_method='card',paid_through_at=now()+interval '4 days',
 renews_at=now()+interval '4 days',pending_plan_id=(SELECT id FROM subscription_plans WHERE name='Starter' ORDER BY id LIMIT 1),
 pending_billing_cycle='monthly',pending_change_requested_at=now()
WHERE org_id='73130000-0000-4000-8000-000000000006';
UPDATE org_subscriptions SET status='CANCELLED',payment_method='free',cancelled_at=now()-interval '1 day',
 paid_through_at=now()-interval '1 hour',renews_at=now()-interval '1 hour'
WHERE org_id='73130000-0000-4000-8000-000000000007';
UPDATE org_subscriptions SET plan_id='73120000-0000-4000-8000-000000000002',
 status='ACTIVE',payment_method='card',paid_through_at=now()-interval '1 hour',renews_at=now()-interval '1 hour'
WHERE org_id='73130000-0000-4000-8000-000000000008';
UPDATE org_subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE name='Starter' ORDER BY id LIMIT 1),
 status='ACTIVE',payment_method='free',paid_through_at=now()+interval '20 days',renews_at=now()+interval '20 days'
WHERE org_id='73130000-0000-4000-8000-000000000009';
UPDATE org_subscriptions SET status='ACTIVE',payment_method='free',paid_through_at=now()-interval '1 hour',
 renews_at=now()-interval '1 hour'
WHERE org_id='73130000-0000-4000-8000-000000000010';
INSERT INTO public.payments(id,org_id,plan_id,amount,currency,provider,payment_method,status,billing_cycle,paystack_reference)
VALUES('73150000-0000-4000-8000-000000000001','73130000-0000-4000-8000-000000000004',
'73120000-0000-4000-8000-000000000002',1000,'KES','paystack','card','PENDING','monthly','starter-lifecycle-fixture-pending');

INSERT INTO public.subscription_notifications(org_id,user_id,event_type,channel,subject,body,dedupe_key,status)
VALUES ('73130000-0000-4000-8000-000000000002','73110000-0000-4000-8000-000000000001','trial_expiring_7d','EMAIL','Legacy fixture','Legacy fixture','starter-fixture-pending','PENDING'),
 ('73130000-0000-4000-8000-000000000002','73110000-0000-4000-8000-000000000001','trial_expiring_7d','EMAIL','Legacy history','Legacy history','starter-fixture-sent','SENT');
UPDATE public.site_settings SET subscription_grace_period_days=0 WHERE id=1;

SELECT set_config('request.jwt.claim.sub','73110000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $test$
DECLARE r jsonb; v_starter uuid;
BEGIN
 SELECT id INTO v_starter FROM subscription_plans WHERE name='Starter' ORDER BY id LIMIT 1;
 r := check_subscription_entitlement('73130000-0000-4000-8000-000000000003');
 IF r->>'has_access' IS DISTINCT FROM 'true' OR r->>'status' IS DISTINCT FROM 'ACTIVE' OR r->>'perpetual_starter' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'eligible expired trial remains locked before lifecycle: %',r; END IF;
 r := get_org_subscription_entitlements('73130000-0000-4000-8000-000000000004');
 IF r->>'has_access' IS DISTINCT FROM 'true' OR r->>'perpetual_starter' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'free access interrupted by unresolved paid checkout: %',r; END IF;
 r := check_subscription_entitlement('73130000-0000-4000-8000-000000000009');
 IF r->>'has_access' IS DISTINCT FROM 'false' OR r->>'starter_eligibility_required' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'over-limit Starter wrongly entitled: %',r; END IF;
 r := activate_subscription('73130000-0000-4000-8000-000000000001',v_starter,'annual','free',0,'KES');
 IF r->>'success' IS DISTINCT FROM 'true' OR r->>'already_processed' IS DISTINCT FROM 'true' OR r->'paid_through_at' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'perpetual Starter repeat was not idempotent: %',r; END IF;
 r := activate_subscription('73130000-0000-4000-8000-000000000004',v_starter,'monthly','free',0,'KES');
 IF r->>'success' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'unresolved checkout overwritten: %',r; END IF;
 r := activate_subscription('73130000-0000-4000-8000-000000000006',v_starter,'monthly','free',0,'KES');
 IF r->>'success' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'prepaid paid subscription silently downgraded: %',r; END IF;
 IF has_function_privilege('authenticated','public.is_eligible_perpetual_starter(uuid,uuid)','EXECUTE')
   OR has_function_privilege('anon','public.is_eligible_perpetual_starter(uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'private eligibility exposed'; END IF;
END $test$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','73110000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $test$
BEGIN
 IF check_subscription_entitlement('73130000-0000-4000-8000-000000000001')->>'status' IS DISTINCT FROM 'UNAUTHORIZED'
 THEN RAISE EXCEPTION 'cross-org entitlement exposed'; END IF;
END $test$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);

SELECT public.expire_trials();
DO $test$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM org_subscriptions WHERE org_id='73130000-0000-4000-8000-000000000008' AND status='ACTIVE')
 OR EXISTS(SELECT 1 FROM subscription_notifications WHERE org_id IN ('73130000-0000-4000-8000-000000000006','73130000-0000-4000-8000-000000000008'))
 THEN RAISE EXCEPTION 'legacy trial-only job processed paid lifecycle'; END IF;
END $test$;
SELECT public.process_subscription_lifecycle();
SELECT public.process_subscription_lifecycle();
DO $test$
BEGIN
 IF EXISTS(SELECT 1 FROM org_subscriptions WHERE org_id IN
 ('73130000-0000-4000-8000-000000000001','73130000-0000-4000-8000-000000000002',
 '73130000-0000-4000-8000-000000000003','73130000-0000-4000-8000-000000000010')
 AND (status<>'ACTIVE' OR payment_method<>'free' OR trial_ends_at IS NOT NULL OR renews_at IS NOT NULL OR paid_through_at IS NOT NULL))
 THEN RAISE EXCEPTION 'eligible legacy Starter did not normalise'; END IF;
 IF NOT EXISTS(SELECT 1 FROM org_subscriptions WHERE org_id='73130000-0000-4000-8000-000000000004' AND paid_through_at>now())
 THEN RAISE EXCEPTION 'unresolved payment subscription modified'; END IF;
 IF NOT EXISTS(SELECT 1 FROM payments WHERE id='73150000-0000-4000-8000-000000000001' AND status='PENDING')
 THEN RAISE EXCEPTION 'unresolved payment state changed'; END IF;
 IF EXISTS(SELECT 1 FROM payments WHERE org_id IN ('73130000-0000-4000-8000-000000000001','73130000-0000-4000-8000-000000000002','73130000-0000-4000-8000-000000000003','73130000-0000-4000-8000-000000000010'))
 THEN RAISE EXCEPTION 'hourly activation generated fake payments'; END IF;
 IF NOT EXISTS(SELECT 1 FROM org_subscriptions WHERE org_id='73130000-0000-4000-8000-000000000006' AND plan_id='73120000-0000-4000-8000-000000000002' AND status='ACTIVE' AND pending_plan_id IS NOT NULL AND paid_through_at>now())
 THEN RAISE EXCEPTION 'paid subscription or scheduled downgrade changed'; END IF;
 IF EXISTS(SELECT 1 FROM org_subscriptions WHERE org_id IN ('73130000-0000-4000-8000-000000000005','73130000-0000-4000-8000-000000000007','73130000-0000-4000-8000-000000000008') AND status<>'EXPIRED')
 THEN RAISE EXCEPTION 'ineligible trial, cancelled Starter or paid expiry did not expire'; END IF;
 IF (SELECT count(*) FROM subscription_notifications WHERE org_id='73130000-0000-4000-8000-000000000005' AND event_type='trial_expired')<>2
 THEN RAISE EXCEPTION 'ineligible trial expiry notice missing/duplicated'; END IF;
 IF (SELECT count(*) FROM subscription_notifications WHERE org_id='73130000-0000-4000-8000-000000000006' AND event_type='subscription_expiring_7d')<>2
 THEN RAISE EXCEPTION 'paid renewal notice missing/duplicated'; END IF;
 IF (SELECT count(*) FROM subscription_notifications WHERE org_id='73130000-0000-4000-8000-000000000008' AND event_type='access_restricted')<>2
 THEN RAISE EXCEPTION 'paid expiry notice missing/duplicated'; END IF;
 IF (SELECT status FROM subscription_notifications WHERE dedupe_key='starter-fixture-pending') IS DISTINCT FROM 'SKIPPED' OR
    (SELECT status FROM subscription_notifications WHERE dedupe_key='starter-fixture-sent') IS DISTINCT FROM 'SENT'
 THEN RAISE EXCEPTION 'stale queue not skipped or sent history changed'; END IF;
 IF EXISTS(SELECT 1 FROM subscription_notifications WHERE org_id IN
 ('73130000-0000-4000-8000-000000000001','73130000-0000-4000-8000-000000000002','73130000-0000-4000-8000-000000000003','73130000-0000-4000-8000-000000000004','73130000-0000-4000-8000-000000000009','73130000-0000-4000-8000-000000000010')
 AND status='PENDING')
 THEN RAISE EXCEPTION 'unnecessary free Starter reminder generated'; END IF;
END $test$;

SELECT pass('ongoing Starter, legacy conversion, over-limit access, payment safety, reminders and role scoping');
SELECT * FROM finish();
ROLLBACK;
