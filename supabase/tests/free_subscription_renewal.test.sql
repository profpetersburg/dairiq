-- Isolated subscription renewal fixtures; all rows are rolled back.
BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(1);
INSERT INTO auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
VALUES
 ('72910000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','renewal-owner@fixture.invalid','',now(),'{}','{}',now(),now()),
 ('72910000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','renewal-outsider@fixture.invalid','',now(),'{}','{}',now(),now());
INSERT INTO public.subscription_plans (id,name,monthly_price,annual_price,currency,is_active)
VALUES
 ('72920000-0000-4000-8000-000000000001','Renewal regression free',0,0,'KES',true),
 ('72920000-0000-4000-8000-000000000002','Renewal regression paid',1000,10000,'KES',true),
 ('72920000-0000-4000-8000-000000000003','Renewal regression other free',0,0,'KES',true);
INSERT INTO public.organisations (id,name,owner_user_id)
SELECT ('72930000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 'Renewal regression fixture '||i, '72910000-0000-4000-8000-000000000001'::uuid
FROM generate_series(1,7) i;
INSERT INTO public.org_memberships (org_id,user_id,role,status)
SELECT id,'72910000-0000-4000-8000-000000000001'::uuid,'ORG_OWNER','ACTIVE'
FROM public.organisations WHERE id::text LIKE '72930000-0000-4000-8000-%'
ON CONFLICT (org_id,user_id) DO NOTHING;
INSERT INTO public.org_subscriptions (org_id,plan_id,status,billing_cycle,paid_through_at,renews_at,access_restricted_at,trial_ends_at,payment_method)
SELECT ('72930000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 CASE WHEN i IN (1,2,6,7) THEN '72920000-0000-4000-8000-000000000001'::uuid ELSE '72920000-0000-4000-8000-000000000002'::uuid END,
 CASE WHEN i=4 THEN 'ACTIVE' WHEN i=6 THEN 'TRIAL' WHEN i=7 THEN 'CANCELLED' ELSE 'EXPIRED' END,
 'monthly',
 CASE WHEN i=4 THEN now()+interval '1 day' ELSE now()-interval '1 day' END,
 CASE WHEN i=4 THEN now()+interval '1 day' ELSE now()-interval '1 day' END,
 CASE WHEN i=4 THEN NULL ELSE now()-interval '1 day' END,
 CASE WHEN i=6 THEN now()-interval '1 day' ELSE NULL END,
 CASE WHEN i IN (1,2,6,7) THEN 'free' ELSE 'card' END
FROM generate_series(1,7) i
ON CONFLICT (org_id) DO UPDATE SET plan_id=excluded.plan_id,status=excluded.status,billing_cycle=excluded.billing_cycle,paid_through_at=excluded.paid_through_at,renews_at=excluded.renews_at,access_restricted_at=excluded.access_restricted_at,trial_ends_at=excluded.trial_ends_at,payment_method=excluded.payment_method;
UPDATE public.org_subscriptions SET pending_plan_id='72920000-0000-4000-8000-000000000001',pending_billing_cycle='monthly',pending_change_requested_at=now()-interval '2 days' WHERE org_id IN ('72930000-0000-4000-8000-000000000004','72930000-0000-4000-8000-000000000005');

INSERT INTO public.farms (id,name,location,user_id,org_id,timezone)
VALUES ('72940000-0000-4000-8000-000000000001','Renewal regression farm','Eldoret','72910000-0000-4000-8000-000000000001','72930000-0000-4000-8000-000000000001','Africa/Nairobi');
INSERT INTO public.farm_memberships (farm_id,user_id,role,status)
VALUES ('72940000-0000-4000-8000-000000000001','72910000-0000-4000-8000-000000000001','FARM_OWNER','ACTIVE')
ON CONFLICT (farm_id,user_id) DO NOTHING;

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
 IF r->'success' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'expired paid downgrade permitted: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000003',paid_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'direct paid activation permitted: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000004',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'early scheduled paid downgrade permitted: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000005',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'due scheduled free downgrade rejected: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000006',other_free,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'unscheduled different free tier permitted after expiry: %',r; END IF;
 r := public.activate_subscription('72930000-0000-4000-8000-000000000006',free_id,'monthly','free',0,'KES');
 IF r->'success' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'expired Starter trial renewal failed: %',r; END IF;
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
DO $test$
BEGIN
 IF (SELECT count(*) FROM public.org_subscriptions WHERE org_id::text LIKE '72930000-0000-4000-8000-%' AND status='ACTIVE' AND access_restricted_at IS NULL AND paid_through_at > now() AND plan_id='72920000-0000-4000-8000-000000000001') <> 5 THEN RAISE EXCEPTION 'free subscriptions not restored'; END IF;
 IF (SELECT paid_through_at FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000001') IS DISTINCT FROM now()+interval '1 month' THEN RAISE EXCEPTION 'monthly entitlement duration incorrect'; END IF;
 IF (SELECT paid_through_at FROM public.org_subscriptions WHERE org_id='72930000-0000-4000-8000-000000000002') IS DISTINCT FROM now()+interval '1 year' THEN RAISE EXCEPTION 'annual entitlement duration incorrect'; END IF;
 IF (SELECT count(*) FROM public.payments WHERE org_id::text LIKE '72930000-0000-4000-8000-%' AND amount=0 AND status='COMPLETED' AND provider='free') <> 5 THEN RAISE EXCEPTION 'zero-cost payment ledger mismatch'; END IF;
 IF EXISTS (SELECT 1 FROM public.payments WHERE org_id::text LIKE '72930000-0000-4000-8000-%' AND (amount<>0 OR provider IS DISTINCT FROM 'free')) THEN RAISE EXCEPTION 'unexpected external payment'; END IF;
 IF has_function_privilege('anon','public.activate_subscription(uuid,uuid,text,text,numeric,text,text)','EXECUTE') THEN RAISE EXCEPTION 'anonymous role has activation access'; END IF;
END;
$test$;
SELECT pass('Starter renewal and paid-tier safeguards passed');
SELECT * FROM finish();
ROLLBACK;
