-- Expose consented GPS route-history summaries to marketplace administrators reviewing delay claims.
DROP FUNCTION IF EXISTS public.admin_delivery_delay_claims(integer);
CREATE FUNCTION public.admin_delivery_delay_claims(p_limit integer DEFAULT 100)
RETURNS TABLE(
  claim_id uuid,assignment_id uuid,driver_id uuid,driver_name text,driver_phone text,
  order_number text,claim_type text,delay_minutes integer,notes text,
  requested_amount numeric,status text,approved_amount numeric,created_at timestamptz,
  latitude double precision,longitude double precision,
  gps_point_count integer,first_gps_at timestamptz,last_gps_at timestamptz,
  latest_latitude double precision,latest_longitude double precision
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT (public.is_marketplace_admin() OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Marketplace administrator access required' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT c.id,c.assignment_id,c.driver_id,d.full_name,d.phone,o.order_number,
    c.claim_type,c.delay_minutes,c.notes,c.requested_amount,c.status,c.approved_amount,
    c.created_at,c.latitude,c.longitude,
    COALESCE(gps.gps_point_count,0)::integer,gps.first_gps_at,gps.last_gps_at,
    gps.latest_latitude,gps.latest_longitude
  FROM public.delivery_delay_claims c
  JOIN public.delivery_drivers d ON d.id=c.driver_id
  JOIN public.delivery_assignments a ON a.id=c.assignment_id
  JOIN public.marketplace_orders o ON o.id=a.order_id
  LEFT JOIN LATERAL (
    SELECT count(*)::integer AS gps_point_count,min(l.recorded_at) AS first_gps_at,
      max(l.recorded_at) AS last_gps_at,
      (array_agg(l.latitude ORDER BY l.recorded_at DESC))[1] AS latest_latitude,
      (array_agg(l.longitude ORDER BY l.recorded_at DESC))[1] AS latest_longitude
    FROM public.delivery_location_updates l
    WHERE l.assignment_id=c.assignment_id AND l.consent_granted=true
  ) gps ON true
  ORDER BY CASE c.status WHEN 'PENDING' THEN 0 ELSE 1 END,c.created_at DESC
  LIMIT LEAST(GREATEST(p_limit,1),200);
END; $$;
REVOKE EXECUTE ON FUNCTION public.admin_delivery_delay_claims(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_delivery_delay_claims(integer) TO authenticated;
