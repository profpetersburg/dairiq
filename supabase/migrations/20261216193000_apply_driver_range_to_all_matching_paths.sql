-- Centralise effective request range and Homeward route-fit rules across every matching path.
CREATE OR REPLACE FUNCTION public.effective_driver_request_radius_km(p_driver_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path=public
AS $$
  SELECT LEAST(
    COALESCE(cfg.driver_request_radius_max_km,50),
    GREATEST(
      COALESCE(cfg.driver_request_radius_min_km,1),
      COALESCE(
        pref.request_radius_km,
        CASE WHEN COALESCE(cfg.allow_driver_request_radius_override,true)
          THEN pref.driver_request_radius_km ELSE NULL END,
        cfg.driver_request_radius_default_km,
        10
      )
    )
  )
  FROM (SELECT driver_request_radius_default_km,driver_request_radius_min_km,
               driver_request_radius_max_km,allow_driver_request_radius_override
        FROM public.marketplace_delivery_settings WHERE id=true) cfg
  LEFT JOIN public.delivery_driver_preferences pref ON pref.driver_id=p_driver_id;
$$;

CREATE OR REPLACE FUNCTION public.driver_homeward_route_eligible(
  p_driver_id uuid,
  p_driver_lat double precision,
  p_driver_lng double precision,
  p_supplier_lat double precision,
  p_supplier_lng double precision,
  p_buyer_lat double precision,
  p_buyer_lng double precision,
  p_supplier_to_buyer_road_km numeric
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_pref public.delivery_driver_preferences%ROWTYPE;
  v_max_detour numeric;
  v_to_supplier numeric;
  v_buyer_to_home numeric;
  v_driver_to_home numeric;
  v_detour numeric;
BEGIN
  SELECT * INTO v_pref FROM public.delivery_driver_preferences WHERE driver_id=p_driver_id;
  IF NOT COALESCE(v_pref.homeward_enabled,false) THEN RETURN true; END IF;
  IF v_pref.home_latitude IS NULL OR v_pref.home_longitude IS NULL
     OR p_driver_lat IS NULL OR p_driver_lng IS NULL
     OR p_supplier_lat IS NULL OR p_supplier_lng IS NULL
     OR p_buyer_lat IS NULL OR p_buyer_lng IS NULL
     OR p_supplier_to_buyer_road_km IS NULL THEN
    RETURN false;
  END IF;
  SELECT homeward_max_detour_km INTO v_max_detour
  FROM public.marketplace_delivery_settings WHERE id=true;
  v_max_detour:=COALESCE(v_max_detour,12);
  v_to_supplier:=6371*2*asin(sqrt(
    power(sin(radians(p_driver_lat-p_supplier_lat)/2),2)
    +cos(radians(p_supplier_lat))*cos(radians(p_driver_lat))
      *power(sin(radians(p_driver_lng-p_supplier_lng)/2),2)));
  v_buyer_to_home:=6371*2*asin(sqrt(
    power(sin(radians(p_buyer_lat-v_pref.home_latitude)/2),2)
    +cos(radians(v_pref.home_latitude))*cos(radians(p_buyer_lat))
      *power(sin(radians(p_buyer_lng-v_pref.home_longitude)/2),2)));
  v_driver_to_home:=6371*2*asin(sqrt(
    power(sin(radians(p_driver_lat-v_pref.home_latitude)/2),2)
    +cos(radians(v_pref.home_latitude))*cos(radians(p_driver_lat))
      *power(sin(radians(p_driver_lng-v_pref.home_longitude)/2),2)));
  v_detour:=v_to_supplier+p_supplier_to_buyer_road_km+v_buyer_to_home-v_driver_to_home;
  RETURN GREATEST(v_detour,0)<=v_max_detour;
END;
$$;

REVOKE ALL ON FUNCTION public.effective_driver_request_radius_km(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.driver_homeward_route_eligible(uuid,double precision,double precision,double precision,double precision,double precision,double precision,numeric) FROM PUBLIC,anon,authenticated;

DO $$
DECLARE v_def text; v_new text; v_signature regprocedure;
BEGIN
  -- Supplier assignment validation must respect the driver's configured range and Homeward destination.
  v_signature:='public.assign_order_to_driver(uuid,uuid,text,timestamptz,numeric,numeric)'::regprocedure;
  v_def:=pg_get_functiondef(v_signature);
  v_new:=replace(v_def,'<=5','<=public.effective_driver_request_radius_km(p_driver_id)');
  v_new:=replace(v_new,
    ')))<=public.effective_driver_request_radius_km(p_driver_id)'||E'\n ) THEN',
    ')))<=public.effective_driver_request_radius_km(p_driver_id)'||E'\n   AND public.driver_homeward_route_eligible(p_driver_id,u.latitude,u.longitude,s.location_lat,s.location_lng,v_order.delivery_lat,v_order.delivery_lng,v_order.delivery_distance_km)'||E'\n ) THEN');
  IF v_new=v_def OR position('driver_homeward_route_eligible' in v_new)=0 THEN
    RAISE EXCEPTION 'Could not update supplier assignment range/Homeward checks';
  END IF;
  EXECUTE v_new;

  -- Checkout vehicle options must reflect the same effective driver range.
  v_signature:='public.marketplace_delivery_vehicle_options(uuid,jsonb,numeric)'::regprocedure;
  v_def:=pg_get_functiondef(v_signature);
  v_new:=replace(v_def,'<=5','<=public.effective_driver_request_radius_km(d.id)');
  IF v_new=v_def THEN RAISE EXCEPTION 'Could not update vehicle-option driver range'; END IF;
  EXECUTE v_new;

  -- Re-offers after a decline must not bypass either range or Homeward preference.
  v_signature:='public.reoffer_declined_marketplace_driver_assignment()'::regprocedure;
  v_def:=pg_get_functiondef(v_signature);
  v_new:=replace(v_def,'<=5','<=public.effective_driver_request_radius_km(d.id)');
  v_new:=replace(v_new,
    ')))<=public.effective_driver_request_radius_km(d.id)'||E'\n  AND NOT EXISTS',
    ')))<=public.effective_driver_request_radius_km(d.id)'||E'\n  AND public.driver_homeward_route_eligible(d.id,loc.latitude,loc.longitude,s.location_lat,s.location_lng,v_order.delivery_lat,v_order.delivery_lng,v_order.delivery_distance_km)'||E'\n  AND NOT EXISTS');
  IF v_new=v_def OR position('driver_homeward_route_eligible' in v_new)=0 THEN
    RAISE EXCEPTION 'Could not update declined-driver reoffer range/Homeward checks';
  END IF;
  EXECUTE v_new;

  -- Supplier driver lists should show drivers within each driver's chosen request range.
  v_signature:='public.supplier_nearby_drivers()'::regprocedure;
  v_def:=pg_get_functiondef(v_signature);
  v_new:=replace(v_def,'<=5','<=public.effective_driver_request_radius_km(d.id)');
  IF v_new=v_def THEN RAISE EXCEPTION 'Could not update supplier nearby-driver range'; END IF;
  EXECUTE v_new;

  -- Checkout's first-stage guard must use the same range and reject non-matching Homeward drivers.
  v_signature:='public.create_marketplace_order(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text)'::regprocedure;
  v_def:=pg_get_functiondef(v_signature);
  v_new:=replace(v_def,'<=5','<=public.effective_driver_request_radius_km(d.id)');
  v_new:=replace(v_new,
    ')))<=public.effective_driver_request_radius_km(d.id)'||E'\n ) THEN',
    ')))<=public.effective_driver_request_radius_km(d.id)'||E'\n    AND public.driver_homeward_route_eligible(d.id,loc.latitude,loc.longitude,s.location_lat,s.location_lng,p_delivery_lat,p_delivery_lng,v_quote.road_distance_km)'||E'\n ) THEN');
  IF v_new=v_def OR position('driver_homeward_route_eligible' in v_new)=0 THEN
    RAISE EXCEPTION 'Could not update checkout driver range/Homeward guard';
  END IF;
  EXECUTE v_new;
END;
$$;