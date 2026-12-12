-- Keep delivery assignments subordinate to the parent order lifecycle.
-- Cancelling an order cancels every live assignment, releases eligible drivers,
-- removes checkout reservations, suppresses stale offers and clears the live driver
-- selection. Historical assignments remain intact.

CREATE OR REPLACE FUNCTION public.guard_delivery_assignment_order_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order_status text;
BEGIN
  SELECT o.status INTO v_order_status
  FROM public.marketplace_orders o
  WHERE o.id = NEW.order_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The marketplace order for this delivery no longer exists'
      USING ERRCODE = '23503';
  END IF;

  IF v_order_status IN ('CANCELLED', 'REFUNDED') THEN
    IF TG_OP = 'INSERT' AND NEW.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED') THEN
      RAISE EXCEPTION 'This order has been cancelled; a driver cannot be assigned'
        USING ERRCODE = '22023';
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.status IS DISTINCT FROM OLD.status
       AND NEW.status <> 'CANCELLED' THEN
      RAISE EXCEPTION 'This order has been cancelled; the delivery can no longer be changed'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_delivery_assignment_order_lifecycle
  ON public.delivery_assignments;

CREATE TRIGGER trg_guard_delivery_assignment_order_lifecycle
BEFORE INSERT OR UPDATE OF status
ON public.delivery_assignments
FOR EACH ROW
EXECUTE FUNCTION public.guard_delivery_assignment_order_lifecycle();


CREATE OR REPLACE FUNCTION public.release_delivery_when_marketplace_order_cancelled()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'CANCELLED' THEN
    UPDATE public.delivery_assignments a
    SET status = 'CANCELLED',
        journey_stage = 'CANCELLED',
        response_expires_at = COALESCE(a.response_expires_at, now()),
        assignment_notes = concat_ws(
          E'\n',
          NULLIF(a.assignment_notes, ''),
          'Automatically cancelled because marketplace order ' || NEW.order_number || ' was cancelled.'
        ),
        updated_at = now()
    WHERE a.order_id = NEW.id
      AND a.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED');

    DELETE FROM public.marketplace_driver_reservations
    WHERE order_id = NEW.id;

    UPDATE public.marketplace_notifications
    SET status = 'SKIPPED',
        last_error = 'Suppressed because the parent marketplace order was cancelled'
    WHERE order_id = NEW.id
      AND event_type = 'DELIVERY_ASSIGNED'
      AND status = 'PENDING';

    UPDATE public.marketplace_orders
    SET selected_driver_id = NULL,
        updated_at = now()
    WHERE id = NEW.id
      AND selected_driver_id IS NOT NULL;

    UPDATE public.delivery_drivers d
    SET availability = 'AVAILABLE',
        updated_at = now()
    WHERE d.id IN (
      SELECT DISTINCT a.driver_id
      FROM public.delivery_assignments a
      WHERE a.order_id = NEW.id
    )
      AND d.availability = 'BUSY'
      AND NOT EXISTS (
        SELECT 1
        FROM public.delivery_assignments active
        WHERE active.driver_id = d.id
          AND active.order_id <> NEW.id
          AND active.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
      );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_release_delivery_when_marketplace_order_cancelled
  ON public.marketplace_orders;

CREATE TRIGGER trg_release_delivery_when_marketplace_order_cancelled
AFTER UPDATE OF status
ON public.marketplace_orders
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'CANCELLED')
EXECUTE FUNCTION public.release_delivery_when_marketplace_order_cancelled();


-- The driver queue is for actionable work only. Terminal assignments remain in history.
CREATE OR REPLACE FUNCTION public.driver_delivery_queue()
RETURNS TABLE(
  assignment_id uuid,
  order_id uuid,
  order_number text,
  order_status text,
  supplier_id uuid,
  supplier_name text,
  delivery_address text,
  delivery_lat double precision,
  delivery_lng double precision,
  delivery_instructions text,
  recipient_phone text,
  total_amount numeric,
  currency text,
  assignment_status text,
  estimated_arrival_at timestamp with time zone,
  fee_to_driver numeric,
  has_proof boolean,
  assigned_at timestamp with time zone,
  vehicle_type text,
  outbound_distance_km numeric,
  billable_distance_km numeric,
  rural_return_km numeric,
  base_fee numeric,
  distance_fee numeric,
  traffic_delay_fee numeric,
  waiting_fee numeric,
  journey_stage text,
  supplier_address text,
  supplier_lat double precision,
  supplier_lng double precision,
  response_expires_at timestamp with time zone
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT a.id, o.id, o.order_number, o.status, a.supplier_id,
    COALESCE(s.trading_name, s.legal_name), o.delivery_address,
    o.delivery_lat, o.delivery_lng, o.delivery_instructions, s.contact_phone,
    o.total_amount, o.currency, a.status, a.estimated_arrival_at, a.fee_to_driver,
    EXISTS(SELECT 1 FROM public.delivery_proof p WHERE p.assignment_id = a.id),
    a.created_at, a.vehicle_type_snapshot, a.distance_km, a.billable_distance_km,
    a.rural_return_km, a.base_fee, a.distance_fee, a.traffic_delay_fee, a.waiting_fee,
    a.journey_stage, s.physical_address, s.location_lat, s.location_lng,
    a.response_expires_at
  FROM public.delivery_assignments a
  JOIN public.marketplace_orders o ON o.id = a.order_id
  JOIN public.suppliers s ON s.id = a.supplier_id
  WHERE a.driver_id = public.current_driver_id()
    AND a.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
    AND o.status NOT IN ('CANCELLED', 'REFUNDED')
  ORDER BY
    CASE a.status
      WHEN 'ASSIGNED' THEN 0
      WHEN 'ACCEPTED' THEN 1
      WHEN 'IN_TRANSIT' THEN 2
      WHEN 'ARRIVED' THEN 3
      ELSE 4
    END,
    a.created_at DESC;
$function$;

-- Repair stale live driver references on previously cancelled orders without
-- deleting or rewriting historical delivery assignments.
UPDATE public.marketplace_orders o
SET selected_driver_id = NULL,
    updated_at = now()
WHERE o.status = 'CANCELLED'
  AND o.selected_driver_id IS NOT NULL;

UPDATE public.marketplace_notifications n
SET status = 'SKIPPED',
    last_error = 'Suppressed because the parent marketplace order was already cancelled'
FROM public.marketplace_orders o
WHERE n.order_id = o.id
  AND o.status = 'CANCELLED'
  AND n.event_type = 'DELIVERY_ASSIGNED'
  AND n.status = 'PENDING';
