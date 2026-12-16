-- Separate centrally enforced per-driver range from the driver's own preferred range.
ALTER TABLE public.delivery_driver_preferences
  ADD COLUMN IF NOT EXISTS driver_request_radius_km numeric;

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
    'driver_override_allowed',COALESCE(v_override,true),'home_label',v_pref.home_label,
    'has_home_location',v_pref.home_latitude IS NOT NULL AND v_pref.home_longitude IS NOT NULL,
    'homeward_enabled',COALESCE(v_pref.homeward_enabled,false),
    'homeward_max_detour_km',COALESCE(v_detour,12));
END; $$;

CREATE OR REPLACE FUNCTION public.update_my_driver_request_preferences(
  p_request_radius_km numeric DEFAULT NULL,p_home_latitude double precision DEFAULT NULL,
  p_home_longitude double precision DEFAULT NULL,p_home_label text DEFAULT NULL,
  p_homeward_enabled boolean DEFAULT NULL,p_clear_home boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_driver public.delivery_drivers%ROWTYPE; v_pref public.delivery_driver_preferences%ROWTYPE;
  v_default numeric; v_min numeric; v_max numeric; v_override boolean; v_radius numeric;
  v_lat double precision; v_lng double precision; v_label text; v_homeward boolean;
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
  v_radius:=CASE WHEN p_request_radius_km IS NOT NULL THEN p_request_radius_km
    ELSE COALESCE(v_pref.driver_request_radius_km,v_default) END;
  IF v_radius<v_min OR v_radius>v_max THEN RAISE EXCEPTION 'Request range must be between % and % km',v_min,v_max USING ERRCODE='22023'; END IF;
  IF (p_home_latitude IS NULL)<>(p_home_longitude IS NULL) THEN RAISE EXCEPTION 'Home latitude and longitude must be supplied together' USING ERRCODE='22023'; END IF;
  v_lat:=CASE WHEN p_clear_home THEN NULL ELSE COALESCE(p_home_latitude,v_pref.home_latitude) END;
  v_lng:=CASE WHEN p_clear_home THEN NULL ELSE COALESCE(p_home_longitude,v_pref.home_longitude) END;
  v_label:=CASE WHEN p_clear_home THEN NULL ELSE COALESCE(NULLIF(btrim(p_home_label),''),v_pref.home_label) END;
  v_homeward:=COALESCE(p_homeward_enabled,v_pref.homeward_enabled,false);
  IF v_homeward AND (v_lat IS NULL OR v_lng IS NULL) THEN RAISE EXCEPTION 'Save your home location before enabling Homeward mode' USING ERRCODE='22023'; END IF;
  IF v_lat IS NOT NULL AND (v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180) THEN RAISE EXCEPTION 'Home location coordinates are invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO public.delivery_driver_preferences(driver_id,request_radius_km,driver_request_radius_km,
    home_latitude,home_longitude,home_label,homeward_enabled,updated_at,updated_by)
  VALUES(v_driver.id,v_pref.request_radius_km,CASE WHEN COALESCE(v_override,true) THEN v_radius ELSE NULL END,
    v_lat,v_lng,v_label,v_homeward,now(),auth.uid())
  ON CONFLICT(driver_id) DO UPDATE SET
    driver_request_radius_km=EXCLUDED.driver_request_radius_km,
    home_latitude=EXCLUDED.home_latitude,home_longitude=EXCLUDED.home_longitude,home_label=EXCLUDED.home_label,
    homeward_enabled=EXCLUDED.homeward_enabled,updated_at=now(),updated_by=auth.uid();
  RETURN public.get_my_driver_request_preferences();
END; $$;

CREATE OR REPLACE FUNCTION public.admin_driver_request_range_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_settings public.marketplace_delivery_settings%ROWTYPE; v_drivers jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only Super Admins may manage driver request ranges' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_settings FROM public.marketplace_delivery_settings WHERE id=true;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'driver_id',d.id,'full_name',d.full_name,'phone',d.phone,
    'request_radius_km',LEAST(v_settings.driver_request_radius_max_km,GREATEST(v_settings.driver_request_radius_min_km,
      COALESCE(p.request_radius_km,CASE WHEN v_settings.allow_driver_request_radius_override THEN p.driver_request_radius_km ELSE NULL END,v_settings.driver_request_radius_default_km))),
    'uses_override',p.request_radius_km IS NOT NULL OR (v_settings.allow_driver_request_radius_override AND p.driver_request_radius_km IS NOT NULL),
    'homeward_enabled',COALESCE(p.homeward_enabled,false)
  ) ORDER BY d.full_name),'[]'::jsonb) INTO v_drivers
  FROM public.delivery_drivers d LEFT JOIN public.delivery_driver_preferences p ON p.driver_id=d.id WHERE d.is_active;
  RETURN jsonb_build_object('default_radius_km',v_settings.driver_request_radius_default_km,
    'min_radius_km',v_settings.driver_request_radius_min_km,'max_radius_km',v_settings.driver_request_radius_max_km,
    'allow_driver_override',v_settings.allow_driver_request_radius_override,
    'homeward_max_detour_km',v_settings.homeward_max_detour_km,'drivers',v_drivers);
END; $$;

