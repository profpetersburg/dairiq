-- Super Admin driver telemetry: current fix and consented route trail.
CREATE OR REPLACE FUNCTION public.get_super_admin_driver_telemetry(p_driver_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_assignment public.delivery_assignments%ROWTYPE;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only Super Admins may view driver telemetry'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.delivery_drivers d
    WHERE d.id = p_driver_id AND d.is_active = true
      AND d.verification_status = 'VERIFIED'
      AND d.accepts_location_tracking = true
  ) THEN
    RAISE EXCEPTION 'Driver is unavailable or has not consented to location tracking'
      USING ERRCODE = '22023';
  END IF;

  SELECT da.* INTO v_assignment
  FROM public.delivery_assignments da
  WHERE da.driver_id = p_driver_id
    AND da.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
  ORDER BY CASE da.status WHEN 'IN_TRANSIT' THEN 0 WHEN 'ARRIVED' THEN 1
    WHEN 'ACCEPTED' THEN 2 ELSE 3 END, da.created_at DESC
  LIMIT 1;

  SELECT jsonb_build_object(
    'driver_id', p_driver_id,
    'assignment_id', v_assignment.id,
    'assignment_status', v_assignment.status,
    'journey_stage', v_assignment.journey_stage,
    'order_number', mo.order_number,
    'estimated_arrival_at', v_assignment.estimated_arrival_at,
    'supplier_name', COALESCE(NULLIF(s.trading_name, ''), s.legal_name),
    'pickup_latitude', s.location_lat,
    'pickup_longitude', s.location_lng,
    'destination_latitude', mo.delivery_lat,
    'destination_longitude', mo.delivery_lng,
    'destination_address', mo.delivery_address,
    'latest', (
      SELECT jsonb_build_object(
        'latitude', u.latitude,
        'longitude', u.longitude,
        'accuracy_m', u.accuracy_m,
        'speed_kmh', u.speed_kmh,
        'heading_deg', u.heading_deg,
        'recorded_at', u.recorded_at
      )
      FROM public.delivery_location_updates u
      WHERE u.assignment_id = v_assignment.id
        AND u.driver_id = p_driver_id
        AND u.consent_granted = true
        AND u.recorded_at >= now() - interval '5 minutes'
      ORDER BY u.recorded_at DESC
      LIMIT 1
    ),
    'route', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'latitude', route.latitude,
          'longitude', route.longitude,
          'accuracy_m', route.accuracy_m,
          'speed_kmh', route.speed_kmh,
          'heading_deg', route.heading_deg,
          'recorded_at', route.recorded_at
        ) ORDER BY route.recorded_at ASC
      )
      FROM (
        SELECT u.latitude, u.longitude, u.accuracy_m, u.speed_kmh,
          u.heading_deg, u.recorded_at
        FROM public.delivery_location_updates u
        WHERE u.assignment_id = v_assignment.id
          AND u.driver_id = p_driver_id
          AND u.consent_granted = true
        ORDER BY u.recorded_at DESC
        LIMIT 500
      ) route
    ), '[]'::jsonb)
  )
  INTO v_result
  FROM public.marketplace_orders mo
  JOIN public.suppliers s ON s.id = mo.supplier_id
  WHERE mo.id = v_assignment.order_id;

  IF v_assignment.id IS NULL THEN
    RETURN jsonb_build_object('driver_id', p_driver_id, 'assignment_id', NULL,
      'latest', NULL, 'route', '[]'::jsonb);
  END IF;

  RETURN COALESCE(v_result, jsonb_build_object('driver_id', p_driver_id,
    'assignment_id', v_assignment.id, 'latest', NULL, 'route', '[]'::jsonb));
END;
$function$;

REVOKE ALL ON FUNCTION public.get_super_admin_driver_telemetry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_super_admin_driver_telemetry(uuid) TO authenticated;

COMMENT ON FUNCTION public.get_super_admin_driver_telemetry(uuid) IS
  'Super Admin-only consented driver telemetry for the current active assignment, including latest GPS speed/heading and bounded route history.';
