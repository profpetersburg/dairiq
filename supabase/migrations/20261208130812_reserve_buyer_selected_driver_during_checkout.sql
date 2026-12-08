
CREATE TABLE IF NOT EXISTS public.marketplace_driver_reservations(
 order_id uuid PRIMARY KEY REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
 driver_id uuid NOT NULL REFERENCES public.delivery_drivers(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS marketplace_driver_reservations_driver_expiry_idx ON public.marketplace_driver_reservations(driver_id,expires_at);
ALTER TABLE public.marketplace_driver_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_driver_reservations FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.marketplace_available_drivers(p_supplier_id uuid,p_items jsonb,p_road_distance_km numeric,p_vehicle_type text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_weight numeric:=0;v_volume numeric:=0;v_missing_weight integer:=0;v_missing_volume integer:=0;v_drivers jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 IF p_road_distance_km IS NULL OR p_road_distance_km<=0 OR p_road_distance_km>1000 OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'A valid route and basket are required' USING ERRCODE='22023'; END IF;
 DELETE FROM public.marketplace_driver_reservations WHERE expires_at<=now();
 SELECT count(*) FILTER(WHERE sp.unit_weight_kg IS NULL),count(*) FILTER(WHERE sp.unit_volume_litres IS NULL),
  COALESCE(sum(sp.unit_weight_kg*(x.item->>'quantity')::numeric),0),COALESCE(sum(sp.unit_volume_litres*(x.item->>'quantity')::numeric),0)
 INTO v_missing_weight,v_missing_volume,v_weight,v_volume FROM jsonb_array_elements(p_items) x(item)
 JOIN public.supplier_products sp ON sp.id=(x.item->>'product_id')::uuid WHERE sp.supplier_id=p_supplier_id AND sp.is_active AND sp.is_published;
 IF v_missing_weight>0 THEN RETURN jsonb_build_object('drivers','[]'::jsonb,'message','Product weights are incomplete.'); END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('driverId',d.id,'driverName',d.full_name,'vehicleType',d.vehicle_type,'vehicleRegistration',d.vehicle_registration,
  'rating',d.rating_avg,'ratingCount',d.rating_count,'completedDeliveries',d.completed_deliveries,
  'maxLoadKg',LEAST(COALESCE(d.vehicle_capacity_kg,r.max_load_kg),r.max_load_kg),
  'deliveryFee',GREATEST(r.minimum_fee,ROUND(r.base_fee+(p_road_distance_km*CASE WHEN p_road_distance_km>20 THEN r.rural_return_multiplier ELSE 1 END)*r.per_km_rate,2)),
  'availabilityLabel','Available nearby') ORDER BY d.rating_avg DESC NULLS LAST,d.completed_deliveries DESC),'[]'::jsonb)
 INTO v_drivers FROM public.delivery_drivers d JOIN public.marketplace_driver_pricing_rules r ON r.vehicle_type=d.vehicle_type AND r.is_active
 JOIN public.suppliers s ON s.id=p_supplier_id
 JOIN LATERAL(SELECT live.latitude,live.longitude,live.recorded_at FROM (
  SELECT u.latitude,u.longitude,u.recorded_at FROM public.delivery_location_updates u WHERE u.driver_id=d.id AND u.consent_granted AND u.recorded_at>now()-interval '30 minutes'
  UNION ALL SELECT pr.latitude,pr.longitude,pr.recorded_at FROM public.delivery_driver_presence pr WHERE pr.driver_id=d.id AND pr.recorded_at>now()-interval '5 minutes'
 ) live ORDER BY live.recorded_at DESC LIMIT 1) loc ON true
 WHERE d.is_active AND d.verification_status='VERIFIED' AND d.accepts_location_tracking AND (p_vehicle_type IS NULL OR d.vehicle_type=p_vehicle_type)
  AND (EXISTS(SELECT 1 FROM public.supplier_driver_relationships rel WHERE rel.supplier_id=p_supplier_id AND rel.driver_id=d.id AND rel.status='ACTIVE') OR d.onboarding_route='SELF_REGISTERED')
  AND d.availability='AVAILABLE' AND d.vehicle_capacity_kg>=v_weight AND r.max_load_kg>=v_weight
  AND (r.max_volume_litres IS NULL OR (v_missing_volume=0 AND r.max_volume_litres>=v_volume))
  AND 6371*2*asin(sqrt(power(sin(radians(loc.latitude-s.location_lat)/2),2)+cos(radians(s.location_lat))*cos(radians(loc.latitude))*power(sin(radians(loc.longitude-s.location_lng)/2),2)))<=5
  AND NOT EXISTS(SELECT 1 FROM public.delivery_assignments a WHERE a.driver_id=d.id AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
  AND NOT EXISTS(SELECT 1 FROM public.marketplace_driver_reservations res WHERE res.driver_id=d.id AND res.expires_at>now());
 RETURN jsonb_build_object('drivers',v_drivers);
END; $function$;
REVOKE ALL ON FUNCTION public.marketplace_available_drivers(uuid,jsonb,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.marketplace_available_drivers(uuid,jsonb,numeric,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_marketplace_order(p_supplier_id uuid,p_items jsonb,p_delivery_address text,p_delivery_zone_id uuid,
 p_delivery_lat double precision,p_delivery_lng double precision,p_delivery_instructions text,p_farm_id uuid,p_fulfilment_method text,
 p_route_quote_id uuid,p_selected_vehicle_type text,p_selected_driver_id uuid)
RETURNS public.marketplace_orders LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_order public.marketplace_orders%ROWTYPE;v_driver public.delivery_drivers%ROWTYPE;v_options jsonb;
BEGIN
 DELETE FROM public.marketplace_driver_reservations WHERE expires_at<=now();
 IF p_fulfilment_method='DELIVERY' THEN
  SELECT * INTO v_driver FROM public.delivery_drivers WHERE id=p_selected_driver_id AND vehicle_type=p_selected_vehicle_type
   AND is_active AND verification_status='VERIFIED' AND availability='AVAILABLE' AND accepts_location_tracking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The selected driver is no longer available. Refresh driver options.' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.delivery_assignments WHERE driver_id=p_selected_driver_id AND status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
   OR EXISTS(SELECT 1 FROM public.marketplace_driver_reservations WHERE driver_id=p_selected_driver_id AND expires_at>now()) THEN
   RAISE EXCEPTION 'The selected driver has just been reserved or accepted another delivery. Choose another driver.' USING ERRCODE='23505'; END IF;
 END IF;
 v_order:=public.create_marketplace_order(p_supplier_id,p_items,p_delivery_address,p_delivery_zone_id,p_delivery_lat,p_delivery_lng,
  p_delivery_instructions,p_farm_id,p_fulfilment_method,p_route_quote_id,p_selected_vehicle_type);
 IF p_fulfilment_method='DELIVERY' THEN
  v_options:=public.marketplace_available_drivers(p_supplier_id,p_items,v_order.delivery_distance_km,p_selected_vehicle_type);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(v_options->'drivers','[]'::jsonb)) x WHERE x->>'driverId'=p_selected_driver_id::text) THEN
   RAISE EXCEPTION 'The selected driver no longer meets proximity, capacity or availability rules. Refresh options.' USING ERRCODE='22023'; END IF;
  INSERT INTO public.marketplace_driver_reservations(order_id,driver_id,expires_at) VALUES(v_order.id,p_selected_driver_id,now()+interval '15 minutes');
  UPDATE public.marketplace_orders SET selected_driver_id=p_selected_driver_id WHERE id=v_order.id RETURNING * INTO v_order;
 END IF;
 RETURN v_order;
END; $function$;
REVOKE ALL ON FUNCTION public.create_marketplace_order(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_marketplace_order(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text,uuid) TO authenticated;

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
  DELETE FROM public.marketplace_driver_reservations WHERE order_id=NEW.id;
 END IF;
 RETURN NEW;
END; $function$;
REVOKE ALL ON FUNCTION public.create_driver_offer_for_paid_marketplace_order() FROM PUBLIC,anon,authenticated;
