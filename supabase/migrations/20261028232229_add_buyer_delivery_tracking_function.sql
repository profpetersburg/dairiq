/*
# Buyer-facing delivery tracking function

## Purpose
Buyers (farmers) must be able to follow their own deliveries — including the
driver's latest genuine GPS position while a delivery is underway — without the
raw `delivery_location_updates` table being exposed to them (its RLS deliberately
excludes buyers, because a buyer should see a live position, not a full trace).

This SECURITY DEFINER function is the single server-enforced gateway for that.

## 1. New functions
- `buyer_order_tracking(p_order_id uuid)` — returns the tracking snapshot for ONE
  order. The caller must be the buyer of the order; anyone else gets a
  permission error (42501).
- `buyer_active_deliveries()` — returns the caller's orders that are on or awaiting
  delivery, with the current assignment status and driver name, so the Deliveries
  page can list them without any cross-buyer leakage.

## 2. Columns returned
- Order identity and destination (address, coordinates the buyer already knows).
- Assignment lifecycle: status, timestamps, supplier-provided ETA, failure reason.
- Driver display name whenever a driver is assigned; driver contact phone ONLY while
  the delivery is underway (ACCEPTED / IN_TRANSIT / ARRIVED).
- Latest GPS ping (lat, lng, timestamp, age in seconds) ONLY from the most recent
  consented location row of the live assignment. `tracking_active` is true only when
  the assignment is underway AND the last ping is fresher than 15 minutes — the UI
  never fabricates a moving marker from stale data.
- No location history: exactly the most recent row, nothing more.

## 3. Security
- Both functions are SECURITY DEFINER, pinned `search_path = public`.
- EXECUTE revoked from PUBLIC and anon; granted to authenticated only.
- No grants or policy changes on any table: RLS stays exactly as it is.
*/

CREATE OR REPLACE FUNCTION public.buyer_order_tracking(p_order_id uuid)
RETURNS TABLE (
  order_id uuid,
  order_number text,
  order_status text,
  delivery_address text,
  delivery_lat double precision,
  delivery_lng double precision,
  assignment_id uuid,
  assignment_status text,
  driver_name text,
  driver_phone text,
  estimated_arrival_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz,
  failure_reason text,
  last_lat double precision,
  last_lng double precision,
  last_ping_at timestamptz,
  last_ping_age_seconds integer,
  tracking_active boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order marketplace_orders;
  v_assignment delivery_assignments;
  v_underway boolean;
BEGIN
  SELECT * INTO v_order FROM marketplace_orders mo WHERE mo.id = p_order_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.buyer_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only track your own deliveries' USING ERRCODE = '42501';
  END IF;

  -- Latest assignment for the order (open ones first, then most recent).
  SELECT * INTO v_assignment FROM delivery_assignments da
  WHERE da.order_id = p_order_id
  ORDER BY
    CASE da.status WHEN 'ASSIGNED' THEN 0 WHEN 'ACCEPTED' THEN 1
      WHEN 'IN_TRANSIT' THEN 2 WHEN 'ARRIVED' THEN 3 ELSE 4 END,
    da.created_at DESC
  LIMIT 1;

  v_underway := v_assignment.id IS NOT NULL
    AND v_assignment.status IN ('ACCEPTED', 'IN_TRANSIT', 'ARRIVED');

  RETURN QUERY
  SELECT
    v_order.id,
    v_order.order_number,
    v_order.status,
    v_order.delivery_address,
    v_order.delivery_lat,
    v_order.delivery_lng,
    v_assignment.id,
    v_assignment.status,
    (SELECT d.full_name FROM delivery_drivers d WHERE d.id = v_assignment.driver_id),
    CASE WHEN v_underway
      THEN (SELECT d.phone FROM delivery_drivers d WHERE d.id = v_assignment.driver_id)
      ELSE NULL
    END,
    v_assignment.estimated_arrival_at,
    v_assignment.started_at,
    v_assignment.completed_at,
    v_assignment.failed_at,
    v_assignment.failure_reason,
    last_ping.latitude,
    last_ping.longitude,
    last_ping.recorded_at,
    CASE WHEN last_ping.recorded_at IS NULL THEN NULL
      ELSE EXTRACT(EPOCH FROM (now() - last_ping.recorded_at))::integer
    END,
    v_underway AND last_ping.recorded_at IS NOT NULL
      AND last_ping.recorded_at > now() - interval '15 minutes'
  FROM (SELECT 1) one
  LEFT JOIN LATERAL (
    SELECT u.latitude, u.longitude, u.recorded_at
    FROM delivery_location_updates u
    WHERE u.assignment_id = v_assignment.id AND u.consent_granted
    ORDER BY u.recorded_at DESC
    LIMIT 1
  ) last_ping ON true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.buyer_active_deliveries()
RETURNS TABLE (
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
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT DISTINCT ON (mo.id)
    mo.id, mo.order_number, mo.status,
    COALESCE(s.trading_name, s.legal_name),
    mo.total_amount, mo.currency,
    mo.delivery_address, mo.delivery_fee,
    a.status,
    (SELECT d.full_name FROM delivery_drivers d WHERE d.id = a.driver_id),
    GREATEST(mo.updated_at, COALESCE(a.updated_at, mo.updated_at))
  FROM marketplace_orders mo
  LEFT JOIN LATERAL (
    SELECT da.* FROM delivery_assignments da
    WHERE da.order_id = mo.id
    ORDER BY CASE da.status WHEN 'ASSIGNED' THEN 0 WHEN 'ACCEPTED' THEN 1
      WHEN 'IN_TRANSIT' THEN 2 WHEN 'ARRIVED' THEN 3 ELSE 4 END,
      da.created_at DESC
    LIMIT 1
  ) a ON true
  LEFT JOIN suppliers s ON s.id = mo.supplier_id
  WHERE mo.buyer_user_id = auth.uid()
    AND mo.status IN ('ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY')
  ORDER BY mo.id, a.created_at DESC;
$function$;

REVOKE EXECUTE ON FUNCTION public.buyer_order_tracking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_order_tracking(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.buyer_active_deliveries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_active_deliveries() TO authenticated;
