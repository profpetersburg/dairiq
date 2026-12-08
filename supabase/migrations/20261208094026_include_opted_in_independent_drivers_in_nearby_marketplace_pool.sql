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
   JOIN LATERAL (SELECT u.latitude,u.longitude,u.recorded_at FROM public.delivery_location_updates u
     WHERE u.driver_id=d.id AND u.consent_granted=true AND u.recorded_at>now()-interval '30 minutes'
     ORDER BY u.recorded_at DESC LIMIT 1) loc ON true
   LEFT JOIN LATERAL (SELECT da.id AS active_assignment_id FROM public.delivery_assignments da
     WHERE da.driver_id=d.id AND da.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED')
     ORDER BY da.created_at DESC LIMIT 1) a ON true
   WHERE r.is_active AND r.max_load_kg IS NOT NULL AND d.is_active AND d.verification_status='VERIFIED'
     AND d.vehicle_type=r.vehicle_type
     AND (EXISTS(SELECT 1 FROM public.supplier_driver_relationships rel WHERE rel.supplier_id=p_supplier_id AND rel.driver_id=d.id AND rel.status='ACTIVE') OR d.onboarding_route='SELF_REGISTERED')
     AND (d.vehicle_capacity_kg IS NULL OR d.vehicle_capacity_kg>=v_weight)
     AND r.max_load_kg>=v_weight
     AND (r.max_volume_litres IS NULL OR (v_missing_volume=0 AND r.max_volume_litres>=v_volume))
     AND 6371*2*asin(sqrt(power(sin(radians(loc.latitude-s.location_lat)/2),2)
       +cos(radians(s.location_lat))*cos(radians(loc.latitude))*power(sin(radians(loc.longitude-s.location_lng)/2),2)))<=5
     AND ((a.active_assignment_id IS NULL AND d.availability='AVAILABLE') OR a.active_assignment_id IS NOT NULL)
   GROUP BY r.vehicle_type,r.minimum_fee,r.base_fee,r.per_km_rate,r.rural_return_multiplier,r.max_load_kg,r.max_volume_litres
 ) q;
 RETURN jsonb_build_object('measurementsComplete',true,'weightKg',round(v_weight,3),
   'volumeLitres',CASE WHEN v_missing_volume=0 THEN round(v_volume,3) ELSE null END,
   'volumeMeasurementsComplete',v_missing_volume=0,'vehicles',v_options);
END; $function$;

