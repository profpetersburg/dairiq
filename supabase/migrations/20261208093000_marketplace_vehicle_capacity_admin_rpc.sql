CREATE OR REPLACE FUNCTION public.set_marketplace_driver_pricing_capacity(
  p_vehicle_type text,p_base_fee numeric,p_per_km_rate numeric,p_minimum_fee numeric,p_rural_return_multiplier numeric,
  p_waiting_free_minutes integer,p_waiting_interval_minutes integer,p_waiting_fee_per_interval numeric,p_waiting_max_fee numeric,
  p_traffic_free_minutes integer,p_traffic_interval_minutes integer,p_traffic_fee_per_interval numeric,p_traffic_max_fee numeric,
  p_is_active boolean,p_reason text,p_max_load_kg numeric,p_max_volume_litres numeric
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT (public.is_marketplace_admin() OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Marketplace administrator access required' USING ERRCODE = '42501';
  END IF;
  IF p_vehicle_type NOT IN ('MOTORBIKE','BICYCLE','PICKUP','VAN','LORRY','OTHER')
     OR p_base_fee < 0 OR p_per_km_rate < 0 OR p_minimum_fee < 0
     OR p_rural_return_multiplier < 1 OR p_rural_return_multiplier > 3
     OR p_waiting_free_minutes < 0 OR p_waiting_interval_minutes <= 0
     OR p_waiting_fee_per_interval < 0 OR p_waiting_max_fee < 0
     OR p_traffic_free_minutes < 0 OR p_traffic_interval_minutes <= 0
     OR p_traffic_fee_per_interval < 0 OR p_traffic_max_fee < 0
     OR (p_max_load_kg IS NOT NULL AND p_max_load_kg <= 0)
     OR (p_max_volume_litres IS NOT NULL AND p_max_volume_litres <= 0)
     OR p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'Invalid pricing, capacity values or missing change reason' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.marketplace_driver_pricing_rules (
    vehicle_type,base_fee,per_km_rate,minimum_fee,rural_return_multiplier,waiting_free_minutes,waiting_interval_minutes,
    waiting_fee_per_interval,waiting_max_fee,traffic_free_minutes,traffic_interval_minutes,traffic_fee_per_interval,
    traffic_max_fee,is_active,updated_by,updated_at,max_load_kg,max_volume_litres
  ) VALUES (
    p_vehicle_type,p_base_fee,p_per_km_rate,p_minimum_fee,p_rural_return_multiplier,p_waiting_free_minutes,
    p_waiting_interval_minutes,p_waiting_fee_per_interval,p_waiting_max_fee,p_traffic_free_minutes,p_traffic_interval_minutes,
    p_traffic_fee_per_interval,p_traffic_max_fee,p_is_active,auth.uid(),now(),p_max_load_kg,p_max_volume_litres
  ) ON CONFLICT (vehicle_type) DO UPDATE SET
    base_fee=EXCLUDED.base_fee,per_km_rate=EXCLUDED.per_km_rate,minimum_fee=EXCLUDED.minimum_fee,
    rural_return_multiplier=EXCLUDED.rural_return_multiplier,waiting_free_minutes=EXCLUDED.waiting_free_minutes,
    waiting_interval_minutes=EXCLUDED.waiting_interval_minutes,waiting_fee_per_interval=EXCLUDED.waiting_fee_per_interval,
    waiting_max_fee=EXCLUDED.waiting_max_fee,traffic_free_minutes=EXCLUDED.traffic_free_minutes,
    traffic_interval_minutes=EXCLUDED.traffic_interval_minutes,traffic_fee_per_interval=EXCLUDED.traffic_fee_per_interval,
    traffic_max_fee=EXCLUDED.traffic_max_fee,is_active=EXCLUDED.is_active,updated_by=auth.uid(),updated_at=now(),
    max_load_kg=EXCLUDED.max_load_kg,max_volume_litres=EXCLUDED.max_volume_litres
  RETURNING id INTO v_id;
  PERFORM public.log_marketplace_audit('DRIVER_PRICING_UPDATED','marketplace_driver_pricing_rules',v_id,NULL,NULL,
    jsonb_build_object('vehicle_type',p_vehicle_type,'base_fee',p_base_fee,'per_km_rate',p_per_km_rate,
    'minimum_fee',p_minimum_fee,'rural_return_multiplier',p_rural_return_multiplier,
    'max_load_kg',p_max_load_kg,'max_volume_litres',p_max_volume_litres,'is_active',p_is_active),p_reason);
  RETURN v_id;
END; $$;
REVOKE ALL ON FUNCTION public.set_marketplace_driver_pricing_capacity(text,numeric,numeric,numeric,numeric,integer,integer,numeric,numeric,integer,integer,numeric,numeric,boolean,text,numeric,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_marketplace_driver_pricing_capacity(text,numeric,numeric,numeric,numeric,integer,integer,numeric,numeric,integer,integer,numeric,numeric,boolean,text,numeric,numeric) TO authenticated;
