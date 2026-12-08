CREATE OR REPLACE FUNCTION public.create_marketplace_order(
 p_supplier_id uuid,p_items jsonb,p_delivery_address text,p_delivery_zone_id uuid,
 p_delivery_lat double precision,p_delivery_lng double precision,p_delivery_instructions text,p_farm_id uuid,p_fulfilment_method text,
 p_route_quote_id uuid,p_selected_vehicle_type text,p_selected_driver_id uuid
)
RETURNS public.marketplace_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
 v_order public.marketplace_orders%ROWTYPE;
 v_options jsonb;
 v_driver_id uuid;
BEGIN
 IF auth.uid() IS NULL THEN
  RAISE EXCEPTION 'You must be signed in to place an order' USING ERRCODE='42501';
 END IF;
 IF p_fulfilment_method='DELIVERY' AND p_selected_driver_id IS NOT NULL THEN
  RAISE EXCEPTION 'Driver matching is automatic. Select a vehicle type only.' USING ERRCODE='22023';
 END IF;
 DELETE FROM public.marketplace_driver_reservations WHERE expires_at<=now();
 v_order:=public.create_marketplace_order(
  p_supplier_id,p_items,p_delivery_address,p_delivery_zone_id,p_delivery_lat,p_delivery_lng,
  p_delivery_instructions,p_farm_id,p_fulfilment_method,p_route_quote_id,p_selected_vehicle_type
 );
 IF p_fulfilment_method='DELIVERY' THEN
  v_options:=public.marketplace_available_drivers(p_supplier_id,p_items,v_order.delivery_distance_km,p_selected_vehicle_type);
  SELECT d.id INTO v_driver_id
  FROM jsonb_array_elements(COALESCE(v_options->'drivers','[]'::jsonb)) AS candidate(value)
  JOIN public.delivery_drivers d ON d.id=(candidate.value->>'driverId')::uuid
  JOIN public.suppliers s ON s.id=p_supplier_id
  JOIN LATERAL (
   SELECT live.latitude,live.longitude,live.recorded_at FROM (
    SELECT u.latitude,u.longitude,u.recorded_at FROM public.delivery_location_updates u
    WHERE u.driver_id=d.id AND u.consent_granted=true AND u.recorded_at>now()-interval '30 minutes'
    UNION ALL
    SELECT pr.latitude,pr.longitude,pr.recorded_at FROM public.delivery_driver_presence pr
    WHERE pr.driver_id=d.id AND pr.recorded_at>now()-interval '5 minutes'
   ) live ORDER BY live.recorded_at DESC LIMIT 1
  ) loc ON true
  WHERE d.is_active AND d.verification_status='VERIFIED' AND d.availability='AVAILABLE'
   AND d.accepts_location_tracking=true
   AND NOT EXISTS (SELECT 1 FROM public.delivery_assignments a WHERE a.driver_id=d.id AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
   AND NOT EXISTS (SELECT 1 FROM public.marketplace_driver_reservations r WHERE r.driver_id=d.id AND r.expires_at>now())
  ORDER BY 6371*2*asin(sqrt(
    power(sin(radians(loc.latitude-s.location_lat)/2),2)
    +cos(radians(s.location_lat))*cos(radians(loc.latitude))*power(sin(radians(loc.longitude-s.location_lng)/2),2)
   )) ASC,d.rating_avg DESC NULLS LAST,d.completed_deliveries DESC,d.created_at ASC
  FOR UPDATE OF d SKIP LOCKED LIMIT 1;
  IF v_driver_id IS NULL THEN
   RAISE EXCEPTION 'No suitable driver is currently available. Please try another vehicle or choose collection.' USING ERRCODE='23505';
  END IF;
  INSERT INTO public.marketplace_driver_reservations(order_id,driver_id,expires_at)
  VALUES(v_order.id,v_driver_id,now()+interval '15 minutes');
  UPDATE public.marketplace_orders SET selected_driver_id=v_driver_id,updated_at=now()
  WHERE id=v_order.id RETURNING * INTO v_order;
 END IF;
 RETURN v_order;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_marketplace_order(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_marketplace_order(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text,uuid) TO authenticated;
