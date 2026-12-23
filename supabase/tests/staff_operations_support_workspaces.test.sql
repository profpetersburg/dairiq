BEGIN;
SET LOCAL search_path=public,extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $fixture$
DECLARE
  admin_id uuid:=gen_random_uuid(); admin_sid uuid:=gen_random_uuid(); user_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,6));
  staff_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,6)); session_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,6));
  roles text[]:=ARRAY['operations','operations','support','support','sales_agent','finance'];
  admin_claims jsonb; claims jsonb[]:=ARRAY[]::jsonb[]; i integer;
  buyer uuid:=gen_random_uuid(); other_buyer uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid(); driver_user uuid:=gen_random_uuid(); vet_user uuid:=gen_random_uuid();
  supplier_id uuid:=gen_random_uuid(); driver_id uuid:=gen_random_uuid(); vet_id uuid:=gen_random_uuid(); farm_id uuid:=gen_random_uuid(); insurance_id uuid:=gen_random_uuid();
  order_ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,5)); ticket_id uuid:=gen_random_uuid(); platform_ticket uuid:=gen_random_uuid();
  visitor_ticket uuid:=gen_random_uuid(); visitor_hash text:=repeat('a',32)||replace(gen_random_uuid()::text,'-',''); reply_id uuid:=gen_random_uuid(); customer_message text:='QA customer delivery concern';
  response jsonb; src_time timestamptz; ref text; resolved_ticket uuid:=gen_random_uuid(); extra_customer uuid:=gen_random_uuid();
