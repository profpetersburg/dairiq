-- A centrally assigned per-driver radius takes precedence and locks that driver's editor.
CREATE OR REPLACE FUNCTION public.get_my_driver_request_preferences()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_driver public.delivery_drivers%ROWTYPE; v_pref public.delivery_driver_preferences%ROWTYPE;
  v_default numeric; v_min numeric; v_max numeric; v_override boolean; v_detour numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_driver FROM public.delivery_drivers WHERE user_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver profile not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO v_pref FROM public.delivery_driver_preferences WHERE driver_id=v_driver.id;
  SELECT driver_request_radius_default_km,driver_request_radius_min_km,driver_request_radius_max_km,
    allow_driver_request_radius_override,homeward_max_detour_km
  INTO v_default,v_min,v_max,v_override,v_detour FROM public.marketplace_delivery_settings WHERE id=true;
  v_default:=COALESCE(v_default,10); v_min:=COALESCE(v_min,1); v_max:=COALESCE(v_max,50);
  RETURN jsonb_build_object(
    'request_radius_km',LEAST(v_max,GREATEST(v_min,COALESCE(v_pref.request_radius_km,
      CASE WHEN COALESCE(v_override,true) THEN v_pref.driver_request_radius_km ELSE NULL END,v_default))),
    'default_radius_km',v_default,'min_radius_km',v_min,'max_radius_km',v_max,
    'driver_override_allowed',COALESCE(v_override,true) AND v_pref.request_radius_km IS NULL,
    'home_label',v_pref.home_label,
    'has_home_location',v_pref.home_latitude IS NOT NULL AND v_pref.home_longitude IS NOT NULL,
    'homeward_enabled',COALESCE(v_pref.homeward_enabled,false),
    'homeward_max_detour_km',COALESCE(v_detour,12));
END; $$;