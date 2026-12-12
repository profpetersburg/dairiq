-- Block stale driver writes that only attempt to move the journey stage, and
-- prevent any new assignment from being inserted for a cancelled/refunded order.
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
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'This order has been cancelled; a delivery assignment cannot be created'
        USING ERRCODE = '22023';
    END IF;

    IF (NEW.status IS DISTINCT FROM OLD.status
        OR NEW.journey_stage IS DISTINCT FROM OLD.journey_stage)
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
BEFORE INSERT OR UPDATE OF status, journey_stage
ON public.delivery_assignments
FOR EACH ROW
EXECUTE FUNCTION public.guard_delivery_assignment_order_lifecycle();
