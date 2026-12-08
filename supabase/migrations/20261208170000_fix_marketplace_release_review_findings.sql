-- Marketplace release-candidate defect fixes
CREATE OR REPLACE FUNCTION public.marketplace_delivery_vehicle_options(p_supplier_id uuid, p_items jsonb, p_road_distance_km numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_weight numeric:=0; v_volume numeric:=0; v_item_count integer:=0; v_missing_weight integer:=0; v_missing_volume integer:=0; v_options jsonb:='[]'::jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 IF p_road_distance_km IS NULL OR p_road_distance_km<=0 OR p_road_distance_km>1000 THEN RAISE EXCEPTION 'A valid road distance is required' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'Basket items are required' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id=p_supplier_id AND status='APPROVED') THEN RAISE EXCEPTION 'Supplier is not approved' USING ERRCODE='22023'; END IF;
 SELECT count(*),count(*) FILTER(WHERE p.unit_weight_kg IS NULL),count(*) FILTER(WHERE p.unit_volume_litres IS NULL),
   COALESCE(sum(p.unit_weight_kg*(x.item->>'quantity')::numeric),0),COALESCE(sum(p.unit_volume_litres*(x.item->>'quantity')::numeric),0)
 INTO v_item_count,v_missing_weight,v_missing_volume,v_weight,v_volume
 FROM jsonb_array_elements(p_items) x(item) JOIN public.supplier_products p ON p.id=(x.item->>'product_id')::uuid
 WHERE p.supplier_id=p_supplier_id AND p.is_active AND p.is_published AND (x.item->>'quantity')::numeric>0;
 IF v_item_count<>jsonb_array_length(p_items) THEN RAISE EXCEPTION 'One or more basket products are unavailable from this supplier' USING ERRCODE='22023'; END IF;
 IF v_missing_weight>0 THEN RETURN jsonb_build_object('measurementsComplete',false,'reason','WEIGHT_MISSING','message','The supplier must enter the weight of every product before delivery can be quoted.','weightKg',null,'volumeLitres',null,'vehicles','[]'::jsonb); END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('vehicleType',q.vehicle_type,'availableCount',q.available_count,'maxLoadKg',q.max_load_kg,'maxVolumeLitres',q.max_volume_litres,'deliveryFee',q.delivery_fee,'isRural',q.is_rural,'availabilityLabel',q.availability_label) ORDER BY q.delivery_fee,q.vehicle_type),'[]'::jsonb)
 INTO v_options
 FROM (
   SELECT r.vehicle_type,count(*)::integer AS available_count,
     min(CASE WHEN d.vehicle_capacity_kg IS NOT NULL THEN LEAST(r.max_load_kg,d.vehicle_capacity_kg) ELSE r.max_load_kg END) AS max_load_kg,
     r.max_volume_litres,
     GREATEST(r.minimum_fee,ROUND(r.base_fee+(p_road_distance_km*CASE WHEN p_road_distance_km>20 THEN r.rural_return_multiplier ELSE 1 END)*r.per_km_rate,2)) AS delivery_fee,
     (p_road_distance_km>20) AS is_rural,
     CASE WHEN bool_or(a.active_assignment_id IS NOT NULL) THEN 'Driver finishing a nearby delivery' ELSE 'Available nearby' END AS availability_label
   FROM public.marketplace_driver_pricing_rules r
   JOIN public.delivery_drivers d ON d.vehicle_type=r.vehicle_type
   JOIN public.suppliers s ON s.id=p_supplier_id
   JOIN LATERAL (
     SELECT live.latitude,live.longitude,live.recorded_at FROM (
       SELECT u.latitude,u.longitude,u.recorded_at FROM public.delivery_location_updates u
       WHERE u.driver_id=d.id AND u.consent_granted=true AND u.recorded_at>now()-interval '30 minutes'
       UNION ALL SELECT p.latitude,p.longitude,p.recorded_at FROM public.delivery_driver_presence p
       WHERE p.driver_id=d.id AND p.recorded_at>now()-interval '5 minutes'
     ) live ORDER BY live.recorded_at DESC LIMIT 1
   ) loc ON true
   LEFT JOIN LATERAL (SELECT da.id AS active_assignment_id FROM public.delivery_assignments da
     WHERE da.driver_id=d.id AND da.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED')
     ORDER BY da.created_at DESC LIMIT 1) a ON true
   WHERE r.is_active AND r.max_load_kg IS NOT NULL AND d.is_active AND d.verification_status='VERIFIED'
     AND d.vehicle_type=r.vehicle_type
     AND (EXISTS(SELECT 1 FROM public.supplier_driver_relationships rel WHERE rel.supplier_id=p_supplier_id AND rel.driver_id=d.id AND rel.status='ACTIVE') OR d.onboarding_route='SELF_REGISTERED')
     AND d.vehicle_capacity_kg IS NOT NULL AND d.vehicle_capacity_kg>=v_weight
     AND r.max_load_kg>=v_weight
     AND (r.max_volume_litres IS NULL OR (v_missing_volume=0 AND r.max_volume_litres>=v_volume))
     AND 6371*2*asin(sqrt(power(sin(radians(loc.latitude-s.location_lat)/2),2)
       +cos(radians(s.location_lat))*cos(radians(loc.latitude))*power(sin(radians(loc.longitude-s.location_lng)/2),2)))<=5
     AND a.active_assignment_id IS NULL AND d.availability='AVAILABLE'
     AND NOT EXISTS(SELECT 1 FROM public.marketplace_driver_reservations res WHERE res.driver_id=d.id AND res.expires_at>now())
   GROUP BY r.vehicle_type,r.minimum_fee,r.base_fee,r.per_km_rate,r.rural_return_multiplier,r.max_load_kg,r.max_volume_litres
 ) q;
 RETURN jsonb_build_object('measurementsComplete',true,'weightKg',round(v_weight,3),
   'volumeLitres',CASE WHEN v_missing_volume=0 THEN round(v_volume,3) ELSE null END,
   'volumeMeasurementsComplete',v_missing_volume=0,'vehicles',v_options);
