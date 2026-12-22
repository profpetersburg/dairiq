BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $collection$
DECLARE buyer uuid:=gen_random_uuid(); supplier_user uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); supplier_id uuid:=gen_random_uuid(); other_supplier uuid:=gen_random_uuid();
  o uuid:=gen_random_uuid(); legacy uuid:=gen_random_uuid(); payment uuid:=gen_random_uuid(); buyer_claims text; supplier_claims text; other_claims text;
  c text; wrong text; result jsonb; notice_id uuid; before_time timestamptz; after_time timestamptz;
BEGIN
  IF has_table_privilege('authenticated','public.buyer_collection_codes','SELECT')
    OR has_function_privilege('anon','public.get_my_collection_code(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.resolve_collection_code_notification(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.create_buyer_collection_code(uuid,boolean)','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe collection code privilege'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(buyer,buyer||'@example.invalid',now()),(supplier_user,supplier_user||'@example.invalid',now()),(other_user,other_user||'@example.invalid',now());
  INSERT INTO public.suppliers(id,user_id,legal_name,status,physical_address) VALUES(supplier_id,supplier_user,'QA collection supplier','APPROVED','Synthetic pickup'),(other_supplier,other_user,'QA unrelated supplier','APPROVED','Synthetic pickup');
  buyer_claims:=jsonb_build_object('role','authenticated','sub',buyer::text)::text;
  supplier_claims:=jsonb_build_object('role','authenticated','sub',supplier_user::text)::text;
  other_claims:=jsonb_build_object('role','authenticated','sub',other_user::text)::text;
  PERFORM set_config('request.jwt.claims',buyer_claims,true);
  INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,status,fulfilment_method,subtotal,total_amount,supplier_payable)
  VALUES(o,'QA-'||o,buyer,supplier_id,'PREPARING','COLLECTION',1400,1400,1400),(legacy,'QA-'||legacy,buyer,supplier_id,'DISPATCHED','COLLECTION',100,100,100);
  INSERT INTO public.marketplace_payments(id,order_id,buyer_user_id,supplier_id,amount,currency,method,status,provider)
  VALUES(payment,o,buyer,supplier_id,1400,'KES','CARD','SUCCEEDED','paystack');
  UPDATE public.marketplace_orders SET payment_id=payment WHERE id=o;
  UPDATE public.delivery_code_notification_settings SET email_enabled=true,sms_enabled=true WHERE id;
  IF public.get_my_collection_code(o) IS NOT NULL THEN RAISE EXCEPTION 'Code before ready'; END IF;
  PERFORM set_config('request.jwt.claims',supplier_claims,true);
  PERFORM public.transition_order_status(o,'DISPATCHED',NULL);
  BEGIN PERFORM public.get_my_collection_code(o); RAISE EXCEPTION 'Supplier read buyer code';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.transition_order_status(o,'OUT_FOR_DELIVERY',NULL); RAISE EXCEPTION 'Collection bypassed via driver dispatch';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN UPDATE public.marketplace_orders SET status='DELIVERED' WHERE id=o; RAISE EXCEPTION 'Direct delivery bypass accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',buyer_claims,true);
  c:=public.get_my_collection_code(o);
  IF c IS NULL OR c !~ '^[0-9]{6}$' OR public.get_my_collection_code(o)<>c THEN RAISE EXCEPTION 'Buyer code not persistent'; END IF;
  SELECT id INTO notice_id FROM public.marketplace_notifications WHERE order_id=o AND event_type='COLLECTION_BUYER_CODE' AND channel='EMAIL';
  IF notice_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.marketplace_notifications WHERE id=notice_id AND body NOT LIKE '%'||c||'%' AND recipient_user_id=buyer) THEN RAISE EXCEPTION 'Secure buyer email not queued'; END IF;
  IF coalesce(public.resolve_collection_code_notification(notice_id),'') NOT LIKE '%'||c||'%' THEN RAISE EXCEPTION 'Worker could not resolve active code'; END IF;
  UPDATE public.delivery_code_notification_settings SET email_enabled=false WHERE id;
  IF public.resolve_collection_code_notification(notice_id) IS NOT NULL THEN RAISE EXCEPTION 'Disabled channel resolved code'; END IF;
  UPDATE public.delivery_code_notification_settings SET email_enabled=true WHERE id;
  PERFORM set_config('request.jwt.claims',other_claims,true);
  BEGIN PERFORM public.verify_buyer_collection_code(o,c); RAISE EXCEPTION 'Wrong supplier accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.get_my_collection_code(o); RAISE EXCEPTION 'Unrelated user read code'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',supplier_claims,true);
  wrong:=CASE WHEN c='000000' THEN '111111' ELSE '000000' END;
  FOR i IN 1..4 LOOP
    result:=public.verify_buyer_collection_code(o,wrong);
    IF result->>'error'<>'INVALID_CODE' THEN RAISE EXCEPTION 'Wrong code accepted'; END IF;
  END LOOP;
  result:=public.verify_buyer_collection_code(o,wrong);
  IF result->>'error'<>'TOO_MANY_ATTEMPTS' THEN RAISE EXCEPTION 'Lockout missing'; END IF;
  result:=public.verify_buyer_collection_code(o,c);
  IF result->>'error'<>'TOO_MANY_ATTEMPTS' THEN RAISE EXCEPTION 'Lockout bypass'; END IF;
  UPDATE public.buyer_collection_codes SET locked_until=now()-interval '1 second' WHERE order_id=o;
  result:=public.verify_buyer_collection_code(o,c);
  IF result->>'status'<>'DELIVERED' OR result->>'ok'<>'true' THEN RAISE EXCEPTION 'Valid code failed: %',result->>'error'; END IF;
  SELECT delivered_at INTO before_time FROM public.marketplace_orders WHERE id=o AND status='DELIVERED' AND buyer_confirmed_at IS NOT NULL AND payment_id=payment;
  IF before_time IS NULL THEN RAISE EXCEPTION 'Order not completed'; END IF;
  result:=public.verify_buyer_collection_code(o,c);
  SELECT delivered_at INTO after_time FROM public.marketplace_orders WHERE id=o;
  IF result->>'already_completed'<>'true' OR before_time<>after_time OR EXISTS(SELECT 1 FROM public.delivery_assignments WHERE order_id=o) THEN RAISE EXCEPTION 'Replay changed completion'; END IF;
  IF EXISTS(SELECT 1 FROM public.buyer_collection_codes WHERE order_id=o AND (code IS NOT NULL OR verified_at IS NULL OR verified_by IS DISTINCT FROM supplier_user)) OR public.resolve_collection_code_notification(notice_id) IS NOT NULL THEN RAISE EXCEPTION 'Consumed code remained usable'; END IF;
  IF (SELECT count(*) FROM public.marketplace_payments WHERE order_id=o AND status='SUCCEEDED')<>1 THEN RAISE EXCEPTION 'Payment count changed'; END IF;
  PERFORM set_config('request.jwt.claims',buyer_claims,true);
  IF public.get_my_collection_code(o) IS NOT NULL THEN RAISE EXCEPTION 'Completed code returned'; END IF;
  c:=public.get_my_collection_code(legacy);
  IF c !~ '^[0-9]{6}$' OR EXISTS(SELECT 1 FROM public.marketplace_notifications WHERE order_id=legacy AND event_type='COLLECTION_BUYER_CODE') THEN RAISE EXCEPTION 'Legacy lazy code / historical notification failure'; END IF;
  PERFORM set_config('request.jwt.claims',supplier_claims,true);
  result:=public.verify_buyer_collection_code(legacy,c);
  IF result->>'error'<>'PAYMENT_NOT_CONFIRMED' THEN RAISE EXCEPTION 'Unpaid order completed'; END IF;
  UPDATE public.marketplace_orders SET status='CANCELLED' WHERE id=legacy;
  IF EXISTS(SELECT 1 FROM public.buyer_collection_codes WHERE order_id=legacy AND (code IS NOT NULL OR revoked_at IS NULL)) THEN RAISE EXCEPTION 'Cancelled code remained active'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
END $collection$;
$assertions$,'buyer collection code: role access, notification, lockout, payment evidence, single completion, historical readiness and invalidation');
SELECT * FROM finish();
ROLLBACK;
