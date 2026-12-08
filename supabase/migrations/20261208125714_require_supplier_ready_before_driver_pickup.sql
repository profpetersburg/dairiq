
CREATE OR REPLACE FUNCTION public.guard_driver_pickup_ready()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE v_order_status text;
BEGIN
 IF OLD.journey_stage='AT_SUPPLIER' AND NEW.journey_stage='TO_BUYER' THEN
  SELECT status INTO v_order_status FROM public.marketplace_orders WHERE id=NEW.order_id;
  IF v_order_status IS DISTINCT FROM 'DISPATCHED' THEN
   RAISE EXCEPTION 'The supplier must mark this order ready for collection before the driver can confirm pickup.' USING ERRCODE='22023';
  END IF;
 END IF;
 RETURN NEW;
END; $function$;
DROP TRIGGER IF EXISTS trg_guard_driver_pickup_ready ON public.delivery_assignments;
CREATE TRIGGER trg_guard_driver_pickup_ready BEFORE UPDATE OF journey_stage ON public.delivery_assignments
FOR EACH ROW EXECUTE FUNCTION public.guard_driver_pickup_ready();
REVOKE ALL ON FUNCTION public.guard_driver_pickup_ready() FROM PUBLIC,anon,authenticated;
