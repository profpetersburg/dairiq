
ALTER TABLE public.delivery_assignments
  ADD COLUMN IF NOT EXISTS journey_stage text NOT NULL DEFAULT 'OFFERED',
  ADD COLUMN IF NOT EXISTS picked_up_at timestamptz,
  ADD COLUMN IF NOT EXISTS response_expires_at timestamptz DEFAULT (now() + interval '90 seconds');
UPDATE public.delivery_assignments SET journey_stage=CASE
  WHEN status='ASSIGNED' THEN 'OFFERED' WHEN status='ACCEPTED' THEN 'TO_SUPPLIER'
  WHEN status='IN_TRANSIT' THEN 'TO_BUYER' WHEN status='ARRIVED' THEN 'AT_BUYER'
  WHEN status='COMPLETED' THEN 'COMPLETED' ELSE journey_stage END WHERE journey_stage='OFFERED';
ALTER TABLE public.delivery_assignments ADD CONSTRAINT delivery_assignments_journey_stage_check
 CHECK (journey_stage IN ('OFFERED','TO_SUPPLIER','AT_SUPPLIER','TO_BUYER','AT_BUYER','COMPLETED','FAILED','DECLINED')) NOT VALID;
ALTER TABLE public.delivery_assignments VALIDATE CONSTRAINT delivery_assignments_journey_stage_check;

CREATE OR REPLACE FUNCTION public.driver_respond_to_assignment(p_assignment_id uuid,p_action text,p_reason text DEFAULT NULL)
RETURNS public.delivery_assignments LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_driver_id uuid:=public.current_driver_id(); v_assignment public.delivery_assignments%ROWTYPE;
 v_driver public.delivery_drivers%ROWTYPE; v_order public.marketplace_orders%ROWTYPE;
 v_previous text; v_stage text;
BEGIN
 IF v_driver_id IS NULL THEN RAISE EXCEPTION 'Only a registered driver may update an assignment' USING ERRCODE='42501'; END IF;
 IF p_action NOT IN ('ACCEPT','DECLINE','START','ARRIVE','PICKUP','COMPLETE','FAIL') THEN RAISE EXCEPTION 'Unknown driver action' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_assignment FROM public.delivery_assignments WHERE id=p_assignment_id AND driver_id=v_driver_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO v_driver FROM public.delivery_drivers WHERE id=v_driver_id FOR UPDATE;
 IF NOT FOUND OR NOT v_driver.is_active OR v_driver.verification_status<>'VERIFIED' THEN RAISE EXCEPTION 'This driver is not verified and active' USING ERRCODE='22023'; END IF;
 v_previous:=v_assignment.status; v_stage:=v_assignment.journey_stage;
 IF p_action='ACCEPT' THEN
  IF v_previous<>'ASSIGNED' OR v_stage<>'OFFERED' THEN RAISE EXCEPTION 'This delivery is no longer awaiting a response' USING ERRCODE='22023'; END IF;
  IF v_assignment.response_expires_at IS NOT NULL AND v_assignment.response_expires_at<now() THEN RAISE EXCEPTION 'This delivery request has expired. Refresh for another request.' USING ERRCODE='22023'; END IF;
  IF v_driver.availability<>'AVAILABLE' OR EXISTS(SELECT 1 FROM public.delivery_assignments WHERE driver_id=v_driver_id AND id<>p_assignment_id AND status IN ('ACCEPTED','IN_TRANSIT','ARRIVED')) THEN
   RAISE EXCEPTION 'You already have an active delivery or are not available' USING ERRCODE='22023'; END IF;
  UPDATE public.delivery_assignments SET status='ACCEPTED',journey_stage='TO_SUPPLIER',accepted_at=now() WHERE id=p_assignment_id RETURNING * INTO v_assignment;
  UPDATE public.delivery_drivers SET availability='BUSY' WHERE id=v_driver_id;
 ELSIF p_action='DECLINE' THEN
  IF v_previous<>'ASSIGNED' OR v_stage<>'OFFERED' THEN RAISE EXCEPTION 'This delivery is no longer awaiting a response' USING ERRCODE='22023'; END IF;
  UPDATE public.delivery_assignments SET status='DECLINED',journey_stage='DECLINED',decline_reason=nullif(btrim(coalesce(p_reason,'')),'') WHERE id=p_assignment_id RETURNING * INTO v_assignment;
 ELSIF p_action='START' THEN
  IF v_previous<>'ACCEPTED' OR v_stage<>'TO_SUPPLIER' THEN RAISE EXCEPTION 'Accept the request before travelling to the supplier' USING ERRCODE='22023'; END IF;
  UPDATE public.delivery_assignments SET status='IN_TRANSIT',started_at=COALESCE(started_at,now()) WHERE id=p_assignment_id RETURNING * INTO v_assignment;
 ELSIF p_action='ARRIVE' THEN
  IF v_previous<>'IN_TRANSIT' OR v_stage NOT IN ('TO_SUPPLIER','TO_BUYER') THEN RAISE EXCEPTION 'The driver must be travelling to the next stop before arriving' USING ERRCODE='22023'; END IF;
  IF v_stage='TO_SUPPLIER' THEN
   UPDATE public.delivery_assignments SET status='ARRIVED',journey_stage='AT_SUPPLIER',arrived_at=now() WHERE id=p_assignment_id RETURNING * INTO v_assignment;
  ELSE
   UPDATE public.delivery_assignments SET status='ARRIVED',journey_stage='AT_BUYER' WHERE id=p_assignment_id RETURNING * INTO v_assignment;
  END IF;
 ELSIF p_action='PICKUP' THEN
  IF v_previous<>'ARRIVED' OR v_stage<>'AT_SUPPLIER' THEN RAISE EXCEPTION 'Confirm arrival at the supplier before confirming collection' USING ERRCODE='22023'; END IF;
  UPDATE public.delivery_assignments SET status='IN_TRANSIT',journey_stage='TO_BUYER',picked_up_at=now() WHERE id=p_assignment_id RETURNING * INTO v_assignment;
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id=v_assignment.order_id;
  IF v_order.status='DISPATCHED' THEN PERFORM public.transition_order_status(v_assignment.order_id,'OUT_FOR_DELIVERY','Driver collected the goods'); END IF;
 ELSIF p_action='FAIL' THEN
  IF v_previous NOT IN ('ACCEPTED','IN_TRANSIT','ARRIVED') THEN RAISE EXCEPTION 'This delivery cannot be marked failed from its current state' USING ERRCODE='22023'; END IF;
  IF nullif(btrim(coalesce(p_reason,'')),'') IS NULL THEN RAISE EXCEPTION 'A reason is required to report a failed delivery' USING ERRCODE='22023'; END IF;
  UPDATE public.delivery_assignments SET status='FAILED',journey_stage='FAILED',failed_at=now(),failure_reason=btrim(p_reason) WHERE id=p_assignment_id RETURNING * INTO v_assignment;
  UPDATE public.delivery_drivers SET availability='AVAILABLE' WHERE id=v_driver_id;
 ELSE
  IF v_previous<>'ARRIVED' OR v_stage<>'AT_BUYER' THEN RAISE EXCEPTION 'Reach the buyer destination before completing the delivery' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.marketplace_delivery_settings WHERE id AND require_proof_on_delivery)
    AND NOT EXISTS(SELECT 1 FROM public.delivery_proof WHERE assignment_id=p_assignment_id) THEN RAISE EXCEPTION 'Record proof of delivery before completing' USING ERRCODE='22023'; END IF;
  UPDATE public.delivery_assignments SET status='COMPLETED',journey_stage='COMPLETED',completed_at=now() WHERE id=p_assignment_id RETURNING * INTO v_assignment;
  UPDATE public.delivery_drivers SET availability='AVAILABLE',completed_deliveries=completed_deliveries+1 WHERE id=v_driver_id;
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id=v_assignment.order_id;
  IF v_order.status='OUT_FOR_DELIVERY' THEN PERFORM public.transition_order_status(v_assignment.order_id,'DELIVERED','Confirmed by driver'); END IF;
 END IF;
 INSERT INTO public.delivery_events(assignment_id,order_id,event_type,actor_user_id,detail)
 VALUES(v_assignment.id,v_assignment.order_id,p_action,auth.uid(),jsonb_build_object('from_status',v_previous,'to_status',v_assignment.status,'from_stage',v_stage,'to_stage',v_assignment.journey_stage,'reason',p_reason));
 PERFORM public.log_marketplace_audit('DELIVERY_'||p_action,'delivery_assignment',v_assignment.id,v_assignment.supplier_id,
  jsonb_build_object('status',v_previous,'journey_stage',v_stage),jsonb_build_object('status',v_assignment.status,'journey_stage',v_assignment.journey_stage),p_reason);
 RETURN v_assignment;
