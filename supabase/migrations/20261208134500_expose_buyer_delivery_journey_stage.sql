DROP FUNCTION public.buyer_active_deliveries();

CREATE FUNCTION public.buyer_active_deliveries()
RETURNS TABLE(
  order_id uuid,
  order_number text,
  order_status text,
  supplier_name text,
  total_amount numeric,
  currency text,
  delivery_address text,
  delivery_fee numeric,
  assignment_status text,
  driver_name text,
  updated_at timestamptz,
  journey_stage text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT DISTINCT ON (mo.id)
    mo.id,
    mo.order_number,
    mo.status,
    COALESCE(s.trading_name, s.legal_name),
    mo.total_amount,
    mo.currency,
    mo.delivery_address,
    mo.delivery_fee,
    a.status,
    (SELECT d.full_name FROM public.delivery_drivers d WHERE d.id = a.driver_id),
    GREATEST(mo.updated_at, COALESCE(a.updated_at, mo.updated_at)),
    a.journey_stage
  FROM public.marketplace_orders mo
  LEFT JOIN LATERAL (
    SELECT da.*
    FROM public.delivery_assignments da
    WHERE da.order_id = mo.id
    ORDER BY
      CASE da.status
        WHEN 'ASSIGNED' THEN 0
        WHEN 'ACCEPTED' THEN 1
        WHEN 'IN_TRANSIT' THEN 2
        WHEN 'ARRIVED' THEN 3
        ELSE 4
      END,
      da.created_at DESC
    LIMIT 1
  ) a ON true
  LEFT JOIN public.suppliers s ON s.id = mo.supplier_id
  WHERE mo.buyer_user_id = auth.uid()
    AND (
      mo.status IN ('ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY')
      OR (mo.status = 'PAID' AND mo.fulfilment_method = 'DELIVERY' AND mo.selected_driver_id IS NOT NULL)
    )
  ORDER BY mo.id, a.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.buyer_active_deliveries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_active_deliveries() TO authenticated, service_role;
