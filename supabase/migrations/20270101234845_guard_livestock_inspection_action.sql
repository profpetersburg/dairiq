CREATE OR REPLACE FUNCTION marketplace_livestock_private.record_inspection(p_order_id uuid,p_arrival boolean)
RETURNS public.marketplace_orders LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketplace_orders;
BEGIN
  IF auth.uid() IS NULL OR p_arrival IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR o.livestock_reserved_until IS NULL OR
     (p_arrival AND (o.supplier_id IS DISTINCT FROM public.current_supplier_id() OR NOT public.supplier_is_approved(o.supplier_id))) OR
     (NOT p_arrival AND o.buyer_user_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Reservation unavailable' USING ERRCODE='42501';
  END IF;
  IF o.status<>'PENDING_PAYMENT' OR o.fulfilment_method<>'COLLECTION' OR o.livestock_reserved_until<=now()
    OR o.currency<>'KES' OR o.total_amount<=0 THEN
    RAISE EXCEPTION 'Reservation expired or unavailable' USING ERRCODE='22023';
  END IF;
  IF p_arrival THEN
    UPDATE public.marketplace_orders SET livestock_arrival_at=COALESCE(livestock_arrival_at,now()),updated_at=now()
      WHERE id=o.id RETURNING * INTO o;
  ELSE
    IF o.livestock_arrival_at IS NULL THEN RAISE EXCEPTION 'Supplier must confirm your arrival first' USING ERRCODE='22023'; END IF;
    UPDATE public.marketplace_orders SET livestock_inspected_at=COALESCE(livestock_inspected_at,now()),updated_at=now()
      WHERE id=o.id RETURNING * INTO o;
  END IF;
  RETURN o;
END $$;