END; $function$;

CREATE OR REPLACE FUNCTION public.assign_order_to_driver(p_order_id uuid, p_driver_id uuid, p_notes text DEFAULT NULL::text, p_estimated_arrival_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_fee_to_driver numeric DEFAULT NULL::numeric, p_distance_km numeric DEFAULT NULL::numeric)
 RETURNS delivery_assignments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 v_supplier_id uuid:=public.current_supplier_id(); v_order public.marketplace_orders%ROWTYPE;
 v_assignment public.delivery_assignments%ROWTYPE; v_driver public.delivery_drivers%ROWTYPE;
 v_rule public.marketplace_driver_pricing_rules%ROWTYPE; v_is_rural boolean:=false; v_multiplier numeric:=1;
 v_distance numeric:=0; v_billable numeric:=0; v_return_km numeric:=0; v_distance_fee numeric:=0;
 v_quote numeric:=0; v_effective_capacity numeric;
BEGIN
 IF v_supplier_id IS NULL THEN RAISE EXCEPTION 'Only a supplier may assign a delivery' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id AND supplier_id=v_supplier_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='P0002'; END IF;
 IF v_order.status NOT IN ('ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY') THEN RAISE EXCEPTION 'An order can only be assigned once it has been accepted' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_driver FROM public.delivery_drivers WHERE id=p_driver_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Driver not found' USING ERRCODE='P0002'; END IF;
 IF v_driver.verification_status<>'VERIFIED' OR NOT v_driver.is_active THEN RAISE EXCEPTION 'This driver is not verified and active' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.supplier_driver_relationships WHERE supplier_id=v_supplier_id AND driver_id=p_driver_id AND status='ACTIVE') AND v_driver.onboarding_route<>'SELF_REGISTERED' THEN RAISE EXCEPTION 'This driver is not linked to your supplier account' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.delivery_assignments WHERE driver_id=p_driver_id AND order_id<>p_order_id AND status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED')) THEN
  RAISE EXCEPTION 'This driver is still completing another delivery and cannot be assigned yet' USING ERRCODE='22023';
 END IF;
 IF EXISTS(SELECT 1 FROM public.marketplace_driver_reservations res WHERE res.driver_id=p_driver_id AND res.order_id<>p_order_id AND res.expires_at>now()) THEN
  RAISE EXCEPTION 'This driver is reserved for another buyer checkout' USING ERRCODE='22023';
 END IF;
 IF v_driver.availability<>'AVAILABLE' THEN RAISE EXCEPTION 'This driver is not marked available for a new delivery' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM (
   SELECT u.driver_id,u.latitude,u.longitude,u.recorded_at FROM public.delivery_location_updates u
    WHERE u.driver_id=p_driver_id AND u.consent_granted=true AND u.recorded_at>now()-interval '30 minutes'
   UNION ALL SELECT p.driver_id,p.latitude,p.longitude,p.recorded_at FROM public.delivery_driver_presence p
    WHERE p.driver_id=p_driver_id AND p.recorded_at>now()-interval '5 minutes'
  ) u JOIN public.suppliers s ON s.id=v_supplier_id
  WHERE 6371*2*asin(sqrt(power(sin(radians(u.latitude-s.location_lat)/2),2)
   +cos(radians(s.location_lat))*cos(radians(u.latitude))*power(sin(radians(u.longitude-s.location_lng)/2),2)))<=5
 ) THEN RAISE EXCEPTION 'Driver location is not current or is more than 5 km from the supplier' USING ERRCODE='22023'; END IF;
 IF v_order.selected_vehicle_type IS NOT NULL AND v_order.selected_vehicle_type<>v_driver.vehicle_type THEN RAISE EXCEPTION 'The assigned vehicle must match the vehicle selected by the buyer' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_rule FROM public.marketplace_driver_pricing_rules WHERE vehicle_type=v_driver.vehicle_type AND is_active=true;
 IF NOT FOUND THEN RAISE EXCEPTION 'No active driver pricing is configured for this vehicle type' USING ERRCODE='22023'; END IF;
 v_distance:=GREATEST(COALESCE(p_distance_km,v_order.delivery_distance_km,0),0);
 IF v_distance<=0 OR v_distance>1000 THEN RAISE EXCEPTION 'A valid road delivery distance is required before assigning a driver' USING ERRCODE='22023'; END IF;
 v_is_rural:=v_distance>20;
 IF v_order.selected_vehicle_type IS NOT NULL THEN
  IF v_rule.max_load_kg IS NULL THEN RAISE EXCEPTION 'Vehicle payload capacity is not configured' USING ERRCODE='22023'; END IF;
  v_effective_capacity:=CASE WHEN v_driver.vehicle_capacity_kg IS NULL THEN v_rule.max_load_kg ELSE LEAST(v_rule.max_load_kg,v_driver.vehicle_capacity_kg) END;
  IF v_order.delivery_weight_kg IS NULL OR v_order.delivery_weight_kg>v_effective_capacity THEN RAISE EXCEPTION 'This driver vehicle cannot safely carry the order weight' USING ERRCODE='22023'; END IF;
  IF v_rule.max_volume_litres IS NOT NULL AND (v_order.delivery_volume_litres IS NULL OR v_order.delivery_volume_litres>v_rule.max_volume_litres) THEN
   RAISE EXCEPTION 'This driver vehicle does not have sufficient cargo volume for the order' USING ERRCODE='22023';
  END IF;
 END IF;
 v_multiplier:=CASE WHEN v_is_rural THEN v_rule.rural_return_multiplier ELSE 1 END;
 v_billable:=ROUND(v_distance*v_multiplier,3); v_return_km:=GREATEST(v_billable-v_distance,0);
 v_distance_fee:=ROUND(v_billable*v_rule.per_km_rate,2); v_quote:=GREATEST(v_rule.minimum_fee,ROUND(v_rule.base_fee+v_distance_fee,2));
 UPDATE public.delivery_assignments SET status='CANCELLED',failure_reason=COALESCE(failure_reason,'Reassigned'),updated_at=now()
 WHERE order_id=p_order_id AND status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED');
 INSERT INTO public.delivery_assignments(order_id,supplier_id,driver_id,assigned_by,assignment_notes,estimated_arrival_at,fee_to_driver,distance_km,
  vehicle_type_snapshot,base_fee,distance_fee,billable_distance_km,rural_return_km,rural_return_multiplier,pricing_snapshot)
 VALUES(p_order_id,v_supplier_id,p_driver_id,auth.uid(),nullif(btrim(coalesce(p_notes,'')),''),p_estimated_arrival_at,v_quote,v_distance,
  v_driver.vehicle_type,v_rule.base_fee,v_distance_fee,v_billable,v_return_km,v_multiplier,
  jsonb_build_object('vehicle_type',v_driver.vehicle_type,'base_fee',v_rule.base_fee,'per_km_rate',v_rule.per_km_rate,
   'minimum_fee',v_rule.minimum_fee,'outbound_distance_km',v_distance,'billable_distance_km',v_billable,
   'rural_return_km',v_return_km,'rural_return_multiplier',v_multiplier,'is_rural',v_is_rural,
   'currency',COALESCE(v_order.currency,'KES'),'buyer_selected_vehicle',v_order.selected_vehicle_type,
   'order_weight_kg',v_order.delivery_weight_kg,'order_volume_litres',v_order.delivery_volume_litres)
 ) RETURNING * INTO v_assignment;
 INSERT INTO public.delivery_events(assignment_id,order_id,event_type,detail)
 VALUES(v_assignment.id,p_order_id,'ASSIGNED',jsonb_build_object('driver_id',p_driver_id,'by',auth.uid(),'quoted_driver_earnings',v_quote,'billable_distance_km',v_billable,'is_rural',v_is_rural));
 PERFORM public.log_marketplace_audit('DELIVERY_ASSIGNED','delivery_assignment',v_assignment.id,v_supplier_id,NULL,
  jsonb_build_object('order_id',p_order_id,'driver_id',p_driver_id,'fee_to_driver',v_quote,'billable_distance_km',v_billable,'vehicle_type',v_driver.vehicle_type),p_notes);
 RETURN v_assignment;