CREATE OR REPLACE FUNCTION public.create_marketplace_order(p_supplier_id uuid, p_items jsonb, p_delivery_address text, p_delivery_zone_id uuid, p_delivery_lat double precision, p_delivery_lng double precision, p_delivery_instructions text, p_farm_id uuid, p_fulfilment_method text, p_route_quote_id uuid, p_selected_vehicle_type text)
 RETURNS marketplace_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 v_order public.marketplace_orders%ROWTYPE; v_quote public.marketplace_route_quotes%ROWTYPE;
 v_rule public.marketplace_driver_pricing_rules%ROWTYPE; v_weight numeric:=0; v_volume numeric:=0;
 v_missing_weight integer:=0; v_missing_volume integer:=0; v_delivery_fee numeric:=0;
 v_multiplier numeric:=1; v_is_rural boolean:=false; v_basis numeric:=0; v_commission numeric:=0; v_commission_cap numeric;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'You must be signed in to place an order' USING ERRCODE='42501'; END IF;
 IF p_fulfilment_method NOT IN ('DELIVERY','COLLECTION') THEN RAISE EXCEPTION 'Choose delivery or self-collection' USING ERRCODE='22023'; END IF;
 IF p_fulfilment_method='COLLECTION' THEN
  IF p_route_quote_id IS NOT NULL OR p_delivery_zone_id IS NOT NULL OR p_selected_vehicle_type IS NOT NULL THEN RAISE EXCEPTION 'Collection orders cannot have a delivery route, zone or vehicle' USING ERRCODE='22023'; END IF;
  v_order:=public.create_marketplace_order(p_supplier_id,p_items,NULL,NULL,NULL,NULL,NULL,p_farm_id);
  UPDATE public.marketplace_orders SET fulfilment_method='COLLECTION',delivery_fee=0,delivery_distance_km=NULL,delivery_address=NULL,
   delivery_lat=NULL,delivery_lng=NULL,delivery_instructions=NULL,selected_vehicle_type=NULL,delivery_weight_kg=NULL,
   delivery_volume_litres=NULL,total_amount=subtotal,updated_at=now() WHERE id=v_order.id RETURNING * INTO v_order;
  RETURN v_order;
 END IF;
 IF p_selected_vehicle_type NOT IN ('BICYCLE','MOTORBIKE','PICKUP','VAN','LORRY') OR p_route_quote_id IS NULL
   OR NULLIF(btrim(COALESCE(p_delivery_address,'')),'') IS NULL OR p_delivery_lat IS NULL OR p_delivery_lng IS NULL THEN
  RAISE EXCEPTION 'Delivery requires an address, location, route quote and selected vehicle' USING ERRCODE='22023';
 END IF;
 SELECT * INTO v_quote FROM public.marketplace_route_quotes WHERE id=p_route_quote_id AND buyer_user_id=auth.uid()
  AND supplier_id=p_supplier_id AND delivery_zone_id IS NULL AND used_at IS NULL AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'The delivery quote has expired. Please calculate the route again.' USING ERRCODE='22023'; END IF;
 IF abs(p_delivery_lat-v_quote.destination_lat)>0.0005 OR abs(p_delivery_lng-v_quote.destination_lng)>0.0005 THEN
  RAISE EXCEPTION 'The delivery location changed. Please recalculate the route.' USING ERRCODE='22023'; END IF;
 SELECT count(*) FILTER(WHERE sp.unit_weight_kg IS NULL),count(*) FILTER(WHERE sp.unit_volume_litres IS NULL),
  COALESCE(sum(sp.unit_weight_kg*(x.item->>'quantity')::numeric),0),COALESCE(sum(sp.unit_volume_litres*(x.item->>'quantity')::numeric),0)
 INTO v_missing_weight,v_missing_volume,v_weight,v_volume
 FROM jsonb_array_elements(p_items) x(item) JOIN public.supplier_products sp ON sp.id=(x.item->>'product_id')::uuid
 WHERE sp.supplier_id=p_supplier_id AND sp.is_active AND sp.is_published;
 IF v_missing_weight>0 THEN RAISE EXCEPTION 'Product weight is missing. The supplier must update the catalogue before delivery can be purchased.' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_rule FROM public.marketplace_driver_pricing_rules WHERE vehicle_type=p_selected_vehicle_type AND is_active
  AND max_load_kg IS NOT NULL AND max_load_kg>=v_weight
  AND (max_volume_litres IS NULL OR (v_missing_volume=0 AND max_volume_litres>=v_volume));
 IF NOT FOUND THEN RAISE EXCEPTION 'The selected vehicle cannot safely carry this order or its capacity is not configured.' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.supplier_driver_relationships rel JOIN public.delivery_drivers d ON d.id=rel.driver_id
  JOIN public.suppliers s ON s.id=p_supplier_id
  JOIN LATERAL(SELECT u.latitude,u.longitude FROM public.delivery_location_updates u WHERE u.driver_id=d.id
   AND u.consent_granted=true AND u.recorded_at>now()-interval '30 minutes' ORDER BY u.recorded_at DESC LIMIT 1) loc ON true
  LEFT JOIN LATERAL(SELECT da.id FROM public.delivery_assignments da WHERE da.driver_id=d.id
   AND da.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED') ORDER BY da.created_at DESC LIMIT 1) active ON true
  WHERE (EXISTS(SELECT 1 FROM public.supplier_driver_relationships rel WHERE rel.supplier_id=p_supplier_id AND rel.driver_id=d.id AND rel.status='ACTIVE') OR d.onboarding_route='SELF_REGISTERED') AND d.vehicle_type=p_selected_vehicle_type
   AND d.is_active AND d.verification_status='VERIFIED'
   AND (d.vehicle_capacity_kg IS NULL OR d.vehicle_capacity_kg>=v_weight)
   AND ((active.id IS NULL AND d.availability='AVAILABLE') OR active.id IS NOT NULL)
   AND 6371*2*asin(sqrt(power(sin(radians(loc.latitude-s.location_lat)/2),2)
    +cos(radians(s.location_lat))*cos(radians(loc.latitude))*power(sin(radians(loc.longitude-s.location_lng)/2),2)))<=5
 ) THEN RAISE EXCEPTION 'That vehicle is no longer available near the supplier. Refresh the vehicle options.' USING ERRCODE='22023'; END IF;
 v_order:=public.create_marketplace_order(p_supplier_id,p_items,p_delivery_address,NULL,v_quote.destination_lat,v_quote.destination_lng,p_delivery_instructions,p_farm_id);
 UPDATE public.marketplace_order_items oi SET unit_weight_kg_snapshot=sp.unit_weight_kg,unit_volume_litres_snapshot=sp.unit_volume_litres
 FROM public.supplier_products sp WHERE oi.order_id=v_order.id AND oi.product_id=sp.id;
 v_is_rural:=v_quote.road_distance_km>20; v_multiplier:=CASE WHEN v_is_rural THEN v_rule.rural_return_multiplier ELSE 1 END;
 v_delivery_fee:=GREATEST(v_rule.minimum_fee,ROUND(v_rule.base_fee+(v_quote.road_distance_km*v_multiplier)*v_rule.per_km_rate,2));
 v_basis:=CASE WHEN v_order.commission_basis='PRODUCT_SUBTOTAL_PLUS_DELIVERY' THEN v_order.subtotal+v_delivery_fee ELSE v_order.subtotal END;
 v_commission:=ROUND(v_basis*COALESCE(v_order.commission_pct,0)/100.0,2);
 SELECT max_commission_amount INTO v_commission_cap FROM public.marketplace_commission_configs
 WHERE (supplier_id=p_supplier_id OR supplier_id IS NULL) AND effective_from<=now() AND (effective_to IS NULL OR effective_to>now())
 ORDER BY (supplier_id IS NOT NULL) DESC,effective_from DESC LIMIT 1;
 IF v_commission_cap IS NOT NULL THEN v_commission:=LEAST(v_commission,v_commission_cap); END IF;
 UPDATE public.marketplace_orders SET fulfilment_method='DELIVERY',delivery_distance_km=v_quote.road_distance_km,
  delivery_fee=v_delivery_fee,total_amount=subtotal+v_delivery_fee,commission_amount=v_commission,
  supplier_payable=GREATEST(subtotal-v_commission,0),selected_vehicle_type=p_selected_vehicle_type,
  delivery_weight_kg=v_weight,delivery_volume_litres=CASE WHEN v_missing_volume=0 THEN v_volume ELSE NULL END,
  delivery_zone_id=NULL,updated_at=now() WHERE id=v_order.id RETURNING * INTO v_order;
 UPDATE public.marketplace_route_quotes SET used_at=now() WHERE id=v_quote.id;
 RETURN v_order;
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
END; $function$;