END; $function$;

DROP FUNCTION IF EXISTS public.driver_delivery_queue();
CREATE FUNCTION public.driver_delivery_queue()
RETURNS TABLE(assignment_id uuid,order_id uuid,order_number text,order_status text,supplier_id uuid,supplier_name text,
 delivery_address text,delivery_lat double precision,delivery_lng double precision,delivery_instructions text,
 recipient_phone text,total_amount numeric,currency text,assignment_status text,estimated_arrival_at timestamptz,
 fee_to_driver numeric,has_proof boolean,assigned_at timestamptz,vehicle_type text,outbound_distance_km numeric,
 billable_distance_km numeric,rural_return_km numeric,base_fee numeric,distance_fee numeric,traffic_delay_fee numeric,
 waiting_fee numeric,journey_stage text,supplier_address text,supplier_lat double precision,supplier_lng double precision,
 response_expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
 SELECT a.id,o.id,o.order_number,o.status,a.supplier_id,COALESCE(s.trading_name,s.legal_name),
  o.delivery_address,o.delivery_lat,o.delivery_lng,o.delivery_instructions,s.contact_phone,o.total_amount,o.currency,
  a.status,a.estimated_arrival_at,a.fee_to_driver,EXISTS(SELECT 1 FROM public.delivery_proof p WHERE p.assignment_id=a.id),
  a.created_at,a.vehicle_type_snapshot,a.distance_km,a.billable_distance_km,a.rural_return_km,a.base_fee,a.distance_fee,
  a.traffic_delay_fee,a.waiting_fee,a.journey_stage,s.physical_address,s.location_lat,s.location_lng,a.response_expires_at
 FROM public.delivery_assignments a JOIN public.marketplace_orders o ON o.id=a.order_id JOIN public.suppliers s ON s.id=a.supplier_id
 WHERE a.driver_id=public.current_driver_id()
 ORDER BY CASE a.status WHEN 'ASSIGNED' THEN 0 WHEN 'ACCEPTED' THEN 1 WHEN 'IN_TRANSIT' THEN 2 WHEN 'ARRIVED' THEN 3 ELSE 4 END,a.created_at DESC;
$function$;
REVOKE ALL ON FUNCTION public.driver_respond_to_assignment(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.driver_respond_to_assignment(uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.driver_delivery_queue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.driver_delivery_queue() TO authenticated;
