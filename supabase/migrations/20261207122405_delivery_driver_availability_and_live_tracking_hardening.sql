-- Delivery tracking hardening: exclusive driver workload and honest live freshness.
CREATE OR REPLACE FUNCTION public.assign_order_to_driver(p_order_id uuid, p_driver_id uuid, p_notes text DEFAULT NULL::text, p_estimated_arrival_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_fee_to_driver numeric DEFAULT NULL::numeric)
 RETURNS delivery_assignments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_supplier_id uuid := current_supplier_id();
  v_order marketplace_orders;
  v_assignment delivery_assignments;
  v_driver delivery_drivers;
BEGIN
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'Only a supplier may assign a delivery' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM marketplace_orders
  WHERE id = p_order_id AND supplier_id = v_supplier_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status NOT IN ('ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY') THEN
    RAISE EXCEPTION 'An order can only be assigned once it has been accepted'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_driver FROM delivery_drivers WHERE id = p_driver_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_driver.verification_status <> 'VERIFIED' OR NOT v_driver.is_active THEN
    RAISE EXCEPTION 'This driver is not verified and active' USING ERRCODE = '22023';
  END IF;
  IF v_driver.availability <> 'AVAILABLE' THEN
    RAISE EXCEPTION 'This driver is not currently available' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM delivery_assignments WHERE driver_id = p_driver_id AND order_id <> p_order_id AND status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED')) THEN
    RAISE EXCEPTION 'This driver already has an active delivery' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM supplier_driver_relationships
    WHERE supplier_id = v_supplier_id AND driver_id = p_driver_id AND status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'This driver is not linked to your supplier account'
      USING ERRCODE = '42501';
  END IF;

  IF p_fee_to_driver IS NOT NULL AND p_fee_to_driver < 0 THEN
    RAISE EXCEPTION 'The driver fee cannot be negative' USING ERRCODE = '22023';
  END IF;

  -- Supersede any open assignment for the same order.
  UPDATE delivery_assignments SET
    status = 'CANCELLED',
    failure_reason = COALESCE(failure_reason, 'Reassigned'),
    updated_at = now()
  WHERE order_id = p_order_id
    AND status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED');

  INSERT INTO delivery_assignments (
    order_id, supplier_id, driver_id, assigned_by,
    assignment_notes, estimated_arrival_at, fee_to_driver, distance_km
  ) VALUES (
    p_order_id, v_supplier_id, p_driver_id, auth.uid(),
    nullif(btrim(coalesce(p_notes, '')), ''), p_estimated_arrival_at, p_fee_to_driver,
    v_order.delivery_distance_km
  )
  RETURNING * INTO v_assignment;

  INSERT INTO delivery_events (assignment_id, order_id, event_type, detail)
  VALUES (v_assignment.id, p_order_id, 'ASSIGNED',
    jsonb_build_object('driver_id', p_driver_id, 'by', auth.uid()));

  PERFORM log_marketplace_audit(
    'DELIVERY_ASSIGNED', 'delivery_assignment', v_assignment.id, v_supplier_id,
    NULL,
    jsonb_build_object('order_id', p_order_id, 'driver_id', p_driver_id),
    p_notes
  );

  RETURN v_assignment;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.driver_respond_to_assignment(p_assignment_id uuid, p_action text, p_reason text DEFAULT NULL::text)
 RETURNS delivery_assignments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_driver_id uuid := current_driver_id();
  v_assignment delivery_assignments;
  v_driver delivery_drivers;
  v_order marketplace_orders;
  v_previous text;
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Only a registered driver may update an assignment' USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('ACCEPT', 'DECLINE', 'START', 'ARRIVE', 'COMPLETE', 'FAIL') THEN
    RAISE EXCEPTION 'Unknown driver action' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_assignment FROM delivery_assignments
  WHERE id = p_assignment_id AND driver_id = v_driver_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_driver FROM delivery_drivers WHERE id = v_driver_id FOR UPDATE;
  IF NOT FOUND OR NOT v_driver.is_active OR v_driver.verification_status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'This driver is not verified and active' USING ERRCODE = '22023';
  END IF;
  v_previous := v_assignment.status;

  IF p_action = 'ACCEPT' THEN
    IF v_previous <> 'ASSIGNED' THEN
      RAISE EXCEPTION 'This delivery is no longer awaiting a response' USING ERRCODE = '22023';
    END IF;
    IF v_driver.availability <> 'AVAILABLE' OR EXISTS (
      SELECT 1 FROM delivery_assignments WHERE driver_id = v_driver_id AND id <> p_assignment_id
        AND status IN ('ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
    ) THEN
      RAISE EXCEPTION 'You already have an active delivery or are not available' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET status = 'ACCEPTED', accepted_at = now()
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;
    UPDATE delivery_drivers SET availability = 'BUSY' WHERE id = v_driver_id;

  ELSIF p_action = 'DECLINE' THEN
    IF v_previous <> 'ASSIGNED' THEN
      RAISE EXCEPTION 'This delivery is no longer awaiting a response' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET
      status = 'DECLINED',
      decline_reason = nullif(btrim(coalesce(p_reason, '')), '')
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;

  ELSIF p_action = 'START' THEN
    IF v_previous <> 'ACCEPTED' THEN
      RAISE EXCEPTION 'Accept the delivery before starting it' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET status = 'IN_TRANSIT', started_at = now()
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;
    UPDATE delivery_drivers SET availability = 'BUSY' WHERE id = v_driver_id;

  ELSIF p_action = 'ARRIVE' THEN
    IF v_previous <> 'IN_TRANSIT' THEN
      RAISE EXCEPTION 'The delivery must be in transit before arriving' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET status = 'ARRIVED', arrived_at = now()
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;

  ELSIF p_action = 'FAIL' THEN
    IF v_previous NOT IN ('ACCEPTED', 'IN_TRANSIT', 'ARRIVED') THEN
      RAISE EXCEPTION 'This delivery cannot be marked failed from its current state'
        USING ERRCODE = '22023';
    END IF;
    IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'A reason is required to report a failed delivery' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET
      status = 'FAILED', failed_at = now(),
      failure_reason = btrim(p_reason)
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;
    UPDATE delivery_drivers SET availability = 'AVAILABLE' WHERE id = v_driver_id;

  ELSE -- COMPLETE
    IF v_previous NOT IN ('IN_TRANSIT', 'ARRIVED') THEN
      RAISE EXCEPTION 'The delivery must be underway before it can be completed'
        USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM marketplace_delivery_settings
      WHERE id AND require_proof_on_delivery
    ) AND NOT EXISTS (
      SELECT 1 FROM delivery_proof WHERE assignment_id = p_assignment_id
    ) THEN
      RAISE EXCEPTION 'Record proof of delivery before completing' USING ERRCODE = '22023';
    END IF;

    UPDATE delivery_assignments SET status = 'COMPLETED', completed_at = now()
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;

    UPDATE delivery_drivers SET
      availability = 'AVAILABLE',
      completed_deliveries = completed_deliveries + 1
    WHERE id = v_driver_id;

    -- Completing the delivery is what moves the order to DELIVERED.
    SELECT * INTO v_order FROM marketplace_orders WHERE id = v_assignment.order_id;
    IF v_order.status = 'OUT_FOR_DELIVERY' THEN
      PERFORM transition_order_status(v_assignment.order_id, 'DELIVERED', 'Confirmed by driver');
    ELSIF v_order.status = 'DISPATCHED' THEN
      PERFORM transition_order_status(v_assignment.order_id, 'OUT_FOR_DELIVERY', 'Driver started');
      PERFORM transition_order_status(v_assignment.order_id, 'DELIVERED', 'Confirmed by driver');
    END IF;
  END IF;

  INSERT INTO delivery_events (assignment_id, order_id, event_type, actor_user_id, detail)
  VALUES (v_assignment.id, v_assignment.order_id, p_action, auth.uid(),
    jsonb_build_object('from', v_previous, 'to', v_assignment.status, 'reason', p_reason));

  PERFORM log_marketplace_audit(
    'DELIVERY_' || p_action, 'delivery_assignment', v_assignment.id, v_assignment.supplier_id,
    jsonb_build_object('status', v_previous),
    jsonb_build_object('status', v_assignment.status),
    p_reason
  );

  RETURN v_assignment;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.buyer_order_tracking(p_order_id uuid)
 RETURNS TABLE(order_id uuid, order_number text, order_status text, delivery_address text, delivery_lat double precision, delivery_lng double precision, assignment_id uuid, assignment_status text, driver_name text, driver_phone text, estimated_arrival_at timestamp with time zone, started_at timestamp with time zone, completed_at timestamp with time zone, failed_at timestamp with time zone, failure_reason text, last_lat double precision, last_lng double precision, last_ping_at timestamp with time zone, last_ping_age_seconds integer, tracking_active boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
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
      AND last_ping.recorded_at > now() - interval '2 minutes'
  FROM (SELECT 1) one
  LEFT JOIN LATERAL (
    SELECT u.latitude, u.longitude, u.recorded_at
    FROM delivery_location_updates u
    WHERE u.assignment_id = v_assignment.id AND u.consent_granted
    ORDER BY u.recorded_at DESC
    LIMIT 1
  ) last_ping ON true;
END;
$function$
;