END; $function$;

CREATE OR REPLACE FUNCTION public.create_driver_offer_for_paid_marketplace_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_driver public.delivery_drivers%ROWTYPE;v_rule public.marketplace_driver_pricing_rules%ROWTYPE;v_multiplier numeric:=1;v_base numeric:=0;v_distance_fee numeric:=0;
BEGIN
 IF NEW.status='PAID' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.fulfilment_method='DELIVERY' AND NEW.selected_driver_id IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.delivery_assignments WHERE order_id=NEW.id AND status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED')) THEN
  SELECT * INTO v_driver FROM public.delivery_drivers WHERE id=NEW.selected_driver_id FOR UPDATE;
  IF NOT FOUND OR NOT v_driver.is_active OR v_driver.verification_status<>'VERIFIED' OR v_driver.availability<>'AVAILABLE'
   OR NOT v_driver.accepts_location_tracking OR EXISTS(SELECT 1 FROM public.delivery_assignments WHERE driver_id=v_driver.id AND status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
   OR EXISTS(SELECT 1 FROM public.marketplace_driver_reservations WHERE driver_id=v_driver.id AND order_id<>NEW.id AND expires_at>now()) THEN
   RAISE EXCEPTION 'Selected driver became unavailable before payment was confirmed'; END IF;
  SELECT * INTO v_rule FROM public.marketplace_driver_pricing_rules WHERE vehicle_type=NEW.selected_vehicle_type AND is_active;
  v_multiplier:=CASE WHEN NEW.delivery_distance_km>20 THEN COALESCE(v_rule.rural_return_multiplier,1) ELSE 1 END;
  v_base:=COALESCE(v_rule.base_fee,0);v_distance_fee:=GREATEST(0,NEW.delivery_fee-v_base);
  INSERT INTO public.delivery_assignments(order_id,supplier_id,driver_id,assigned_by,status,assignment_notes,vehicle_type_snapshot,
   distance_km,fee_to_driver,base_fee,distance_fee,billable_distance_km,rural_return_km,rural_return_multiplier,pricing_snapshot,journey_stage,response_expires_at)
  VALUES(NEW.id,NEW.supplier_id,v_driver.id,NEW.buyer_user_id,'ASSIGNED','Buyer-selected driver offer; awaiting driver acceptance',
   NEW.selected_vehicle_type,NEW.delivery_distance_km,NEW.delivery_fee,v_base,v_distance_fee,NEW.delivery_distance_km*v_multiplier,
   CASE WHEN v_multiplier>1 THEN NEW.delivery_distance_km ELSE 0 END,v_multiplier,
   jsonb_build_object('source','BUYER_CHECKOUT','delivery_fee',NEW.delivery_fee,'vehicle_type',NEW.selected_vehicle_type,'road_distance_km',NEW.delivery_distance_km),
   'OFFERED',now()+interval '90 seconds');
  DELETE FROM public.marketplace_driver_reservations WHERE order_id=NEW.id;
 ELSIF NEW.status IN ('CANCELLED','REFUNDED') THEN
  UPDATE public.delivery_assignments SET status='CANCELLED', failure_reason=COALESCE(failure_reason,'Order cancelled before driver acceptance'), response_expires_at=now(), updated_at=now()
   WHERE order_id=NEW.id AND status='ASSIGNED' AND journey_stage='OFFERED';
  DELETE FROM public.marketplace_driver_reservations WHERE order_id=NEW.id;
 END IF;
 RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.transition_order_status(p_order_id uuid, p_new_status text, p_reason text DEFAULT NULL::text)
RETURNS public.marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.marketplace_orders;
  v_is_buyer boolean;
  v_is_supplier boolean;
  v_is_admin boolean;
  v_is_assigned_driver boolean;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_buyer := v_order.buyer_user_id = auth.uid();
  v_is_supplier := v_order.supplier_id = public.current_supplier_id();
  v_is_admin := public.is_platform_admin();
  v_is_assigned_driver := v_order.fulfilment_method = 'DELIVERY' AND EXISTS (
    SELECT 1 FROM public.delivery_assignments da
    WHERE da.order_id = p_order_id
      AND da.driver_id = public.current_driver_id()
      AND da.status = 'IN_TRANSIT'
      AND da.journey_stage = 'TO_BUYER'
  );

  IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin OR v_is_assigned_driver) THEN
    RAISE EXCEPTION 'You do not have access to this order' USING ERRCODE = '42501';
  END IF;

  IF v_order.status = 'PENDING_PAYMENT' AND p_new_status = 'PAID' THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only the payment system may mark an order paid' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PENDING_PAYMENT' AND p_new_status = 'CANCELLED' THEN
    IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PAID' AND p_new_status IN ('ACCEPTED', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may accept or cancel a paid order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'ACCEPTED' AND p_new_status IN ('PREPARING', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PREPARING' AND p_new_status IN ('DISPATCHED', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'DISPATCHED' AND p_new_status = 'OUT_FOR_DELIVERY' THEN
    IF NOT (v_is_supplier OR v_is_admin OR v_is_assigned_driver) THEN
      RAISE EXCEPTION 'Only the supplier or the assigned driver may dispatch this order after collection' USING ERRCODE = '42501';
    END IF;
  ELSIF v_order.status = 'DISPATCHED' AND p_new_status IN ('CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'OUT_FOR_DELIVERY' AND p_new_status IN ('DELIVERED', 'REFUND_PENDING', 'DISPUTED') THEN
    IF v_is_assigned_driver THEN
      RAISE EXCEPTION 'Drivers cannot change financial, refund or dispute statuses' USING ERRCODE = '42501';
    END IF;
    IF p_new_status = 'DELIVERED' AND NOT (v_is_supplier OR v_is_admin) THEN
      RAISE EXCEPTION 'Only the supplier or an administrator may confirm delivery' USING ERRCODE = '42501';
    END IF;
  ELSIF v_order.status = 'DELIVERED' AND p_new_status IN ('REFUND_PENDING', 'DISPUTED') THEN
    IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'REFUND_PENDING' AND p_new_status IN ('REFUNDED', 'DISPUTED') THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only an administrator may complete a refund' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'DISPUTED' AND p_new_status IN ('REFUND_PENDING', 'DELIVERED', 'CANCELLED') THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only an administrator may resolve a dispute' USING ERRCODE = '42501'; END IF;
  ELSE
    RAISE EXCEPTION 'Illegal order transition from % to %', v_order.status, p_new_status USING ERRCODE = '22023';
  END IF;

  IF p_new_status = 'DISPUTED' AND v_is_buyer AND NOT v_is_admin
    AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'Tell us what went wrong so we can look into it' USING ERRCODE = '22023';
  END IF;

  UPDATE public.marketplace_orders SET
    status = p_new_status,
    accepted_at = CASE WHEN p_new_status = 'ACCEPTED' THEN now() ELSE accepted_at END,
    dispatched_at = CASE WHEN p_new_status = 'DISPATCHED' THEN now() ELSE dispatched_at END,
    delivered_at = CASE WHEN p_new_status = 'DELIVERED' THEN now() ELSE delivered_at END,
    cancelled_at = CASE WHEN p_new_status = 'CANCELLED' THEN now() ELSE cancelled_at END,
    cancellation_reason = CASE WHEN p_new_status = 'CANCELLED' THEN p_reason ELSE cancellation_reason END,
    dispute_reason = CASE WHEN p_new_status = 'DISPUTED' THEN p_reason ELSE dispute_reason END,
    disputed_at = CASE WHEN p_new_status = 'DISPUTED' THEN now() ELSE disputed_at END,
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  IF p_new_status = 'CANCELLED' THEN
    PERFORM public.release_order_stock(p_order_id);
  END IF;

  PERFORM public.log_marketplace_audit(
    'ORDER_STATUS_CHANGED', 'marketplace_order', p_order_id, v_order.supplier_id,
    jsonb_build_object('status', NULL),
    jsonb_build_object('status', p_new_status),
    p_reason
  );

  RETURN v_order;
END;
$function$;

-- Private driver onboarding evidence, linked to the verified driver profile.
CREATE TABLE IF NOT EXISTS public.driver_kyc_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.delivery_drivers(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN ('national-id-front','national-id-back','driving-licence','vehicle-logbook','vehicle-photo')),
  storage_path text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS driver_kyc_documents_driver_idx ON public.driver_kyc_documents(driver_id, created_at);
ALTER TABLE public.driver_kyc_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_kyc_documents FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.driver_kyc_documents TO authenticated;
DROP POLICY IF EXISTS driver_kyc_documents_select_owner_or_admin ON public.driver_kyc_documents;
CREATE POLICY driver_kyc_documents_select_owner_or_admin ON public.driver_kyc_documents
 FOR SELECT TO authenticated USING (
   uploaded_by = (SELECT auth.uid()) OR public.is_platform_admin()
 );
DROP POLICY IF EXISTS driver_kyc_documents_insert_owner ON public.driver_kyc_documents;
CREATE POLICY driver_kyc_documents_insert_owner ON public.driver_kyc_documents
 FOR INSERT TO authenticated WITH CHECK (
   uploaded_by = (SELECT auth.uid())
   AND EXISTS (SELECT 1 FROM public.delivery_drivers d WHERE d.id=driver_id AND d.user_id=(SELECT auth.uid()))
   AND (storage_path LIKE (SELECT auth.uid())::text || '/%')
 );
