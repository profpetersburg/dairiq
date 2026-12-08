
CREATE OR REPLACE FUNCTION public.guard_delivery_proof_at_buyer()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE v_stage text;
BEGIN
 SELECT journey_stage INTO v_stage FROM public.delivery_assignments WHERE id=NEW.assignment_id AND driver_id=NEW.driver_id;
 IF v_stage IS DISTINCT FROM 'AT_BUYER' THEN
  RAISE EXCEPTION 'Proof of delivery can only be recorded at the buyer destination after collection.' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END; $function$;
DROP TRIGGER IF EXISTS trg_guard_delivery_proof_at_buyer ON public.delivery_proof;
CREATE TRIGGER trg_guard_delivery_proof_at_buyer BEFORE INSERT OR UPDATE ON public.delivery_proof
FOR EACH ROW EXECUTE FUNCTION public.guard_delivery_proof_at_buyer();
REVOKE ALL ON FUNCTION public.guard_delivery_proof_at_buyer() FROM PUBLIC,anon,authenticated;
