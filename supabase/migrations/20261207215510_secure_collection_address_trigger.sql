CREATE OR REPLACE FUNCTION public.require_supplier_pickup_address_for_collection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE v_address text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
  END IF;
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
REVOKE EXECUTE ON FUNCTION public.require_supplier_pickup_address_for_collection() FROM PUBLIC,anon,authenticated;