CREATE OR REPLACE FUNCTION public.preview_driver_delivery_quote(p_order_id uuid, p_driver_id uuid, p_distance_km numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 v_supplier_id uuid:=public.current_supplier_id(); v_order public.marketplace_orders%ROWTYPE;
 v_driver public.delivery_drivers%ROWTYPE; v_rule public.marketplace_driver_pricing_rules%ROWTYPE;
 v_is_rural boolean:=false; v_multiplier numeric:=1; v_billable numeric; v_return_km numeric;
 v_distance_fee numeric; v_quote numeric; v_capacity numeric;
BEGIN
 IF v_supplier_id IS NULL THEN RAISE EXCEPTION 'Only a supplier may preview a delivery quote' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id AND supplier_id=v_supplier_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO v_driver FROM public.delivery_drivers WHERE id=p_driver_id;
 IF NOT FOUND OR v_driver.verification_status<>'VERIFIED' OR NOT v_driver.is_active THEN RAISE EXCEPTION 'Driver is not verified and active' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.supplier_driver_relationships WHERE supplier_id=v_supplier_id AND driver_id=p_driver_id AND status='ACTIVE') AND v_driver.onboarding_route<>'SELF_REGISTERED' THEN
  RAISE EXCEPTION 'Driver is not linked to this supplier' USING ERRCODE='42501';
 END IF;
 IF v_order.selected_vehicle_type IS NOT NULL AND v_order.selected_vehicle_type<>v_driver.vehicle_type THEN RAISE EXCEPTION 'Driver vehicle does not match the buyer-selected vehicle' USING ERRCODE='22023'; END IF;
 IF p_distance_km IS NULL OR p_distance_km<=0 OR p_distance_km>1000 THEN RAISE EXCEPTION 'Enter a valid road distance between 0 and 1,000 km' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_rule FROM public.marketplace_driver_pricing_rules WHERE vehicle_type=v_driver.vehicle_type AND is_active=true;
 IF NOT FOUND THEN RAISE EXCEPTION 'No active pricing for this vehicle type' USING ERRCODE='22023'; END IF;
 IF v_order.selected_vehicle_type IS NOT NULL THEN
  IF v_rule.max_load_kg IS NULL THEN RAISE EXCEPTION 'Vehicle payload capacity is not configured' USING ERRCODE='22023'; END IF;
  v_capacity:=CASE WHEN v_driver.vehicle_capacity_kg IS NULL THEN v_rule.max_load_kg ELSE LEAST(v_rule.max_load_kg,v_driver.vehicle_capacity_kg) END;
  IF v_order.delivery_weight_kg IS NULL OR v_order.delivery_weight_kg>v_capacity THEN RAISE EXCEPTION 'Driver vehicle cannot safely carry this order weight' USING ERRCODE='22023'; END IF;
  IF v_rule.max_volume_litres IS NOT NULL AND (v_order.delivery_volume_litres IS NULL OR v_order.delivery_volume_litres>v_rule.max_volume_litres) THEN
   RAISE EXCEPTION 'Driver vehicle does not have sufficient cargo volume' USING ERRCODE='22023';
  END IF;
 END IF;
 v_is_rural:=p_distance_km>20;
 v_multiplier:=CASE WHEN v_is_rural THEN v_rule.rural_return_multiplier ELSE 1 END;
 v_billable:=ROUND(p_distance_km*v_multiplier,3); v_return_km:=GREATEST(v_billable-p_distance_km,0);
 v_distance_fee:=ROUND(v_billable*v_rule.per_km_rate,2);
 v_quote:=GREATEST(v_rule.minimum_fee,ROUND(v_rule.base_fee+v_distance_fee,2));
 RETURN jsonb_build_object('vehicle_type',v_driver.vehicle_type,'base_fee',v_rule.base_fee,'per_km_rate',v_rule.per_km_rate,
  'minimum_fee',v_rule.minimum_fee,'outbound_distance_km',p_distance_km,'billable_distance_km',v_billable,
  'rural_return_km',v_return_km,'rural_return_multiplier',v_multiplier,'is_rural',v_is_rural,
  'distance_fee',v_distance_fee,'fee_to_driver',v_quote,'currency',COALESCE(v_order.currency,'KES'));