BEGIN
  IF has_table_privilege('authenticated','staff_acquisition.ops_triage','SELECT')
    OR has_table_privilege('authenticated','staff_acquisition.support_staff_escalations','UPDATE')
    OR has_function_privilege('anon','public.staff_support_queue(text,integer,integer)','EXECUTE')
    OR has_function_privilege('authenticated','staff_acquisition.ops_exceptions()','EXECUTE')
  THEN RAISE EXCEPTION 'Unsafe workspace privileges'; END IF;
  INSERT INTO auth.users(id,email,email_confirmed_at) SELECT u,u||'@example.invalid',now()
    FROM unnest(user_ids||ARRAY[admin_id,buyer,other_buyer,seller,driver_user,vet_user,extra_customer]) u;
  INSERT INTO public.platform_users(user_id,platform_role) VALUES(admin_id,'SUPER_ADMIN');
  INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(admin_sid,admin_id,now(),'aal2');
  admin_claims:=jsonb_build_object('sub',admin_id::text,'role','authenticated','aal','aal2','session_id',admin_sid::text);
  FOR i IN 1..6 LOOP
    INSERT INTO auth.sessions(id,user_id,created_at,aal) VALUES(session_ids[i],user_ids[i],now(),'aal2');
    INSERT INTO staff_acquisition.staff_directory(id,auth_user_id,staff_code,display_name,workspace_role,employment_type,status)
    VALUES(staff_ids[i],user_ids[i],'DQ-'||left(upper(replace(staff_ids[i]::text,'-','')),20),'QA service '||i,roles[i],'contract','active');
    claims:=array_append(claims,jsonb_build_object('sub',user_ids[i]::text,'role','authenticated','aal','aal2','session_id',session_ids[i]::text));
  END LOOP;
  INSERT INTO public.suppliers(id,user_id,legal_name,physical_address,status) VALUES(supplier_id,seller,'QA ops supplier','QA pickup address','PENDING_VERIFICATION');
  INSERT INTO public.delivery_drivers(id,user_id,full_name,phone,verification_status,is_active) VALUES(driver_id,driver_user,'QA ops driver','+254700556677','PENDING_VERIFICATION',true);
  INSERT INTO public.veterinarian_profiles(id,user_id,full_name,registration_number,qualification,verification_status)
    VALUES(vet_id,vet_user,'QA ops vet',vet_user::text,'QA','PENDING');
  INSERT INTO public.farms(id,name,user_id,country,currency) VALUES(farm_id,'QA ops farm',buyer,'Kenya','KES');
  INSERT INTO public.insurance_applications(id,farm_id,application_reference,idempotency_key,status,submitted_at)
    VALUES(insurance_id,farm_id,'QA-OPS-'||insurance_id,'QA-OPS-'||insurance_id,'UNDERWRITING',now()-interval '16 days');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',buyer::text,'role','authenticated')::text,true);
  INSERT INTO public.marketplace_orders(id,order_number,buyer_user_id,supplier_id,fulfilment_method,status,currency,subtotal,total_amount,commission_amount,supplier_payable,created_at,updated_at,accepted_at,dispatched_at)
  VALUES
    (order_ids[1],'QA-OPS-'||order_ids[1],buyer,supplier_id,'DELIVERY','PAID','KES',100,100,0,100,now()-interval '2 hours',now()-interval '2 hours',NULL,NULL),
    (order_ids[2],'QA-OPS-'||order_ids[2],buyer,supplier_id,'DELIVERY','OUT_FOR_DELIVERY','KES',100,100,0,100,now()-interval '2 hours',now()-interval '2 hours',now()-interval '2 hours',now()-interval '2 hours'),
    (order_ids[3],'QA-OPS-'||order_ids[3],buyer,supplier_id,'DELIVERY','ACCEPTED','KES',100,100,0,100,now()-interval '2 hours',now()-interval '2 hours',now()-interval '2 hours',NULL),
    (order_ids[4],'QA-OPS-'||order_ids[4],buyer,supplier_id,'COLLECTION','DISPATCHED','KES',100,100,0,100,now()-interval '2 days',now()-interval '2 days',now()-interval '2 days',now()-interval '2 days'),
    (order_ids[5],'QA-OPS-'||order_ids[5],buyer,supplier_id,'DELIVERY','OUT_FOR_DELIVERY','KES',100,100,0,100,now()-interval '2 hours',now()-interval '2 hours',now()-interval '2 hours',now()-interval '2 hours');
  INSERT INTO public.delivery_assignments(order_id,supplier_id,driver_id,status,journey_stage,failed_at,created_at,updated_at)
    VALUES(order_ids[2],supplier_id,driver_id,'FAILED','FAILED',now()-interval '1 hour',now()-interval '2 hours',now()-interval '1 hour');
  INSERT INTO public.delivery_assignments(order_id,supplier_id,driver_id,status,journey_stage,estimated_arrival_at,created_at,updated_at)
    VALUES(order_ids[5],supplier_id,driver_id,'IN_TRANSIT','TO_BUYER',now()-interval '1 hour',now()-interval '2 hours',now()-interval '1 hour');
  IF NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='supplier_acceptance' AND subject_id=order_ids[1])
    OR NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='failed_delivery' AND subject_id=order_ids[2])
    OR NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='unassigned_delivery' AND subject_id=order_ids[3])
    OR NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='collection_waiting' AND subject_id=order_ids[4])
    OR NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='overdue_delivery' AND subject_id=order_ids[5])
    OR NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='supplier_verification' AND subject_id=supplier_id)
    OR NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='driver_verification' AND subject_id=driver_id)
    OR NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='vet_verification' AND subject_id=vet_id)
    OR NOT EXISTS(SELECT FROM staff_acquisition.ops_exceptions() WHERE kind='insurance_quote' AND subject_id=insurance_id)
  THEN RAISE EXCEPTION 'Operational exception detection failed'; END IF;
  PERFORM set_config('request.jwt.claims',claims[1]::text,true);
  response:=public.staff_ops_queue(false,'failed_delivery');
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(response->'items') q WHERE q->>'subjectId'=order_ids[2]::text)
    OR response::text ~ 'delivery_contact_phone|delivery_address|id_number|proposer|commission_amount|total_amount|payment_id'
  THEN RAISE EXCEPTION 'Operations queue wrong or included sensitive fields: %',response; END IF;
  SELECT source_updated_at INTO src_time FROM staff_acquisition.ops_exceptions() WHERE kind='failed_delivery' AND subject_id=order_ids[2];
  IF public.staff_ops_review(false,'failed_delivery',order_ids[2],src_time,0,'reviewing','QA investigation')<>1 THEN RAISE EXCEPTION 'Triage claim failed'; END IF;
  BEGIN PERFORM public.staff_ops_review(false,'failed_delivery',order_ids[2],src_time,0,'reviewed','QA stale'); RAISE EXCEPTION 'Stale triage accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims[2]::text,true);
  BEGIN PERFORM public.staff_ops_review(false,'failed_delivery',order_ids[2],src_time,1,'reviewed','QA another owner');
    RAISE EXCEPTION 'Other operations owner changed case'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims[1]::text,true);
  PERFORM public.staff_ops_review(false,'failed_delivery',order_ids[2],src_time,1,'escalated','QA route to platform specialist');
  IF (SELECT status FROM public.marketplace_orders WHERE id=order_ids[2])<>'OUT_FOR_DELIVERY'
    OR NOT EXISTS(SELECT FROM public.delivery_assignments WHERE order_id=order_ids[2] AND status='FAILED')
    OR (SELECT count(*) FROM staff_acquisition.ops_triage_events WHERE subject_id=order_ids[2])<>2
  THEN RAISE EXCEPTION 'Internal review mutated order/assignment or lost audit'; END IF;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.staff_ops_queue(true,'failed_delivery','escalated')->'items') e WHERE e->>'subjectId'=order_ids[2]::text)
  THEN RAISE EXCEPTION 'Admin escalation queue missing'; END IF;
  PERFORM public.staff_ops_review(true,'failed_delivery',order_ids[2],src_time,2,'reviewed','QA specialist reviewed');
  UPDATE public.marketplace_orders SET status='CANCELLED' WHERE id=order_ids[2];
  BEGIN PERFORM public.staff_ops_review(true,'failed_delivery',order_ids[2],src_time,3,'reviewed','QA cleared'); RAISE EXCEPTION 'Cleared source edited'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  -- Existing customer support flow, with a second ticket already owned by a platform admin and a visitor.
  INSERT INTO public.support_conversations(id,requester_user_id,requester_role,status,source)
    VALUES(ticket_id,buyer,'FARM','AI','APP'),(platform_ticket,other_buyer,'OTHER','HUMAN','APP'),(resolved_ticket,extra_customer,'OTHER','WAITING_HUMAN','APP');
  UPDATE public.support_conversations SET assigned_admin_user_id=admin_id WHERE id=platform_ticket;
  INSERT INTO public.support_conversations(id,requester_role,status,source,visitor_token_hash)
    VALUES(visitor_ticket,'VISITOR','AI','LANDING',visitor_hash);
  PERFORM public.support_public_request_human(visitor_ticket,visitor_hash,'QA visitor asks for human');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',buyer::text,'role','authenticated')::text,true);
  PERFORM public.support_send_message(ticket_id,customer_message);
  PERFORM public.support_request_human(ticket_id,'QA needs a person');
  PERFORM public.support_request_human(ticket_id,'QA needs a person again');
  IF (SELECT count(*) FROM public.support_audit_log WHERE conversation_id=ticket_id AND action='REQUESTED_HUMAN')<>1 THEN RAISE EXCEPTION 'Customer escalation replay duplicated'; END IF;
  BEGIN PERFORM public.staff_support_queue(); RAISE EXCEPTION 'Customer accessed staff queue'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims[3]::text,true);
  response:=public.staff_support_queue();
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(response->'tickets') e WHERE e->>'id'=ticket_id::text)
     OR EXISTS(SELECT FROM jsonb_array_elements(response->'tickets') e WHERE e->>'id'=platform_ticket::text)
     OR response::text LIKE '%'||customer_message||'%' OR response::text ~ 'requesterEmail|visitorToken|requesterPhone|requesterUserId'
  THEN RAISE EXCEPTION 'Support queue privacy/eligibility mismatch: %',response; END IF;
  BEGIN PERFORM public.support_send_message(visitor_ticket,'Forbidden staff impersonation'); RAISE EXCEPTION 'Staff sent as visitor'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.support_request_human(visitor_ticket,'Forbidden'); RAISE EXCEPTION 'Staff escalated visitor without token'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_support_ticket(ticket_id); RAISE EXCEPTION 'Unclaimed transcript accessed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_support_action(platform_ticket,'claim',NULL,gen_random_uuid()); RAISE EXCEPTION 'Platform ticket stolen'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF NOT public.staff_support_action(ticket_id,'claim',NULL,gen_random_uuid()) THEN RAISE EXCEPTION 'Claim failed'; END IF;
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.staff_support_ticket(ticket_id)->'messages') e WHERE e->>'body'=customer_message)
  THEN RAISE EXCEPTION 'Assigned transcript missing'; END IF;
  PERFORM public.staff_support_action(ticket_id,'priority','HIGH',gen_random_uuid());
  PERFORM public.staff_support_action(ticket_id,'note','QA private handover',gen_random_uuid());
  PERFORM public.staff_support_action(ticket_id,'reply','QA support reply',reply_id);
  PERFORM public.staff_support_action(ticket_id,'reply','QA support reply',reply_id);
  IF (SELECT count(*) FROM public.support_messages WHERE id=reply_id)<>1
    OR (SELECT count(*) FROM public.support_audit_log WHERE id=reply_id)<>1
    OR NOT EXISTS(SELECT FROM public.support_conversations WHERE id=ticket_id AND first_response_at IS NOT NULL AND status='HUMAN')
  THEN RAISE EXCEPTION 'Reply idempotency or conversation state wrong'; END IF;
  BEGIN PERFORM public.staff_support_action(ticket_id,'reply','Different text',reply_id); RAISE EXCEPTION 'Changed replay accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.support_admin_queue(); RAISE EXCEPTION 'Staff gained platform admin inbox'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',buyer::text,'role','authenticated')::text,true);
  IF NOT EXISTS(SELECT FROM public.support_messages_list(ticket_id) WHERE body='QA support reply' AND sender_role='ADMIN')
    OR EXISTS(SELECT FROM public.support_messages_list(ticket_id) WHERE body='QA private handover')
  THEN RAISE EXCEPTION 'Customer reply or private note visibility incorrect'; END IF;
  PERFORM set_config('request.jwt.claims',claims[4]::text,true);
  BEGIN PERFORM public.staff_support_ticket(ticket_id); RAISE EXCEPTION 'Other staff accessed assigned transcript'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_support_action(ticket_id,'reply','Forbidden',gen_random_uuid()); RAISE EXCEPTION 'Other staff sent reply'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims[3]::text,true);
  PERFORM public.staff_support_action(ticket_id,'escalate','QA platform admin required',gen_random_uuid());
  PERFORM set_config('request.jwt.claims',claims[4]::text,true);
  BEGIN PERFORM public.staff_support_action(ticket_id,'claim',NULL,gen_random_uuid()); RAISE EXCEPTION 'Escalated ticket reclaimed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.staff_support_admin_escalations()->'tickets') e WHERE e->>'id'=ticket_id::text)
  THEN RAISE EXCEPTION 'Admin support escalation missing'; END IF;
  PERFORM public.staff_support_admin_return(ticket_id,'QA reviewed by admin',gen_random_uuid());
  PERFORM set_config('request.jwt.claims',claims[4]::text,true);
  PERFORM public.staff_support_action(ticket_id,'claim',NULL,gen_random_uuid());
  PERFORM public.staff_support_action(ticket_id,'resolve','QA support question resolved',gen_random_uuid());
  IF NOT EXISTS(SELECT FROM public.support_conversations WHERE id=ticket_id AND status='RESOLVED' AND resolved_by=user_ids[4])
    OR NOT EXISTS(SELECT FROM jsonb_array_elements(public.staff_support_queue('resolved')->'tickets') e WHERE e->>'id'=ticket_id::text)
  THEN RAISE EXCEPTION 'Resolution missing'; END IF;
  PERFORM public.staff_support_action(resolved_ticket,'claim',NULL,gen_random_uuid());
  PERFORM public.staff_support_action(resolved_ticket,'release','QA handover',gen_random_uuid());
  PERFORM public.staff_support_action(resolved_ticket,'claim',NULL,gen_random_uuid());
  PERFORM set_config('request.jwt.claims',admin_claims::text,true);
  PERFORM public.staff_admin_deactivate(staff_ids[4]);
  PERFORM set_config('request.jwt.claims',claims[4]::text,true);
  BEGIN PERFORM public.staff_support_queue(); RAISE EXCEPTION 'Deactivated support access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims[3]::text,true);
  PERFORM public.staff_support_action(resolved_ticket,'claim',NULL,gen_random_uuid());
  PERFORM public.staff_support_action(visitor_ticket,'claim',NULL,gen_random_uuid());
  PERFORM public.staff_support_action(visitor_ticket,'reply','QA visitor reply',gen_random_uuid());
  IF NOT EXISTS(SELECT FROM public.support_public_thread(visitor_ticket,visitor_hash) WHERE body='QA visitor reply' AND sender_role='ADMIN')
  THEN RAISE EXCEPTION 'Visitor reply missing'; END IF;
  BEGIN PERFORM public.staff_ops_queue(true); RAISE EXCEPTION 'Support masqueraded as Super Admin'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_support_admin_escalations(); RAISE EXCEPTION 'Support accessed admin escalations'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.staff_ops_queue(false); RAISE EXCEPTION 'Support accessed operations'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',claims[1]::text,true);
  BEGIN PERFORM public.staff_support_queue(); RAISE EXCEPTION 'Operations accessed support'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  FOR i IN 5..6 LOOP
    PERFORM set_config('request.jwt.claims',claims[i]::text,true);
    BEGIN PERFORM public.staff_ops_queue(false); RAISE EXCEPTION 'Other role accessed operations'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM public.staff_support_queue(); RAISE EXCEPTION 'Other role accessed support'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  PERFORM set_config('request.jwt.claims',(claims[3]||jsonb_build_object('aal','aal1'))::text,true);
  BEGIN PERFORM public.staff_support_queue(); RAISE EXCEPTION 'AAL1 support access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$fixture$;
$assertions$,'Staff operations and support roles: exception detection, internal audit, claimed customer and visitor tickets, idempotent replies, privacy and admin escalation');
SELECT * FROM finish();
ROLLBACK;
