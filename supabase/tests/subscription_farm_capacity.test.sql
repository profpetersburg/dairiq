-- Regression: all fixtures rolled back, no emails or payment activity.
BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
INSERT INTO auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) VALUES
 ('73210000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','farm-cap-owner@fixture.invalid','',now(),'{}','{}',now(),now()),
 ('73210000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','farm-cap-other@fixture.invalid','',now(),'{}','{}',now(),now()),
 ('73210000-0000-4000-8000-000000000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated','farm-cap-new@fixture.invalid','',now(),'{}','{}',now(),now());
INSERT INTO public.subscription_plans(id,name,monthly_price,annual_price,currency,is_active,entitlements) SELECT '73220000-0000-4000-8000-000000000004','Starter',0,0,'KES',true,'{"max_animals":{"enabled":true,"limit":10},"max_farms":{"enabled":true,"limit":1}}'::jsonb WHERE NOT EXISTS(SELECT 1 FROM public.subscription_plans WHERE name='Starter');
INSERT INTO public.subscription_plans(id,name,monthly_price,annual_price,currency,is_active,entitlements) VALUES
 ('73220000-0000-4000-8000-000000000001','Farm limit fixture 1',0,0,'KES',true,'{"max_animals":{"enabled":true,"limit":10},"max_farms":{"enabled":true,"limit":1}}'),
 ('73220000-0000-4000-8000-000000000002','Farm limit fixture 2',100,1000,'KES',true,'{"max_animals":{"enabled":true,"limit":50},"max_farms":{"enabled":true,"limit":2}}'),
 ('73220000-0000-4000-8000-000000000003','Farm limit fixture unlimited',200,2000,'KES',true,'{"max_animals":{"enabled":true,"limit":-1},"max_farms":{"enabled":true,"limit":-1}}');
INSERT INTO public.organisations(id,name,owner_user_id) VALUES
 ('73230000-0000-4000-8000-000000000001','Farm cap fixture','73210000-0000-4000-8000-000000000001'),
 ('73230000-0000-4000-8000-000000000002','Other farm cap fixture','73210000-0000-4000-8000-000000000002');
INSERT INTO public.org_subscriptions(org_id,plan_id,status,billing_cycle,paid_through_at,renews_at,payment_method)
VALUES ('73230000-0000-4000-8000-000000000001','73220000-0000-4000-8000-000000000001','ACTIVE','monthly',now()+interval '1 month',now()+interval '1 month','free')
ON CONFLICT(org_id) DO UPDATE SET plan_id=excluded.plan_id,status='ACTIVE',paid_through_at=excluded.paid_through_at,renews_at=excluded.renews_at,payment_method='free';
SELECT set_config('request.jwt.claim.sub','73210000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.farms(id,name,location,user_id,org_id) VALUES ('73240000-0000-4000-8000-000000000001','First','Eldoret','73210000-0000-4000-8000-000000000001','73230000-0000-4000-8000-000000000001');
DO $$ BEGIN
 IF (public.get_org_farm_capacity('73230000-0000-4000-8000-000000000001')->>'can_add')::boolean THEN RAISE EXCEPTION 'single plan allowed second farm'; END IF;
 BEGIN INSERT INTO public.farms(name,location,user_id) VALUES('Bypass','Eldoret','73210000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'null-org bypass worked'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO public.organisations(name,owner_user_id) VALUES('Bypass org','73210000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'duplicate org allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.farms(name,location,user_id,org_id) VALUES('Cross org','Eldoret','73210000-0000-4000-8000-000000000001','73230000-0000-4000-8000-000000000002'); RAISE EXCEPTION 'cross org insert allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.farms SET org_id='73230000-0000-4000-8000-000000000002' WHERE id='73240000-0000-4000-8000-000000000001'; RAISE EXCEPTION 'farm move allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
UPDATE public.org_subscriptions SET plan_id='73220000-0000-4000-8000-000000000002',payment_method='card' WHERE org_id='73230000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claim.sub','73210000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.farms(id,name,location,user_id,org_id) VALUES ('73240000-0000-4000-8000-000000000002','Second','Eldoret','73210000-0000-4000-8000-000000000001','73230000-0000-4000-8000-000000000001');
DO $$ DECLARE r jsonb; BEGIN
 IF (public.get_org_farm_capacity('73230000-0000-4000-8000-000000000001')->>'can_add')::boolean THEN RAISE EXCEPTION '2-farm maximum failed'; END IF;
 r:=public.subscription_plan_eligibility('73230000-0000-4000-8000-000000000001','73220000-0000-4000-8000-000000000001','monthly'); IF r->>'eligible' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'ineligible downgrade accepted: %',r; END IF;
 BEGIN INSERT INTO public.farms(name,location,user_id,org_id) VALUES('Third','Eldoret','73210000-0000-4000-8000-000000000001','73230000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'third allowed'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
UPDATE public.org_subscriptions SET plan_id='73220000-0000-4000-8000-000000000003' WHERE org_id='73230000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claim.sub','73210000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.farms(id,name,location,user_id,org_id) VALUES ('73240000-0000-4000-8000-000000000003','Third','Eldoret','73210000-0000-4000-8000-000000000001','73230000-0000-4000-8000-000000000001');
DO $$ BEGIN
 IF NOT (public.get_org_farm_capacity('73230000-0000-4000-8000-000000000001')->>'can_add')::boolean THEN RAISE EXCEPTION 'unlimited plan blocked'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
UPDATE public.org_subscriptions SET paid_through_at=now()-interval '1 day',status='EXPIRED' WHERE org_id='73230000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claim.sub','73210000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN INSERT INTO public.farms(name,location,user_id,org_id) VALUES('Expired','Eldoret','73210000-0000-4000-8000-000000000001','73230000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'expired plan allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','73210000-0000-4000-8000-000000000003',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.farms(id,name,location,user_id) VALUES('73240000-0000-4000-8000-000000000004','New farmer first farm','Eldoret','73210000-0000-4000-8000-000000000003');
DO $signup$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.farms WHERE id='73240000-0000-4000-8000-000000000004' AND org_id IS NOT NULL) THEN RAISE EXCEPTION 'signup first farm failed'; END IF;
END $signup$;
RESET ROLE;
SELECT pass('Farm capacity, null organisation bypass, cross organisation, downgrade, unlimited and expiry');
SELECT * FROM finish();
ROLLBACK;
