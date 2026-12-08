CREATE OR REPLACE FUNCTION public.assign_order_to_driver(
 p_order_id uuid,p_driver_id uuid,p_notes text DEFAULT NULL,p_estimated_arrival_at timestamptz DEFAULT NULL,
 p_fee_to_driver numeric DEFAULT NULL,p_distance_km numeric DEFAULT NULL
) RETURNS public.delivery_assignments LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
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
 IF NOT EXISTS(SELECT 1 FROM public.supplier_driver_relationships WHERE supplier_id=v_supplier_id AND driver_id=p_driver_id AND status='ACTIVE') THEN RAISE EXCEPTION 'This driver is not linked to your supplier account' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.delivery_assignments WHERE driver_id=p_driver_id AND order_id<>p_order_id AND status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED')) THEN
  RAISE EXCEPTION 'This driver is still completing another delivery and cannot be assigned yet' USING ERRCODE='22023';
 END IF;
 IF v_driver.availability<>'AVAILABLE' THEN RAISE EXCEPTION 'This driver is not marked available for a new delivery' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.delivery_location_updates u JOIN public.suppliers s ON s.id=v_supplier_id
  WHERE u.driver_id=p_driver_id AND u.consent_granted=true AND u.recorded_at>now()-interval '30 minutes'
   AND 6371*2*asin(sqrt(power(sin(radians(u.latitude-s.location_lat)/2),2)
    +cos(radians(s.location_lat))*cos(radians(u.latitude))*power(sin(radians(u.longitude-s.location_lng)/2),2)))<=5
   AND u.recorded_at=(SELECT max(u2.recorded_at) FROM public.delivery_location_updates u2 WHERE u2.driver_id=p_driver_id AND u2.consent_granted=true)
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
END; $$;
