-- Destination-aware vehicle options avoid showing vehicles that have no route-compatible Homeward driver.
DO $$
DECLARE v_def text; v_new text;
BEGIN
  v_def:=pg_get_functiondef('public.marketplace_delivery_vehicle_options(uuid,jsonb,numeric)'::regprocedure);
  v_new:=replace(v_def,
    'CREATE OR REPLACE FUNCTION public.marketplace_delivery_vehicle_options(p_supplier_id uuid, p_items jsonb, p_road_distance_km numeric)',
    'CREATE OR REPLACE FUNCTION public.marketplace_delivery_vehicle_options_for_destination(p_supplier_id uuid, p_items jsonb, p_road_distance_km numeric, p_delivery_lat double precision, p_delivery_lng double precision)');
  v_new:=replace(v_new,
    'IF p_road_distance_km IS NULL OR p_road_distance_km<=0 OR p_road_distance_km>1000 THEN',
    'IF p_delivery_lat IS NULL OR p_delivery_lng IS NULL OR p_delivery_lat NOT BETWEEN -90 AND 90 OR p_delivery_lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION ''A valid delivery destination is required'' USING ERRCODE=''22023''; END IF;'||E'\n IF p_road_distance_km IS NULL OR p_road_distance_km<=0 OR p_road_distance_km>1000 THEN');
  v_new:=replace(v_new,
    'AND 6371*2*asin(sqrt(power(sin(radians(loc.latitude-s.location_lat)/2),2)',
    'AND public.driver_homeward_route_eligible(d.id,loc.latitude,loc.longitude,s.location_lat,s.location_lng,p_delivery_lat,p_delivery_lng,p_road_distance_km)'||E'\n     AND 6371*2*asin(sqrt(power(sin(radians(loc.latitude-s.location_lat)/2),2)');
  IF v_new=v_def OR position('marketplace_delivery_vehicle_options_for_destination' in v_new)=0
     OR position('driver_homeward_route_eligible' in v_new)=0 THEN
    RAISE EXCEPTION 'Could not create destination-aware vehicle options';
  END IF;
  EXECUTE v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.marketplace_delivery_vehicle_options_for_destination(uuid,jsonb,numeric,double precision,double precision) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.marketplace_delivery_vehicle_options_for_destination(uuid,jsonb,numeric,double precision,double precision) TO authenticated;