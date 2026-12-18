-- Dedicated delivery contact; never copy payment or authentication phone numbers.
ALTER TABLE public.marketplace_orders
  ADD COLUMN IF NOT EXISTS delivery_contact_phone text;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.marketplace_orders'::regclass AND conname='marketplace_orders_delivery_contact_phone_format') THEN
    ALTER TABLE public.marketplace_orders
      ADD CONSTRAINT marketplace_orders_delivery_contact_phone_format
      CHECK (delivery_contact_phone IS NULL OR delivery_contact_phone ~ '^[+]?[0-9]{7,15}$');
  END IF;
END;
$constraint$;
COMMENT ON COLUMN public.marketplace_orders.delivery_contact_phone IS
  'Buyer-provided phone for coordinating this delivery; null for older orders and collection.';

-- Privileged work stays in a non-API schema; the public endpoints are invoker wrappers.
CREATE SCHEMA IF NOT EXISTS marketplace_contact_private;
REVOKE ALL ON SCHEMA marketplace_contact_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA marketplace_contact_private TO authenticated;

CREATE OR REPLACE FUNCTION marketplace_contact_private.create_order_with_contact(
  p_supplier_id uuid, p_items jsonb, p_delivery_address text, p_delivery_zone_id uuid,
  p_delivery_lat double precision, p_delivery_lng double precision,
  p_delivery_instructions text, p_farm_id uuid, p_fulfilment_method text,
  p_route_quote_id uuid, p_selected_vehicle_type text, p_selected_driver_id uuid,
  p_delivery_contact_phone text
) RETURNS public.marketplace_orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_order public.marketplace_orders%ROWTYPE;
  v_phone text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to place an order' USING ERRCODE='42501';
  END IF;
  IF p_fulfilment_method = 'DELIVERY' THEN
    v_phone := regexp_replace(btrim(coalesce(p_delivery_contact_phone,'')), '[[:space:]().-]', '', 'g');
    IF v_phone !~ '^[+]?[0-9]{7,15}$' THEN
      RAISE EXCEPTION 'Enter a valid delivery contact number' USING ERRCODE='22023';
    END IF;
  END IF;
  -- Existing checkout owns all pricing, availability, reservation and order validation.
  v_order := public.create_marketplace_order(
    p_supplier_id,p_items,p_delivery_address,p_delivery_zone_id,p_delivery_lat,
    p_delivery_lng,p_delivery_instructions,p_farm_id,p_fulfilment_method,
    p_route_quote_id,p_selected_vehicle_type,p_selected_driver_id
  );
  IF v_order.buyer_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Order ownership mismatch' USING ERRCODE='42501';
  END IF;
  IF v_phone IS NOT NULL THEN
    UPDATE public.marketplace_orders
       SET delivery_contact_phone = v_phone
     WHERE id = v_order.id AND buyer_user_id = auth.uid()
     RETURNING * INTO v_order;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order ownership mismatch' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN v_order;
END;
$$;
REVOKE ALL ON FUNCTION marketplace_contact_private.create_order_with_contact(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION marketplace_contact_private.create_order_with_contact(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_marketplace_order_with_contact(
  p_supplier_id uuid, p_items jsonb, p_delivery_address text, p_delivery_zone_id uuid,
  p_delivery_lat double precision, p_delivery_lng double precision,
  p_delivery_instructions text, p_farm_id uuid, p_fulfilment_method text,
  p_route_quote_id uuid, p_selected_vehicle_type text, p_selected_driver_id uuid,
  p_delivery_contact_phone text
) RETURNS public.marketplace_orders
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  SELECT marketplace_contact_private.create_order_with_contact(
    p_supplier_id,p_items,p_delivery_address,p_delivery_zone_id,p_delivery_lat,
    p_delivery_lng,p_delivery_instructions,p_farm_id,p_fulfilment_method,
    p_route_quote_id,p_selected_vehicle_type,p_selected_driver_id,p_delivery_contact_phone
  );
$$;
REVOKE ALL ON FUNCTION public.create_marketplace_order_with_contact(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_marketplace_order_with_contact(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid,text,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION marketplace_contact_private.driver_queue_with_contacts()
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT to_jsonb(q) || jsonb_build_object(
    -- The legacy queue named the supplier contact recipient_phone.
    'supplier_phone', CASE WHEN q.assignment_status IN ('ACCEPTED','IN_TRANSIT','ARRIVED') THEN q.recipient_phone ELSE NULL END,
    'recipient_phone', CASE WHEN q.assignment_status IN ('ACCEPTED','IN_TRANSIT','ARRIVED') THEN o.delivery_contact_phone ELSE NULL END
  )
  FROM public.driver_delivery_queue() q
  JOIN public.delivery_assignments a ON a.id = q.assignment_id AND a.order_id = q.order_id
  JOIN public.delivery_drivers d ON d.id = a.driver_id
  JOIN public.marketplace_orders o ON o.id = a.order_id AND o.supplier_id = a.supplier_id
  WHERE auth.uid() IS NOT NULL
    AND d.user_id = auth.uid() AND d.is_active AND d.verification_status = 'VERIFIED'
  ORDER BY CASE q.assignment_status WHEN 'ASSIGNED' THEN 0 WHEN 'ACCEPTED' THEN 1 WHEN 'IN_TRANSIT' THEN 2 WHEN 'ARRIVED' THEN 3 ELSE 4 END,
    q.assigned_at DESC;
$$;
REVOKE ALL ON FUNCTION marketplace_contact_private.driver_queue_with_contacts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION marketplace_contact_private.driver_queue_with_contacts() TO authenticated;

CREATE OR REPLACE FUNCTION public.driver_delivery_queue_with_contacts()
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT * FROM marketplace_contact_private.driver_queue_with_contacts();
$$;
REVOKE ALL ON FUNCTION public.driver_delivery_queue_with_contacts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_delivery_queue_with_contacts() TO authenticated;

NOTIFY pgrst, 'reload schema';
