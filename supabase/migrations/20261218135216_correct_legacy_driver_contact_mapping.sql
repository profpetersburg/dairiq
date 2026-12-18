CREATE OR REPLACE FUNCTION public.driver_delivery_queue()
 RETURNS TABLE(assignment_id uuid, order_id uuid, order_number text, order_status text, supplier_id uuid, supplier_name text, delivery_address text, delivery_lat double precision, delivery_lng double precision, delivery_instructions text, recipient_phone text, total_amount numeric, currency text, assignment_status text, estimated_arrival_at timestamp with time zone, fee_to_driver numeric, has_proof boolean, assigned_at timestamp with time zone, vehicle_type text, outbound_distance_km numeric, billable_distance_km numeric, rural_return_km numeric, base_fee numeric, distance_fee numeric, traffic_delay_fee numeric, waiting_fee numeric, journey_stage text, supplier_address text, supplier_lat double precision, supplier_lng double precision, response_expires_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT a.id, o.id, o.order_number, o.status, a.supplier_id,
    COALESCE(s.trading_name, s.legal_name), o.delivery_address,
    o.delivery_lat, o.delivery_lng, o.delivery_instructions, CASE WHEN a.status IN ('ACCEPTED','IN_TRANSIT','ARRIVED') AND EXISTS (SELECT 1 FROM public.delivery_drivers d WHERE d.id=a.driver_id AND d.user_id=auth.uid() AND d.is_active AND d.verification_status='VERIFIED') THEN o.delivery_contact_phone ELSE NULL END,
    o.total_amount, o.currency, a.status, a.estimated_arrival_at, a.fee_to_driver,
    EXISTS(SELECT 1 FROM public.delivery_proof p WHERE p.assignment_id = a.id),
    a.created_at, a.vehicle_type_snapshot, a.distance_km, a.billable_distance_km,
    a.rural_return_km, a.base_fee, a.distance_fee, a.traffic_delay_fee, a.waiting_fee,
    a.journey_stage, s.physical_address, s.location_lat, s.location_lng,
    a.response_expires_at
  FROM public.delivery_assignments a
  JOIN public.marketplace_orders o ON o.id = a.order_id
  JOIN public.suppliers s ON s.id = a.supplier_id
  WHERE a.driver_id = public.current_driver_id()
    AND a.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
    AND o.status NOT IN ('CANCELLED', 'REFUNDED')
  ORDER BY
    CASE a.status
      WHEN 'ASSIGNED' THEN 0
      WHEN 'ACCEPTED' THEN 1
      WHEN 'IN_TRANSIT' THEN 2
      WHEN 'ARRIVED' THEN 3
      ELSE 4
    END,
    a.created_at DESC;
$function$
;
CREATE OR REPLACE FUNCTION marketplace_contact_private.driver_queue_with_contacts()
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT to_jsonb(q) || jsonb_build_object(
    -- Supplier contact is independent of buyer contact.
    'supplier_phone', CASE WHEN q.assignment_status IN ('ACCEPTED','IN_TRANSIT','ARRIVED') THEN s.contact_phone ELSE NULL END,
    'recipient_phone', CASE WHEN q.assignment_status IN ('ACCEPTED','IN_TRANSIT','ARRIVED') THEN o.delivery_contact_phone ELSE NULL END
  )
  FROM public.driver_delivery_queue() q
  JOIN public.delivery_assignments a ON a.id = q.assignment_id AND a.order_id = q.order_id
  JOIN public.delivery_drivers d ON d.id = a.driver_id
  JOIN public.marketplace_orders o ON o.id = a.order_id AND o.supplier_id = a.supplier_id
  JOIN public.suppliers s ON s.id = a.supplier_id
  WHERE auth.uid() IS NOT NULL
    AND d.user_id = auth.uid() AND d.is_active AND d.verification_status = 'VERIFIED'
  ORDER BY CASE q.assignment_status WHEN 'ASSIGNED' THEN 0 WHEN 'ACCEPTED' THEN 1 WHEN 'IN_TRANSIT' THEN 2 WHEN 'ARRIVED' THEN 3 ELSE 4 END,
    q.assigned_at DESC;
$function$
;