CREATE OR REPLACE FUNCTION public.marketplace_available_drivers(
  p_supplier_id uuid,p_items jsonb,p_road_distance_km numeric,p_vehicle_type text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_weight numeric:=0;v_volume numeric:=0;v_missing_weight integer:=0;v_missing_volume integer:=0;v_drivers jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF p_road_distance_km IS NULL OR p_road_distance_km<=0 OR p_road_distance_km>1000 OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)=0 THEN
    RAISE EXCEPTION 'A valid route and basket are required' USING ERRCODE='22023';
  END IF;
  DELETE FROM public.marketplace_driver_reservations WHERE expires_at<=now();
  SELECT count(*) FILTER(WHERE sp.unit_weight_kg IS NULL),count(*) FILTER(WHERE sp.unit_volume_litres IS NULL),
    COALESCE(sum(sp.unit_weight_kg*(x.item->>'quantity')::numeric),0),COALESCE(sum(sp.unit_volume_litres*(x.item->>'quantity')::numeric),0)
  INTO v_missing_weight,v_missing_volume,v_weight,v_volume FROM jsonb_array_elements(p_items) x(item)
  JOIN public.supplier_products sp ON sp.id=(x.item->>'product_id')::uuid
  WHERE sp.supplier_id=p_supplier_id AND sp.is_active AND sp.is_published;
  IF v_missing_weight>0 THEN RETURN jsonb_build_object('drivers','[]'::jsonb,'message','Product weights are incomplete.'); END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'driverId',d.id,'driverName',d.full_name,'vehicleType',d.vehicle_type,'vehicleRegistration',d.vehicle_registration,
    'rating',d.rating_avg,'ratingCount',d.rating_count,'completedDeliveries',d.completed_deliveries,
    'maxLoadKg',LEAST(COALESCE(d.vehicle_capacity_kg,r.max_load_kg),r.max_load_kg),
    'deliveryFee',GREATEST(r.minimum_fee,ROUND(r.base_fee+(p_road_distance_km*CASE WHEN p_road_distance_km>20 THEN r.rural_return_multiplier ELSE 1 END)*r.per_km_rate,2)),
    'availabilityLabel','Available nearby'
  ) ORDER BY d.rating_avg DESC NULLS LAST,d.completed_deliveries DESC),'[]'::jsonb) INTO v_drivers
  FROM public.delivery_drivers d
  JOIN public.marketplace_driver_pricing_rules r ON r.vehicle_type=d.vehicle_type AND r.is_active
  JOIN public.suppliers s ON s.id=p_supplier_id
  LEFT JOIN public.delivery_driver_preferences pref ON pref.driver_id=d.id
  CROSS JOIN (SELECT driver_request_radius_default_km,driver_request_radius_min_km,driver_request_radius_max_km,allow_driver_request_radius_override FROM public.marketplace_delivery_settings WHERE id=true) cfg
  JOIN LATERAL (
    SELECT live.latitude,live.longitude,live.recorded_at FROM (
      SELECT u.latitude,u.longitude,u.recorded_at FROM public.delivery_location_updates u WHERE u.driver_id=d.id AND u.consent_granted AND u.recorded_at>now()-interval '30 minutes'
      UNION ALL SELECT pr.latitude,pr.longitude,pr.recorded_at FROM public.delivery_driver_presence pr WHERE pr.driver_id=d.id AND pr.recorded_at>now()-interval '5 minutes'
    ) live ORDER BY live.recorded_at DESC LIMIT 1
  ) loc ON true
  WHERE d.is_active AND d.verification_status='VERIFIED' AND d.accepts_location_tracking
    AND (p_vehicle_type IS NULL OR d.vehicle_type=p_vehicle_type)
    AND (EXISTS(SELECT 1 FROM public.supplier_driver_relationships rel WHERE rel.supplier_id=p_supplier_id AND rel.driver_id=d.id AND rel.status='ACTIVE') OR d.onboarding_route='SELF_REGISTERED')
    AND d.availability='AVAILABLE' AND d.vehicle_capacity_kg>=v_weight AND r.max_load_kg>=v_weight
    AND (r.max_volume_litres IS NULL OR (v_missing_volume=0 AND r.max_volume_litres>=v_volume))
    AND 6371*2*asin(sqrt(power(sin(radians(loc.latitude-s.location_lat)/2),2)+cos(radians(s.location_lat))*cos(radians(loc.latitude))*power(sin(radians(loc.longitude-s.location_lng)/2),2)))
      <= LEAST(cfg.driver_request_radius_max_km,GREATEST(cfg.driver_request_radius_min_km,
        COALESCE(pref.request_radius_km,CASE WHEN cfg.allow_driver_request_radius_override THEN pref.driver_request_radius_km ELSE NULL END,cfg.driver_request_radius_default_km)))
    AND NOT EXISTS(SELECT 1 FROM public.delivery_assignments a WHERE a.driver_id=d.id AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
    AND NOT EXISTS(SELECT 1 FROM public.marketplace_driver_reservations res WHERE res.driver_id=d.id AND res.expires_at>now());
  RETURN jsonb_build_object('drivers',v_drivers);
END; $$;

REVOKE ALL ON FUNCTION public.get_my_driver_request_preferences() FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.update_my_driver_request_preferences(numeric,double precision,double precision,text,boolean,boolean) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.admin_driver_request_range_overview() FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.admin_update_driver_request_range_settings(numeric,numeric,numeric,boolean,numeric) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.admin_set_driver_request_radius(uuid,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_my_driver_request_preferences() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_driver_request_preferences(numeric,double precision,double precision,text,boolean,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_driver_request_range_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_driver_request_range_settings(numeric,numeric,numeric,boolean,numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_driver_request_radius(uuid,numeric) TO authenticated;