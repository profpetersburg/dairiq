
DROP FUNCTION IF EXISTS public.buyer_order_tracking(uuid);
CREATE FUNCTION public.buyer_order_tracking(p_order_id uuid)
RETURNS TABLE(order_id uuid,order_number text,order_status text,delivery_address text,delivery_lat double precision,delivery_lng double precision,
 assignment_id uuid,assignment_status text,driver_name text,driver_phone text,estimated_arrival_at timestamptz,started_at timestamptz,
 completed_at timestamptz,failed_at timestamptz,failure_reason text,last_lat double precision,last_lng double precision,last_ping_at timestamptz,
 last_ping_age_seconds integer,tracking_active boolean,journey_stage text,supplier_name text,supplier_address text,supplier_lat double precision,supplier_lng double precision)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_order public.marketplace_orders%ROWTYPE;v_assignment public.delivery_assignments%ROWTYPE;v_supplier public.suppliers%ROWTYPE;v_underway boolean;
BEGIN
 SELECT * INTO v_order FROM public.marketplace_orders mo WHERE mo.id=p_order_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='P0002'; END IF;
 IF v_order.buyer_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'You can only track your own deliveries' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_supplier FROM public.suppliers WHERE id=v_order.supplier_id;
 SELECT * INTO v_assignment FROM public.delivery_assignments da WHERE da.order_id=p_order_id
 ORDER BY CASE da.status WHEN 'ASSIGNED' THEN 0 WHEN 'ACCEPTED' THEN 1 WHEN 'IN_TRANSIT' THEN 2 WHEN 'ARRIVED' THEN 3 ELSE 4 END,da.created_at DESC LIMIT 1;
 v_underway:=v_assignment.id IS NOT NULL AND v_assignment.status IN ('ACCEPTED','IN_TRANSIT','ARRIVED');
 RETURN QUERY SELECT v_order.id,v_order.order_number,v_order.status,v_order.delivery_address,v_order.delivery_lat,v_order.delivery_lng,
  v_assignment.id,v_assignment.status,(SELECT d.full_name FROM public.delivery_drivers d WHERE d.id=v_assignment.driver_id),
  CASE WHEN v_underway THEN (SELECT d.phone FROM public.delivery_drivers d WHERE d.id=v_assignment.driver_id) ELSE NULL END,
  v_assignment.estimated_arrival_at,v_assignment.started_at,v_assignment.completed_at,v_assignment.failed_at,v_assignment.failure_reason,
  last_ping.latitude,last_ping.longitude,last_ping.recorded_at,
  CASE WHEN last_ping.recorded_at IS NULL THEN NULL ELSE EXTRACT(EPOCH FROM(now()-last_ping.recorded_at))::integer END,
  v_underway AND last_ping.recorded_at IS NOT NULL AND last_ping.recorded_at>now()-interval '2 minutes',
  v_assignment.journey_stage,COALESCE(v_supplier.trading_name,v_supplier.legal_name),v_supplier.physical_address,v_supplier.location_lat,v_supplier.location_lng
 FROM (SELECT 1) one LEFT JOIN LATERAL(
  SELECT u.latitude,u.longitude,u.recorded_at FROM public.delivery_location_updates u
  WHERE u.assignment_id=v_assignment.id AND u.consent_granted ORDER BY u.recorded_at DESC LIMIT 1
 ) last_ping ON true;
END; $function$;
REVOKE ALL ON FUNCTION public.buyer_order_tracking(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.buyer_order_tracking(uuid) TO authenticated;
