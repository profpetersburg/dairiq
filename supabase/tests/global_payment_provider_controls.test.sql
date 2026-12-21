BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(9);
SELECT ok((SELECT mpesa_enabled AND paystack_enabled FROM public.platform_payment_provider_settings WHERE id),'both enabled initially');
SELECT ok(NOT has_table_privilege('anon','public.platform_payment_provider_settings','SELECT'),'anon cannot read');
SELECT ok(has_table_privilege('authenticated','public.platform_payment_provider_settings','SELECT'),'signed-in buyers can read');
SELECT ok(NOT has_table_privilege('authenticated','public.platform_payment_provider_settings','UPDATE'),'clients cannot bypass RPC');
SELECT ok(NOT has_function_privilege('anon','public.set_platform_payment_providers(boolean,boolean,integer,text)','EXECUTE'),'no anonymous setter');
SELECT ok(NOT has_function_privilege('authenticated','public.assert_collection_provider_available(text)','EXECUTE'),'guard is private');
SELECT is((SELECT count(*)::int FROM pg_trigger WHERE tgname IN ('trg_payment_provider_new_subscription','trg_payment_provider_new_marketplace','trg_payment_provider_new_veterinary','trg_payment_provider_new_insurance')),4,'all payment reservation guards attached');
CREATE TEMP TABLE provider_fixture(id integer PRIMARY KEY, provider text, status text, method text);
CREATE TRIGGER provider_fixture_guard BEFORE INSERT OR UPDATE OF status,provider ON provider_fixture FOR EACH ROW EXECUTE FUNCTION public.guard_new_collection_provider();
CREATE TEMP TABLE insurance_fixture(id integer PRIMARY KEY,status text,payment_initiated_at timestamptz);
CREATE TRIGGER insurance_fixture_guard BEFORE UPDATE OF status,payment_initiated_at ON insurance_fixture FOR EACH ROW EXECUTE FUNCTION public.guard_new_modela_collection();
SELECT lives_ok($test$
DO $fixture$
DECLARE admin_id uuid:=gen_random_uuid(); buyer_id uuid:=gen_random_uuid(); s public.platform_payment_provider_settings; rev integer;
BEGIN
 INSERT INTO auth.users(id,email) VALUES(admin_id,admin_id||'@example.invalid'),(buyer_id,buyer_id||'@example.invalid');
 INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_id,'SUPER_ADMIN');
 SELECT revision INTO rev FROM public.platform_payment_provider_settings WHERE id;
 PERFORM set_config('request.jwt.claim.sub',buyer_id::text,true);
 BEGIN
  PERFORM public.set_platform_payment_providers(false,true,rev,'Buyer must not change setting');
  RAISE EXCEPTION 'Buyer was allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
 BEGIN
  PERFORM public.set_platform_payment_providers(false,false,rev,'Invalid both disabled');
  RAISE EXCEPTION 'Both off allowed';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO provider_fixture VALUES(1,'mpesa','PENDING','MPESA'),(2,'PAYSTACK','PROCESSING','CARD');
 INSERT INTO insurance_fixture VALUES(1,'QUOTATION_AVAILABLE',NULL),(2,'PAYMENT_INITIATED',now());
 s:=public.set_platform_payment_providers(false,true,rev,'Test Paystack only');
 IF s.mpesa_enabled OR NOT s.paystack_enabled OR s.revision<>rev+1 THEN RAISE EXCEPTION 'Unexpected mode'; END IF;
 BEGIN
  PERFORM public.set_platform_payment_providers(true,false,rev,'Stale administrator');
  RAISE EXCEPTION 'Stale revision accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN
  INSERT INTO provider_fixture VALUES(3,'mpesa','PENDING','MPESA');
  RAISE EXCEPTION 'Disabled direct provider accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  UPDATE insurance_fixture SET status='PAYMENT_INITIATED',payment_initiated_at=now() WHERE id=1;
  RAISE EXCEPTION 'Disabled insurance payment accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE insurance_fixture SET status='PAYMENT_CONFIRMED' WHERE id=2;
 UPDATE provider_fixture SET status='PROCESSING' WHERE id=1;
 UPDATE provider_fixture SET status='SUCCEEDED' WHERE id=1;
 INSERT INTO provider_fixture VALUES(4,'PAYSTACK','PENDING','CARD');
 s:=public.set_platform_payment_providers(true,false,s.revision,'Test M-Pesa only');
 BEGIN
  INSERT INTO provider_fixture VALUES(5,'PAYSTACK','PENDING','CARD');
  RAISE EXCEPTION 'Disabled hosted provider accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  INSERT INTO provider_fixture VALUES(5,NULL,'PENDING','CARD');
  RAISE EXCEPTION 'Disabled legacy card accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE provider_fixture SET status='SUCCEEDED' WHERE id=2;
 UPDATE provider_fixture SET status='FAILED' WHERE id=4;
 BEGIN
  UPDATE provider_fixture SET status='PENDING' WHERE id=4;
  RAISE EXCEPTION 'Disabled retry accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 INSERT INTO provider_fixture VALUES(6,'MPESA','PENDING','MPESA'),(7,NULL,'SUCCEEDED','free');
 UPDATE insurance_fixture SET status='PAYMENT_INITIATED',payment_initiated_at=now() WHERE id=1;
 s:=public.set_platform_payment_providers(true,true,s.revision,'Restore both');
 IF NOT s.mpesa_enabled OR NOT s.paystack_enabled THEN RAISE EXCEPTION 'Could not restore providers'; END IF;
 IF (SELECT count(*) FROM public.platform_audit_log WHERE user_id=admin_id AND action='PAYMENT_PROVIDERS_UPDATED')<>3 THEN RAISE EXCEPTION 'Missing audit'; END IF;
END $fixture$;
$test$,'admin modes, non-admin denial, stale saves, guards, settlement and free plan preservation');
SELECT ok(NOT has_function_privilege('anon','public.marketplace_order_requires_paystack(uuid)','EXECUTE'),'only signed-in buyers may read own route');
SELECT * FROM finish();
ROLLBACK;
