-- All fixtures are synthetic, inside a rolled-back transaction. No provider calls.
BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(12);
SELECT has_function('public','verify_buyer_delivery_code',ARRAY['uuid','text']);
SELECT has_function('public','get_my_active_delivery_codes',ARRAY[]::text[]);
SELECT ok(NOT has_table_privilege('authenticated','public.delivery_confirmation_codes','SELECT'),'drivers and other clients cannot read challenge storage');
SELECT ok(NOT has_function_privilege('authenticated','public.submit_delivery_proof(uuid,text,text,text,text,text,text,text,double precision,double precision)','EXECUTE'),'legacy proof RPC retired');
SELECT ok(NOT has_function_privilege('authenticated','public.resolve_delivery_code_notification(uuid)','EXECUTE'),'only worker can resolve queued code');
SELECT ok(NOT has_function_privilege('anon','public.get_my_active_delivery_codes()','EXECUTE'),'signed out users cannot fetch codes');
SELECT ok(NOT has_function_privilege('anon','public.verify_buyer_delivery_code(uuid,text)','EXECUTE'),'signed out users cannot verify codes');
SELECT has_function('public','get_my_delivery_code_notifications',ARRAY[]::text[]);
SELECT has_function('public','mark_my_delivery_code_notification_read',ARRAY['uuid']);
SELECT ok(NOT has_table_privilege('authenticated','public.buyer_delivery_code_notifications','SELECT'),'notification storage is not directly readable by clients');
SELECT ok(NOT has_function_privilege('anon','public.get_my_delivery_code_notifications()','EXECUTE') AND NOT has_function_privilege('anon','public.mark_my_delivery_code_notification_read(uuid)','EXECUTE'),'signed out users cannot read or mark delivery alerts');
SELECT lives_ok($test$
DO $fixture$
DECLARE
  buyer uuid:=gen_random_uuid(); other_buyer uuid:=gen_random_uuid(); driver_user uuid:=gen_random_uuid();
  supplier uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid(); oid uuid:=gen_random_uuid(); aid uuid:=gen_random_uuid();
  oid2 uuid:=gen_random_uuid(); aid2 uuid:=gen_random_uuid(); oid3 uuid:=gen_random_uuid();
  code_value text; wrong_code text; challenge_id uuid; email_id uuid; sms_id uuid; result jsonb; n int;
BEGIN
  INSERT INTO auth.users(id,email) VALUES
    (buyer,buyer||'@example.invalid'),(other_buyer,other_buyer||'@example.invalid'),
    (driver_user,driver_user||'@example.invalid'),(supplier,supplier||'@example.invalid');
  INSERT INTO public.suppliers(id,user_id,legal_name,contact_email,physical_address)
    VALUES(supplier,supplier,'Synthetic delivery QA',supplier||'@example.invalid','Synthetic pickup address');
  INSERT INTO public.delivery_drivers(id,user_id,full_name,phone,verification_status,availability)
    VALUES(driver,driver_user,'Synthetic driver','0000000000','VERIFIED','BUSY');
  UPDATE public.delivery_code_notification_settings SET email_enabled=true,sms_enabled=true WHERE id;
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
  INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,status,currency,subtotal,total_amount,commission_amount,supplier_payable,fulfilment_method,delivery_contact_phone)
    VALUES(oid,'DQ-QA-'||oid,buyer,supplier,'DISPATCHED','KES',100,100,10,90,'DELIVERY','0000000000');
  INSERT INTO public.delivery_assignments(id,order_id,supplier_id,driver_id,assigned_by,status,journey_stage,fee_to_driver)
    VALUES(aid,oid,supplier,driver,supplier,'IN_TRANSIT','TO_SUPPLIER',10);

  PERFORM set_config('request.jwt.claim.sub',driver_user::text,true);
  PERFORM public.driver_respond_to_assignment(aid,'ARRIVE',NULL);
  IF EXISTS(SELECT 1 FROM public.delivery_confirmation_codes WHERE assignment_id=aid) OR EXISTS(SELECT 1 FROM public.buyer_delivery_code_notifications WHERE assignment_id=aid) THEN RAISE EXCEPTION 'Code or notification generated at supplier arrival'; END IF;
  PERFORM public.driver_respond_to_assignment(aid,'PICKUP',NULL);
  IF EXISTS(SELECT 1 FROM public.delivery_confirmation_codes WHERE assignment_id=aid) THEN RAISE EXCEPTION 'Code generated at pickup'; END IF;
  PERFORM public.driver_respond_to_assignment(aid,'ARRIVE',NULL);
  SELECT id,code INTO challenge_id,code_value FROM public.delivery_confirmation_codes WHERE assignment_id=aid;
  IF code_value IS NULL OR code_value !~ '^[0-9]{6}$' THEN RAISE EXCEPTION 'No valid code generated at buyer arrival'; END IF;
  IF EXISTS(SELECT 1 FROM public.get_my_active_delivery_codes()) THEN RAISE EXCEPTION 'Driver can see buyer code'; END IF;
  IF EXISTS(SELECT 1 FROM public.get_my_delivery_code_notifications()) OR public.mark_my_delivery_code_notification_read(challenge_id) THEN RAISE EXCEPTION 'Driver can see or read buyer notification'; END IF;
  IF (SELECT count(*) FROM public.buyer_delivery_code_notifications WHERE assignment_id=aid AND id=challenge_id)<>1 THEN RAISE EXCEPTION 'Arrival notification missing or duplicated'; END IF;
  BEGIN
    PERFORM public.driver_respond_to_assignment(aid,'COMPLETE',NULL);
    RAISE EXCEPTION 'Unverified completion accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  SELECT id INTO email_id FROM public.marketplace_notifications WHERE event_type='DELIVERY_BUYER_CODE' AND entity_id=challenge_id AND channel='EMAIL';
  SELECT id INTO sms_id FROM public.marketplace_notifications WHERE event_type='DELIVERY_BUYER_CODE' AND entity_id=challenge_id AND channel='SMS';
  IF email_id IS NULL OR sms_id IS NULL THEN RAISE EXCEPTION 'Both channels were not queued'; END IF;
  IF EXISTS(SELECT 1 FROM public.marketplace_notifications WHERE entity_id=challenge_id AND body LIKE '%'||code_value||'%') THEN RAISE EXCEPTION 'Secret leaked into notification log'; END IF;
  IF position(code_value in coalesce(public.resolve_delivery_code_notification(email_id),''))=0 OR position(code_value in coalesce(public.resolve_delivery_code_notification(sms_id),''))=0 THEN
    RAISE EXCEPTION 'Worker cannot resolve code';
  END IF;
  UPDATE public.delivery_code_notification_settings SET sms_enabled=false WHERE id;
  IF public.resolve_delivery_code_notification(sms_id) IS NOT NULL OR public.resolve_delivery_code_notification(email_id) IS NULL THEN RAISE EXCEPTION 'Channel switches not independent'; END IF;

  PERFORM set_config('request.jwt.claim.sub',other_buyer::text,true);
  IF EXISTS(SELECT 1 FROM public.get_my_active_delivery_codes()) THEN RAISE EXCEPTION 'Other buyer can see code'; END IF;
  IF EXISTS(SELECT 1 FROM public.get_my_delivery_code_notifications()) OR public.mark_my_delivery_code_notification_read(challenge_id) THEN RAISE EXCEPTION 'Other buyer can see or mark delivery notification'; END IF;
  BEGIN
    PERFORM public.verify_buyer_delivery_code(aid,code_value);
    RAISE EXCEPTION 'Unassigned user could complete';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
  IF (SELECT code FROM public.get_my_active_delivery_codes() WHERE assignment_id=aid) IS DISTINCT FROM code_value THEN RAISE EXCEPTION 'Buyer cannot see correct code'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.get_my_delivery_code_notifications() WHERE id=challenge_id AND order_id=oid AND status='ACTIVE' AND read_at IS NULL) THEN RAISE EXCEPTION 'Buyer unread delivery alert missing'; END IF;
  IF EXISTS(SELECT 1 FROM public.get_my_delivery_code_notifications() a WHERE to_jsonb(a) ? 'code') THEN RAISE EXCEPTION 'Code leaked into notification list'; END IF;
  IF NOT public.mark_my_delivery_code_notification_read(challenge_id) THEN RAISE EXCEPTION 'Buyer cannot mark delivery alert read'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.get_my_delivery_code_notifications() WHERE id=challenge_id AND read_at IS NOT NULL) THEN RAISE EXCEPTION 'Buyer read state not saved'; END IF;
  PERFORM set_config('request.jwt.claim.sub',supplier::text,true);
  BEGIN
    PERFORM public.transition_order_status(oid,'DELIVERED','Synthetic bypass');
    RAISE EXCEPTION 'Supplier bypassed assigned driver code';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',driver_user::text,true);
  wrong_code:=CASE WHEN code_value='000000' THEN '111111' ELSE '000000' END;
  FOR n IN 1..5 LOOP
    result:=public.verify_buyer_delivery_code(aid,wrong_code);
    IF result->>'ok'<>'false' THEN RAISE EXCEPTION 'Wrong code accepted'; END IF;
  END LOOP;
  result:=public.verify_buyer_delivery_code(aid,code_value);
  IF result->>'error'<>'TOO_MANY_ATTEMPTS' THEN RAISE EXCEPTION 'Lockout bypassed'; END IF;
  IF (SELECT failures FROM public.delivery_confirmation_codes WHERE assignment_id=aid)<>5 THEN RAISE EXCEPTION 'Failures not persisted'; END IF;
  UPDATE public.delivery_confirmation_codes SET locked_until=now()-interval '1 second' WHERE assignment_id=aid;
  result:=public.verify_buyer_delivery_code(aid,code_value);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'Valid code rejected'; END IF;
  IF (SELECT status FROM public.delivery_assignments WHERE id=aid)<>'COMPLETED' OR (SELECT status FROM public.marketplace_orders WHERE id=oid)<>'DELIVERED' THEN RAISE EXCEPTION 'Completion did not update both statuses'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.delivery_proof WHERE assignment_id=aid AND proof_type='OTP') THEN RAISE EXCEPTION 'Missing code-verified proof'; END IF;
  IF EXISTS(SELECT 1 FROM public.delivery_confirmation_codes WHERE assignment_id=aid AND (code IS NOT NULL OR verified_at IS NULL)) THEN RAISE EXCEPTION 'Code not consumed'; END IF;
  IF public.resolve_delivery_code_notification(email_id) IS NOT NULL THEN RAISE EXCEPTION 'Expired code still sendable'; END IF;
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
  IF NOT EXISTS(SELECT 1 FROM public.get_my_delivery_code_notifications() WHERE id=challenge_id AND status='CONFIRMED' AND read_at IS NOT NULL) THEN RAISE EXCEPTION 'Completed notification not retained'; END IF;
  PERFORM set_config('request.jwt.claim.sub',driver_user::text,true);
  PERFORM public.verify_buyer_delivery_code(aid,code_value);
  IF (SELECT completed_deliveries FROM public.delivery_drivers WHERE id=driver)<>1 THEN RAISE EXCEPTION 'Repeated verification counted delivery twice'; END IF;

  -- Both channels disabled leaves in-app code available, and failure invalidates it.
  UPDATE public.delivery_code_notification_settings SET email_enabled=false,sms_enabled=false WHERE id;
  INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,status,currency,subtotal,total_amount,commission_amount,supplier_payable,fulfilment_method)
    VALUES(oid2,'DQ-QA-'||oid2,buyer,supplier,'OUT_FOR_DELIVERY','KES',100,100,10,90,'DELIVERY');
  INSERT INTO public.delivery_assignments(id,order_id,supplier_id,driver_id,assigned_by,status,journey_stage,fee_to_driver)
    VALUES(aid2,oid2,supplier,driver,supplier,'IN_TRANSIT','TO_BUYER',10);
  PERFORM public.driver_respond_to_assignment(aid2,'ARRIVE',NULL);
  IF NOT EXISTS(SELECT 1 FROM public.delivery_confirmation_codes WHERE assignment_id=aid2) THEN RAISE EXCEPTION 'Disabled external channels blocked app code'; END IF;
  IF EXISTS(SELECT 1 FROM public.marketplace_notifications WHERE order_id=oid2 AND event_type='DELIVERY_BUYER_CODE') THEN RAISE EXCEPTION 'Disabled channels queued messages'; END IF;
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
  IF NOT EXISTS(SELECT 1 FROM public.get_my_delivery_code_notifications() WHERE order_id=oid2 AND status='ACTIVE' AND read_at IS NULL) THEN RAISE EXCEPTION 'Disabled external channels blocked in-app bell'; END IF;
  PERFORM set_config('request.jwt.claim.sub',driver_user::text,true);
  PERFORM public.driver_respond_to_assignment(aid2,'FAIL','Synthetic failure');
  IF EXISTS(SELECT 1 FROM public.delivery_confirmation_codes WHERE assignment_id=aid2) THEN RAISE EXCEPTION 'Failed assignment code not revoked'; END IF;
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
  IF NOT EXISTS(SELECT 1 FROM public.get_my_delivery_code_notifications() WHERE order_id=oid2 AND status='UNAVAILABLE') THEN RAISE EXCEPTION 'Failed delivery notification history missing'; END IF;

  -- Collection delivery status transition is unchanged.
  INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,status,currency,subtotal,total_amount,commission_amount,supplier_payable,fulfilment_method)
    VALUES(oid3,'DQ-QA-'||oid3,buyer,supplier,'DISPATCHED','KES',100,100,10,90,'COLLECTION');
  IF EXISTS(SELECT 1 FROM public.delivery_confirmation_codes c JOIN public.delivery_assignments a ON c.assignment_id=a.id WHERE a.order_id=oid3) THEN RAISE EXCEPTION 'Collection triggered delivery code'; END IF;
END $fixture$;
$test$,'arrival, buyer privacy, independent channels, lockout, atomic delivery, retry and failure lifecycle');
SELECT * FROM finish();
ROLLBACK;
