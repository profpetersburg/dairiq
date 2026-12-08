CREATE OR REPLACE FUNCTION public.require_supplier_pickup_address_for_collection()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE v_address text;
BEGIN
  IF NEW.fulfilment_method='COLLECTION' THEN
    SELECT NULLIF(btrim(physical_address),'') INTO v_address
    FROM public.suppliers WHERE id=NEW.supplier_id;
    IF v_address IS NULL THEN
      RAISE EXCEPTION 'This supplier has not added a pickup address yet. Choose delivery or contact the supplier.' USING ERRCODE='22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_require_supplier_pickup_address_for_collection ON public.marketplace_orders;
CREATE TRIGGER trg_require_supplier_pickup_address_for_collection
BEFORE INSERT OR UPDATE OF fulfilment_method ON public.marketplace_orders
FOR EACH ROW EXECUTE FUNCTION public.require_supplier_pickup_address_for_collection();

ALTER TABLE public.marketplace_route_quotes
  ADD COLUMN IF NOT EXISTS origin_lat double precision,
  ADD COLUMN IF NOT EXISTS origin_lng double precision;
