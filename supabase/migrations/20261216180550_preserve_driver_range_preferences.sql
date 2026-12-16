-- Preserve a driver's preferred range when changing Homeward settings, and enforce centrally locked ranges server-side.
CREATE OR REPLACE FUNCTION public.update_my_driver_request_preferences(
  p_request_radius_km numeric DEFAULT NULL,
  p_home_latitude double precision DEFAULT NULL,
  p_home_longitude double precision DEFAULT NULL,
  p_home_label text DEFAULT NULL,
  p_homeward_enabled boolean DEFAULT NULL,
  p_clear_home boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_driver public.delivery_drivers%ROWTYPE;
  v_pref public.delivery_driver_preferences%ROWTYPE;
  v_default numeric;
  v_min numeric;
  v_max numeric;
  v_override boolean;
  v_radius numeric;
  v_lat double precision;
  v_lng double precision;
  v_label text;
  v_homeward boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_driver FROM public.delivery_drivers WHERE user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver profile not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO v_pref FROM public.delivery_driver_preferences WHERE driver_id=v_driver.id FOR UPDATE;
  SELECT driver_request_radius_default_km,driver_request_radius_min_km,driver_request_radius_max_km,
    allow_driver_request_radius_override INTO v_default,v_min,v_max,v_override
  FROM public.marketplace_delivery_settings WHERE id=true;
  v_default:=COALESCE(v_default,10); v_min:=COALESCE(v_min,1); v_max:=COALESCE(v_max,50);
  IF p_request_radius_km IS NOT NULL AND NOT COALESCE(v_override,true) THEN
    RAISE EXCEPTION 'Driver range changes are currently controlled by DairiQ' USING ERRCODE='42501';
  END IF;
  IF p_request_radius_km IS NOT NULL AND v_pref.request_radius_km IS NOT NULL THEN
    RAISE EXCEPTION 'A Super Admin has set your request range centrally. Contact support if you need it changed.' USING ERRCODE='42501';
  END IF;
  IF p_request_radius_km IS NOT NULL AND
     (p_request_radius_km<v_min OR p_request_radius_km>v_max) THEN
    RAISE EXCEPTION 'Request range must be between % and % km',v_min,v_max USING ERRCODE='22023';
  END IF;
  v_radius:=COALESCE(p_request_radius_km,v_pref.driver_request_radius_km,v_default);
  IF (p_home_latitude IS NULL)<>(p_home_longitude IS NULL) THEN
    RAISE EXCEPTION 'Home latitude and longitude must be supplied together' USING ERRCODE='22023';
  END IF;
  v_lat:=CASE WHEN p_clear_home THEN NULL ELSE COALESCE(p_home_latitude,v_pref.home_latitude) END;
  v_lng:=CASE WHEN p_clear_home THEN NULL ELSE COALESCE(p_home_longitude,v_pref.home_longitude) END;
  v_label:=CASE WHEN p_clear_home THEN NULL ELSE COALESCE(NULLIF(btrim(p_home_label),''),v_pref.home_label) END;
  v_homeward:=COALESCE(p_homeward_enabled,v_pref.homeward_enabled,false);
  IF v_homeward AND (v_lat IS NULL OR v_lng IS NULL) THEN
    RAISE EXCEPTION 'Save your home location before enabling Homeward mode' USING ERRCODE='22023';
  END IF;
  IF v_lat IS NOT NULL AND (v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'Home location coordinates are invalid' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.delivery_driver_preferences(
    driver_id,request_radius_km,driver_request_radius_km,home_latitude,home_longitude,home_label,
    homeward_enabled,updated_at,updated_by
  ) VALUES (
    v_driver.id,v_pref.request_radius_km,
    CASE WHEN p_request_radius_km IS NOT NULL THEN p_request_radius_km ELSE v_pref.driver_request_radius_km END,
    v_lat,v_lng,v_label,v_homeward,now(),auth.uid()
  )
  ON CONFLICT(driver_id) DO UPDATE SET
    driver_request_radius_km=EXCLUDED.driver_request_radius_km,
    home_latitude=EXCLUDED.home_latitude,home_longitude=EXCLUDED.home_longitude,
    home_label=EXCLUDED.home_label,homeward_enabled=EXCLUDED.homeward_enabled,
    updated_at=now(),updated_by=auth.uid();
  RETURN public.get_my_driver_request_preferences();
END;
$$;