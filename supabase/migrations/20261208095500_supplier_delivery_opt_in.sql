ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS marketplace_delivery_enabled boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.suppliers.marketplace_delivery_enabled IS 'Supplier opt-in for marketplace delivery. Supplier pickup GPS remains required.';
CREATE OR REPLACE FUNCTION public.guard_marketplace_supplier_delivery_enabled()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.fulfilment_method='DELIVERY' AND NOT EXISTS(
   SELECT 1 FROM public.suppliers s WHERE s.id=NEW.supplier_id AND s.marketplace_delivery_enabled=true AND s.status='APPROVED'
 ) THEN RAISE EXCEPTION 'This supplier is not currently offering marketplace delivery' USING ERRCODE='22023'; END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_guard_marketplace_supplier_delivery_enabled ON public.marketplace_orders;
CREATE TRIGGER trg_guard_marketplace_supplier_delivery_enabled BEFORE INSERT OR UPDATE OF fulfilment_method ON public.marketplace_orders FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_supplier_delivery_enabled();
