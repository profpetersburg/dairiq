/*
# Modela integration log query function with filtering

Adds `admin_integration_log_filtered` — a SECURITY DEFINER function that
returns integration log entries with optional status/method/endpoint filters,
a time-range filter, and a higher limit cap. Platform-admin only.

No new tables. No data changes. Pure read function.
*/

CREATE OR REPLACE FUNCTION public.admin_integration_log_filtered(
  p_limit integer DEFAULT 100,
  p_status text DEFAULT NULL,
  p_method text DEFAULT NULL,
  p_endpoint_contains text DEFAULT NULL,
  p_since timestamptz DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  api_endpoint text,
  request_method text,
  application_id uuid,
  modela_order_id text,
  http_status integer,
  error_details text,
  retry_count integer,
  processing_status text,
  request_timestamp timestamptz,
  response_time_ms integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_limit integer;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin access required' USING ERRCODE = '42501';
  END IF;

  v_limit := least(greatest(coalesce(p_limit, 100), 1), 500);

  RETURN QUERY
  SELECT
    l.id, l.api_endpoint, l.request_method, l.application_id,
    l.modela_order_id, l.http_status, l.error_details, l.retry_count,
    l.processing_status, l.request_timestamp, l.response_time_ms
  FROM public.integration_log l
  WHERE (p_status IS NULL OR l.processing_status = p_status)
    AND (p_method IS NULL OR l.request_method = p_method)
    AND (p_endpoint_contains IS NULL OR l.api_endpoint ILIKE '%' || p_endpoint_contains || '%')
    AND (p_since IS NULL OR l.request_timestamp >= p_since)
  ORDER BY l.request_timestamp DESC
  LIMIT v_limit;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_integration_log_filtered(integer, text, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_integration_log_filtered(integer, text, text, text, timestamptz) TO authenticated;

-- Summary stats function for the logs page
CREATE OR REPLACE FUNCTION public.admin_integration_log_stats()
RETURNS TABLE (
  total_requests bigint,
  successful bigint,
  failed bigint,
  avg_response_ms numeric,
  last_request timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    count(*)::bigint AS total_requests,
    count(*) FILTER (WHERE processing_status = 'COMPLETED')::bigint AS successful,
    count(*) FILTER (WHERE processing_status = 'FAILED')::bigint AS failed,
    round(avg(response_time_ms) FILTER (WHERE response_time_ms IS NOT NULL), 1) AS avg_response_ms,
    max(request_timestamp) AS last_request
  FROM public.integration_log
  WHERE request_timestamp >= now() - interval '7 days';
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_integration_log_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_integration_log_stats() TO authenticated;
