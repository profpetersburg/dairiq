-- Super Admin live operations command centre.
-- Returns approved supplier locations and the active driver roster; GPS is returned only where the driver has consented.
-- No raw GPS history is exposed; driver positions are limited to the latest five-minute window.

CREATE OR REPLACE FUNCTION public.get_super_admin_live_operations()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only Super Admins may view live platform operations'
      USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'suppliers', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'name', COALESCE(NULLIF(s.trading_name, ''), s.legal_name),
          'county', s.county,
          'town', s.town,
          'address', s.physical_address,
          'latitude', s.location_lat,
          'longitude', s.location_lng,
          'location_available', s.location_lat IS NOT NULL AND s.location_lng IS NOT NULL
        )
        ORDER BY COALESCE(NULLIF(s.trading_name, ''), s.legal_name)
      )
      FROM public.suppliers s
      WHERE s.status = 'APPROVED'
    ), '[]'::jsonb),
    'drivers', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', d.id,
          'name', d.full_name,
          'base_county', d.base_county,
          'base_town', d.base_town,
          'vehicle_type', d.vehicle_type,
          'vehicle_registration', d.vehicle_registration,
          'availability', d.availability,
          'assignment_status', active_assignment.status,
          'journey_stage', active_assignment.journey_stage,
          'order_number', active_assignment.order_number,
          'latitude', COALESCE(last_delivery_location.latitude, presence.latitude),
          'longitude', COALESCE(last_delivery_location.longitude, presence.longitude),
          'location_updated_at', COALESCE(last_delivery_location.recorded_at, presence.recorded_at),
          'has_live_location', COALESCE(COALESCE(last_delivery_location.recorded_at, presence.recorded_at) >= now() - interval '5 minutes', false),
          'is_on_the_move',
            active_assignment.id IS NOT NULL
            AND active_assignment.status IN ('ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
            AND active_assignment.journey_stage IN ('TO_SUPPLIER', 'TO_BUYER')
        )
        ORDER BY
          CASE
            WHEN active_assignment.id IS NOT NULL
              AND active_assignment.status IN ('ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
              AND active_assignment.journey_stage IN ('TO_SUPPLIER', 'TO_BUYER')
              AND COALESCE(last_delivery_location.recorded_at, presence.recorded_at) >= now() - interval '2 minutes'
            THEN 0 ELSE 1
          END,
          d.full_name
      )
      FROM public.delivery_drivers d
      LEFT JOIN LATERAL (
        SELECT da.id, da.status, da.journey_stage, mo.order_number
        FROM public.delivery_assignments da
        LEFT JOIN public.marketplace_orders mo ON mo.id = da.order_id
        WHERE da.driver_id = d.id
          AND da.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
        ORDER BY
          CASE da.status WHEN 'IN_TRANSIT' THEN 0 WHEN 'ARRIVED' THEN 1
            WHEN 'ACCEPTED' THEN 2 ELSE 3 END,
          da.created_at DESC
        LIMIT 1
      ) active_assignment ON true
      LEFT JOIN LATERAL (
        SELECT u.latitude, u.longitude, u.recorded_at
        FROM public.delivery_location_updates u
        WHERE active_assignment.id IS NOT NULL
          AND u.assignment_id = active_assignment.id
          AND u.driver_id = d.id
          AND u.consent_granted = true
          AND d.accepts_location_tracking = true
          AND u.recorded_at >= now() - interval '5 minutes'
        ORDER BY u.recorded_at DESC
        LIMIT 1
      ) last_delivery_location ON true
      LEFT JOIN public.delivery_driver_presence presence
        ON presence.driver_id = d.id
        AND d.accepts_location_tracking = true
        AND presence.recorded_at >= now() - interval '5 minutes'
      WHERE d.is_active = true
        AND d.verification_status = 'VERIFIED'
        AND (d.availability <> 'OFF_DUTY' OR active_assignment.id IS NOT NULL)
    ), '[]'::jsonb)
  )
  INTO v_result;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_super_admin_live_operations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_super_admin_live_operations() TO authenticated;

COMMENT ON FUNCTION public.get_super_admin_live_operations() IS
  'Super Admin-only operational snapshot of approved suppliers and verified, on-duty drivers. Driver GPS is returned only with consent and only when recent; no location history is exposed.';