END; $function$;

CREATE OR REPLACE FUNCTION public.supplier_nearby_drivers()
 RETURNS TABLE(driver_id uuid, relationship_id uuid, full_name text, phone text, email text, vehicle_type text, vehicle_registration text, verification_status text, availability text, relationship_status text, completed_deliveries integer, live_assignments integer, accepts_location_tracking boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
SELECT d.id,r.id,d.full_name,d.phone,d.email,d.vehicle_type,d.vehicle_registration,d.verification_status,d.availability,
 'ACTIVE'::text,d.completed_deliveries,
 (SELECT count(*)::integer FROM public.delivery_assignments a WHERE a.driver_id=d.id AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))::integer,
 d.accepts_location_tracking
FROM public.supplier_driver_relationships r JOIN public.delivery_drivers d ON d.id=r.driver_id
JOIN public.suppliers s ON s.id=public.current_supplier_id()
WHERE r.supplier_id=public.current_supplier_id() AND r.status='ACTIVE'
 AND d.verification_status='VERIFIED' AND d.is_active AND d.availability='AVAILABLE'
 AND NOT EXISTS(SELECT 1 FROM public.delivery_assignments a WHERE a.driver_id=d.id AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
 AND EXISTS(SELECT 1 FROM public.delivery_location_updates u WHERE u.driver_id=d.id AND u.consent_granted=true
  AND u.recorded_at>now()-interval '30 minutes'
  AND u.recorded_at=(SELECT max(u2.recorded_at) FROM public.delivery_location_updates u2 WHERE u2.driver_id=d.id AND u2.consent_granted=true)
  AND 6371*2*asin(sqrt(power(sin(radians(u.latitude-s.location_lat)/2),2)+cos(radians(s.location_lat))*cos(radians(u.latitude))*power(sin(radians(u.longitude-s.location_lng)/2),2)))<=5)
UNION ALL
SELECT d.id,NULL::uuid,d.full_name,d.phone,d.email,d.vehicle_type,d.vehicle_registration,d.verification_status,d.availability,
 'MARKETPLACE_POOL'::text,d.completed_deliveries,
 (SELECT count(*)::integer FROM public.delivery_assignments a WHERE a.driver_id=d.id AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))::integer,
 d.accepts_location_tracking
FROM public.delivery_drivers d JOIN public.suppliers s ON s.id=public.current_supplier_id()
WHERE d.onboarding_route='SELF_REGISTERED' AND d.verification_status='VERIFIED' AND d.is_active AND d.availability='AVAILABLE'
 AND NOT EXISTS(SELECT 1 FROM public.supplier_driver_relationships r WHERE r.supplier_id=public.current_supplier_id() AND r.driver_id=d.id AND r.status='ACTIVE')
 AND NOT EXISTS(SELECT 1 FROM public.delivery_assignments a WHERE a.driver_id=d.id AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
 AND EXISTS(SELECT 1 FROM public.delivery_location_updates u WHERE u.driver_id=d.id AND u.consent_granted=true
  AND u.recorded_at>now()-interval '30 minutes'
  AND u.recorded_at=(SELECT max(u2.recorded_at) FROM public.delivery_location_updates u2 WHERE u2.driver_id=d.id AND u2.consent_granted=true)
  AND 6371*2*asin(sqrt(power(sin(radians(u.latitude-s.location_lat)/2),2)+cos(radians(s.location_lat))*cos(radians(u.latitude))*power(sin(radians(u.longitude-s.location_lng)/2),2)))<=5)
ORDER BY full_name;
$function$;
REVOKE ALL ON FUNCTION public.supplier_nearby_drivers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.supplier_nearby_drivers() TO authenticated;
