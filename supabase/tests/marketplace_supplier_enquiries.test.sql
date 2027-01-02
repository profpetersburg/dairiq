-- All fixtures are synthetic and rolled back. No orders, payments or actual messages.
BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
DO $$ DECLARE supplier uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); product uuid; org uuid:=gen_random_uuid(); org2 uuid:=gen_random_uuid(); farm uuid:=gen_random_uuid(); farm2 uuid:=gen_random_uuid(); BEGIN
  INSERT INTO auth.users(id,email,email_confirmed_at) SELECT v,v||'@example.invalid',now() FROM unnest(ARRAY[seller,buyer,other_user]) v;
  INSERT INTO public.organisations(id,name,owner_user_id) VALUES(org,'Synthetic enquiry farm',buyer),(org2,'Synthetic unrelated farm',other_user);
  INSERT INTO public.farms(id,name,user_id,org_id,country,currency) VALUES(farm,'Synthetic enquiry farm',buyer,org,'Kenya','KES'),(farm2,'Synthetic unrelated farm',other_user,org2,'Kenya','KES');
  INSERT INTO public.farm_memberships(farm_id,user_id,role,status) VALUES(farm,buyer,'FARM_OWNER','ACTIVE'),(farm2,other_user,'FARM_OWNER','ACTIVE')
  ON CONFLICT(farm_id,user_id) DO UPDATE SET role='FARM_OWNER',status='ACTIVE';
  INSERT INTO public.suppliers(id,user_id,legal_name,physical_address,status) VALUES(supplier,seller,'Synthetic enquiry supplier','Synthetic address','APPROVED');
  INSERT INTO public.supplier_products(supplier_id,name,category,unit,unit_price,stock_on_hand,is_active,is_published,unit_weight_kg)
    VALUES(supplier,'Synthetic enquiry test','Animal Feed','kg',100,0,true,true,1) RETURNING id INTO product;
  PERFORM set_config('enq.buyer',buyer::text,true);PERFORM set_config('enq.seller',seller::text,true);PERFORM set_config('enq.other',other_user::text,true);PERFORM set_config('enq.product',product::text,true);PERFORM set_config('enq.supplier',supplier::text,true);
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',buyer,'role','authenticated')::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$ DECLARE buyer uuid:=current_setting('enq.buyer')::uuid; seller uuid:=current_setting('enq.seller')::uuid; other_user uuid:=current_setting('enq.other')::uuid; product uuid:=current_setting('enq.product')::uuid; c uuid; retry_c uuid; req uuid:=gen_random_uuid(); r uuid; fail boolean; n integer; BEGIN
  c:=public.start_marketplace_enquiry(product,'Synthetic question about stock',req);
  retry_c:=public.start_marketplace_enquiry(product,'Synthetic question about stock',req);
  IF c<>retry_c THEN RAISE EXCEPTION 'Duplicate enquiry created'; END IF;
  IF (SELECT count(*) FROM public.marketplace_enquiry_messages WHERE enquiry_id=c)<>1 THEN RAISE EXCEPTION 'Retry duplicated message'; END IF;
  IF (SELECT supplier_unread_count FROM public.marketplace_enquiries WHERE id=c)<>1 THEN RAISE EXCEPTION 'Supplier unread missing'; END IF;
  PERFORM public.send_marketplace_enquiry_message(c,'Synthetic second question',gen_random_uuid());
  IF (SELECT supplier_unread_count FROM public.marketplace_enquiries WHERE id=c)<>2 THEN RAISE EXCEPTION 'Supplier unread count wrong'; END IF;
  fail:=false; BEGIN UPDATE public.marketplace_enquiries SET supplier_unread_count=0 WHERE id=c; EXCEPTION WHEN insufficient_privilege THEN fail:=true; END;
  IF NOT fail THEN RAISE EXCEPTION 'Direct write allowed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_user::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_user,'role','authenticated')::text,true);
  IF EXISTS(SELECT 1 FROM public.marketplace_enquiries WHERE id=c) OR EXISTS(SELECT 1 FROM public.marketplace_enquiry_messages WHERE enquiry_id=c) THEN RAISE EXCEPTION 'Unrelated farmer read enquiry'; END IF;
  fail:=false; BEGIN PERFORM public.send_marketplace_enquiry_message(c,'Unauthorized',gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN fail:=true; END;
  IF NOT fail THEN RAISE EXCEPTION 'Unrelated farmer sent message'; END IF;
  PERFORM set_config('request.jwt.claim.sub',seller::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',seller,'role','authenticated')::text,true);
  IF (SELECT count(*) FROM public.marketplace_enquiry_messages WHERE enquiry_id=c)<>2 THEN RAISE EXCEPTION 'Supplier cannot read'; END IF;
  PERFORM public.mark_marketplace_enquiry_read(c,1);
  IF (SELECT supplier_unread_count FROM public.marketplace_enquiries WHERE id=c)<>1 THEN RAISE EXCEPTION 'Partial read lost unread message'; END IF;
  PERFORM public.mark_marketplace_enquiry_read(c,2);
  PERFORM public.send_marketplace_enquiry_message(c,'Synthetic supplier reply',gen_random_uuid());
  PERFORM set_config('request.jwt.claim.sub',buyer::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',buyer,'role','authenticated')::text,true);
  IF (SELECT buyer_unread_count FROM public.marketplace_enquiries WHERE id=c)<>1 THEN RAISE EXCEPTION 'Buyer reply unread missing'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.marketplace_enquiry_messages WHERE enquiry_id=c AND seq=3 AND sender_role='SUPPLIER') THEN RAISE EXCEPTION 'Supplier reply missing'; END IF;
  PERFORM public.mark_marketplace_enquiry_read(c,3);
  IF (SELECT buyer_unread_count FROM public.marketplace_enquiries WHERE id=c)<>0 THEN RAISE EXCEPTION 'Read receipt did not clear'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.marketplace_orders WHERE supplier_id=current_setting('enq.supplier')::uuid) THEN RAISE EXCEPTION 'Enquiry unexpectedly created an order'; END IF;
  IF has_table_privilege('anon','public.marketplace_enquiries','SELECT') OR has_table_privilege('authenticated','public.marketplace_enquiry_messages','INSERT') OR has_function_privilege('anon','public.start_marketplace_enquiry(uuid,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected anonymous or direct-write privilege'; END IF;
END $$;

SELECT pass('Buyer and supplier enquiries, read receipts, idempotency, role isolation and no order creation');
SELECT * FROM finish();
ROLLBACK;
