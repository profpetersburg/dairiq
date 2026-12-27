BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
DO $$
DECLARE
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); sc uuid:=gen_random_uuid();
 o uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r jsonb; i integer;
BEGIN
 INSERT INTO auth.users(id,email,aud,role,email_confirmed_at,raw_user_meta_data,raw_app_meta_data,created_at,updated_at)
 VALUES(a,'ai-owner-'||a||'@example.invalid','authenticated','authenticated',now(),'{}','{}',now(),now()),
 (b,'ai-staff-'||b||'@example.invalid','authenticated','authenticated',now(),'{}','{}',now(),now()),
 (c,'ai-outsider-'||c||'@example.invalid','authenticated','authenticated',now(),'{}','{}',now(),now());
 INSERT INTO auth.sessions(id,user_id,created_at,updated_at,aal) VALUES(sa,a,now(),now(),'aal1'),(sb,b,now(),now(),'aal1'),(sc,c,now(),now(),'aal1');
 INSERT INTO public.subscription_plans(id,name,entitlements) VALUES(p,'AI fixture', '{"ai_assistant":{"enabled":true,"limit":20,"period":"MONTH"}}');
 INSERT INTO public.organisations(id,name,owner_user_id) VALUES(o,'AI fixture',a);
 INSERT INTO public.farms(id,name,user_id,org_id) VALUES(f,'AI fixture',a,o);
 INSERT INTO public.org_subscriptions(org_id,plan_id,status,paid_through_at) VALUES(o,p,'ACTIVE',now()+interval '1 day')
 ON CONFLICT(org_id) DO UPDATE SET plan_id=excluded.plan_id,status=excluded.status,paid_through_at=excluded.paid_through_at;
 INSERT INTO public.farm_memberships(farm_id,user_id,role,status) VALUES(f,b,'STAFF','ACTIVE') ON CONFLICT(farm_id,user_id) DO UPDATE SET role='STAFF',status='ACTIVE';
 IF has_function_privilege('anon','public.reserve_farmer_assistant_request(uuid)','EXECUTE') THEN RAISE EXCEPTION 'anonymous grant'; END IF;
 IF has_table_privilege('authenticated','farmer_assistant.request_window','SELECT') OR has_table_privilege('authenticated','farmer_assistant.request_window','INSERT') THEN RAISE EXCEPTION 'rate window is exposed'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',c,'session_id',sc)::text,true);
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 r:=public.reserve_farmer_assistant_request(f); IF r->>'reason' IS DISTINCT FROM 'farm_access_required' THEN RAISE EXCEPTION 'cross-farm access: %',r; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b,'session_id',sb,'is_anonymous',true)::text,true);
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 r:=public.reserve_farmer_assistant_request(f); IF r->>'reason' IS DISTINCT FROM 'authentication_required' THEN RAISE EXCEPTION 'anonymous user allowed: %',r; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b,'session_id',sa)::text,true);
 r:=public.reserve_farmer_assistant_request(f); IF r->>'reason' IS DISTINCT FROM 'authentication_required' THEN RAISE EXCEPTION 'wrong session allowed: %',r; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b,'session_id',sb)::text,true);
 r:=public.reserve_farmer_assistant_request(f); IF r->>'allowed' IS DISTINCT FROM 'true' OR r->>'finance_allowed' IS DISTINCT FROM 'false' OR r->>'draft_allowed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'staff permissions incorrect: %',r; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',sa)::text,true);
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 FOR i IN 1..8 LOOP
  r:=public.reserve_farmer_assistant_request(f); IF r->>'allowed' IS DISTINCT FROM 'true' OR r->>'finance_allowed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'owner request failed: %',r; END IF;
 END LOOP;
 r:=public.reserve_farmer_assistant_request(f); IF r->>'reason' IS DISTINCT FROM 'rate_limit' THEN RAISE EXCEPTION 'rate limit bypassed: %',r; END IF;
 IF (SELECT usage_count FROM public.org_entitlement_usage WHERE org_id=o AND entitlement_key='ai_assistant')<>9 THEN RAISE EXCEPTION 'invalid usage charge'; END IF;
 UPDATE public.subscription_plans SET entitlements='{"ai_assistant":{"enabled":true,"limit":9,"period":"MONTH"}}' WHERE id=p;
 UPDATE farmer_assistant.request_window SET window_start=window_start-interval '1 minute' WHERE user_id=a;
 r:=public.reserve_farmer_assistant_request(f); IF r->>'reason' IS DISTINCT FROM 'plan_limit' THEN RAISE EXCEPTION 'plan limit bypassed: %',r; END IF;
 UPDATE public.org_subscriptions SET paid_through_at=now()-interval '1 day' WHERE org_id=o;
 r:=public.reserve_farmer_assistant_request(f); IF r->>'reason' IS DISTINCT FROM 'subscription_required' THEN RAISE EXCEPTION 'expired plan allowed: %',r; END IF;
 UPDATE public.farm_memberships SET status='INACTIVE' WHERE farm_id=f AND user_id=b;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b,'session_id',sb)::text,true);PERFORM set_config('request.jwt.claim.sub',b::text,true);
 r:=public.reserve_farmer_assistant_request(f); IF r->>'reason' IS DISTINCT FROM 'farm_access_required' THEN RAISE EXCEPTION 'revoked member allowed: %',r; END IF;
 DELETE FROM auth.sessions WHERE id=sb;
 r:=public.reserve_farmer_assistant_request(f); IF r->>'reason' IS DISTINCT FROM 'authentication_required' THEN RAISE EXCEPTION 'revoked session allowed: %',r; END IF;
END $$;
SELECT pass('Farm membership, finance permissions, anonymous/cross-farm rejection, atomic allowance and throttling');
SELECT * FROM finish();
ROLLBACK;
