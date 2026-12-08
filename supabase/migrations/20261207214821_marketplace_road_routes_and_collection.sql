ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS location_lat double precision,
  ADD COLUMN IF NOT EXISTS location_lng double precision;

ALTER TABLE public.marketplace_orders
  ADD COLUMN IF NOT EXISTS fulfilment_method text NOT NULL DEFAULT 'DELIVERY',
  ADD COLUMN IF NOT EXISTS delivery_distance_km numeric;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.marketplace_orders'::regclass
      AND conname='marketplace_orders_fulfilment_method_check'
  ) THEN
    ALTER TABLE public.marketplace_orders
      ADD CONSTRAINT marketplace_orders_fulfilment_method_check
      CHECK (fulfilment_method IN ('DELIVERY','COLLECTION'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.marketplace_route_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  delivery_zone_id uuid NOT NULL REFERENCES public.supplier_delivery_zones(id) ON DELETE CASCADE,
  destination_lat double precision NOT NULL,
  destination_lng double precision NOT NULL,
  road_distance_km numeric NOT NULL CHECK (road_distance_km > 0 AND road_distance_km <= 1000),
  duration_seconds integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  used_at timestamptz
);

ALTER TABLE public.marketplace_route_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_route_quotes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.marketplace_route_quotes TO service_role;

CREATE INDEX IF NOT EXISTS marketplace_route_quotes_buyer_expiry_idx
  ON public.marketplace_route_quotes (buyer_user_id, expires_at DESC)
  WHERE used_at IS NULL;

CREATE OR REPLACE FUNCTION public.create_marketplace_order(
  p_supplier_id uuid,
  p_items jsonb,
  p_delivery_address text,
  p_delivery_zone_id uuid,
  p_delivery_lat double precision,
  p_delivery_lng double precision,
  p_delivery_instructions text,
  p_farm_id uuid,
  p_fulfilment_method text,
  p_route_quote_id uuid
) RETURNS public.marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_order public.marketplace_orders%ROWTYPE;
  v_quote public.marketplace_route_quotes%ROWTYPE;
  v_weight numeric := 0;
  v_delivery_fee numeric := 0;
  v_basis numeric := 0;
  v_commission numeric := 0;
  v_commission_cap numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to place an order' USING ERRCODE='42501';
  END IF;

  IF p_fulfilment_method NOT IN ('DELIVERY','COLLECTION') THEN
    RAISE EXCEPTION 'Choose delivery or self-collection' USING ERRCODE='22023';
  END IF;

  IF p_fulfilment_method = 'COLLECTION' THEN
    IF p_route_quote_id IS NOT NULL OR p_delivery_zone_id IS NOT NULL THEN
      RAISE EXCEPTION 'Collection orders cannot have a delivery route or delivery zone' USING ERRCODE='22023';
    END IF;
    v_order := public.create_marketplace_order(
      p_supplier_id,p_items,NULL,NULL,NULL,NULL,NULL,p_farm_id
    );
    UPDATE public.marketplace_orders
    SET fulfilment_method='COLLECTION',delivery_fee=0,delivery_distance_km=NULL,
        delivery_address=NULL,delivery_lat=NULL,delivery_lng=NULL,
        delivery_instructions=NULL,total_amount=subtotal,updated_at=now()
    WHERE id=v_order.id RETURNING * INTO v_order;
    RETURN v_order;
  END IF;

  IF p_delivery_zone_id IS NULL OR p_route_quote_id IS NULL
     OR NULLIF(btrim(COALESCE(p_delivery_address,'')),'') IS NULL THEN
    RAISE EXCEPTION 'Delivery requires an address, delivery zone and current road-distance quote' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_quote FROM public.marketplace_route_quotes
  WHERE id=p_route_quote_id AND buyer_user_id=auth.uid()
    AND supplier_id=p_supplier_id AND delivery_zone_id=p_delivery_zone_id
    AND used_at IS NULL AND expires_at>now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The delivery quote has expired. Please calculate the route again.' USING ERRCODE='22023';
  END IF;

  IF p_delivery_lat IS NULL OR p_delivery_lng IS NULL
     OR abs(p_delivery_lat-v_quote.destination_lat)>0.0005
     OR abs(p_delivery_lng-v_quote.destination_lng)>0.0005 THEN
    RAISE EXCEPTION 'The delivery location changed. Please recalculate the route.' USING ERRCODE='22023';
  END IF;

  v_order := public.create_marketplace_order(
    p_supplier_id,p_items,p_delivery_address,p_delivery_zone_id,
    v_quote.destination_lat,v_quote.destination_lng,p_delivery_instructions,p_farm_id
  );

  SELECT COALESCE(sum(COALESCE(pack_size,0)*quantity),0) INTO v_weight
  FROM public.marketplace_order_items WHERE order_id=v_order.id;

  v_delivery_fee := public.resolve_delivery_fee(
    p_delivery_zone_id,v_order.subtotal,v_quote.road_distance_km,
    CASE WHEN v_weight>0 THEN v_weight ELSE NULL END
  );
  v_basis := CASE WHEN v_order.commission_basis='PRODUCT_SUBTOTAL_PLUS_DELIVERY'
    THEN v_order.subtotal+v_delivery_fee ELSE v_order.subtotal END;
  v_commission := ROUND(v_basis*COALESCE(v_order.commission_pct,0)/100.0,2);

  SELECT max_commission_amount INTO v_commission_cap
  FROM public.marketplace_commission_configs
  WHERE (supplier_id=p_supplier_id OR supplier_id IS NULL)
    AND effective_from<=now() AND (effective_to IS NULL OR effective_to>now())
  ORDER BY (supplier_id IS NOT NULL) DESC,effective_from DESC LIMIT 1;
  IF v_commission_cap IS NOT NULL THEN v_commission:=LEAST(v_commission,v_commission_cap); END IF;

  UPDATE public.marketplace_orders
  SET fulfilment_method='DELIVERY',delivery_distance_km=v_quote.road_distance_km,
      delivery_fee=v_delivery_fee,total_amount=subtotal+v_delivery_fee,
      commission_amount=v_commission,supplier_payable=GREATEST(subtotal-v_commission,0),
      updated_at=now()
  WHERE id=v_order.id RETURNING * INTO v_order;

  UPDATE public.marketplace_route_quotes SET used_at=now() WHERE id=v_quote.id;
  RETURN v_order;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_marketplace_order(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_marketplace_order(uuid,jsonb,text,uuid,double precision,double precision,text,uuid,text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_collection_driver_assignment()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.marketplace_orders WHERE id=NEW.order_id AND fulfilment_method='COLLECTION') THEN
    RAISE EXCEPTION 'This order is for buyer collection and cannot be assigned to a driver' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_reject_collection_driver_assignment ON public.delivery_assignments;
CREATE TRIGGER trg_reject_collection_driver_assignment
BEFORE INSERT ON public.delivery_assignments
FOR EACH ROW EXECUTE FUNCTION public.reject_collection_driver_assignment();
