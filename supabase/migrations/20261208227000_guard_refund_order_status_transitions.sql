CREATE OR REPLACE FUNCTION public.guard_marketplace_refund_status_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status
    AND NEW.status IN ('REFUND_PENDING','REFUNDED')
    AND NOT public.is_marketplace_refund_admin() THEN
  RAISE EXCEPTION 'Only DairiQ super administrators may change an order to a refund status'
    USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_guard_marketplace_refund_status_change ON public.marketplace_orders;
CREATE TRIGGER trg_guard_marketplace_refund_status_change
 BEFORE UPDATE OF status ON public.marketplace_orders
 FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_refund_status_change();
REVOKE ALL ON FUNCTION public.guard_marketplace_refund_status_change() FROM PUBLIC,anon,authenticated;
