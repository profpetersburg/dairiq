-- Live-animal listings are collection only. Keep existing freight and payment logic unchanged.
-- The unit "head" is reserved for a whole live animal and is snapshotted on order lines.
ALTER TABLE public.supplier_products
  ADD CONSTRAINT supplier_products_livestock_whole_head
  CHECK (
    CASE WHEN category IN ('Heifers', 'Dairy Cows', 'Bulls', 'Calves', 'Goats & Sheep', 'Pigs', 'Poultry', 'Other Farm Animals') THEN
      unit = 'head' AND pack_size IS NULL AND pack_size_unit IS NULL
      AND unit_weight_kg IS NULL AND unit_volume_litres IS NULL
      AND stock_on_hand BETWEEN 0 AND 2147483647 AND stock_on_hand = trunc(stock_on_hand)
      AND stock_reserved BETWEEN 0 AND 2147483647 AND stock_reserved = trunc(stock_reserved)
      AND min_order_qty BETWEEN 1 AND 2147483647 AND min_order_qty = trunc(min_order_qty)
      AND (max_order_qty IS NULL OR (max_order_qty BETWEEN 1 AND 2147483647 AND max_order_qty = trunc(max_order_qty)))
      AND (low_stock_threshold IS NULL OR (low_stock_threshold BETWEEN 0 AND 2147483647 AND low_stock_threshold = trunc(low_stock_threshold)))
    ELSE lower(btrim(unit)) <> 'head' END
  );

ALTER TABLE public.marketplace_order_items
  ADD CONSTRAINT marketplace_order_items_whole_animals
  CHECK (unit <> 'head' OR (quantity BETWEEN 1 AND 2147483647 AND quantity = trunc(quantity)));

CREATE SCHEMA IF NOT EXISTS marketplace_livestock_private;
REVOKE ALL ON SCHEMA marketplace_livestock_private FROM PUBLIC, anon, authenticated;

-- The legacy base checkout inserts lines before setting final fulfilment. Check
-- the final committed order, covering every RPC overload including legacy calls.
CREATE FUNCTION marketplace_livestock_private.require_collection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'marketplace_order_items' THEN
    v_id := NEW.order_id;
  ELSE
    v_id := NEW.id;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.marketplace_orders o
    WHERE o.id = v_id
      AND EXISTS (
        SELECT 1 FROM public.marketplace_order_items i
        WHERE i.order_id = o.id AND i.unit = 'head'
      )
      AND (
        o.fulfilment_method IS DISTINCT FROM 'COLLECTION'
        OR o.delivery_fee IS DISTINCT FROM 0
        OR o.selected_driver_id IS NOT NULL OR o.selected_vehicle_type IS NOT NULL
        OR o.delivery_address IS NOT NULL OR o.delivery_zone_id IS NOT NULL
        OR o.delivery_lat IS NOT NULL OR o.delivery_lng IS NOT NULL
      )
  ) THEN
    RAISE EXCEPTION 'Live farm animals are available for self-collection only.' USING ERRCODE = '22023';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION marketplace_livestock_private.require_collection() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER livestock_line_requires_collection
AFTER INSERT OR UPDATE ON public.marketplace_order_items
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (NEW.unit = 'head')
EXECUTE FUNCTION marketplace_livestock_private.require_collection();

CREATE CONSTRAINT TRIGGER livestock_order_requires_collection
AFTER UPDATE OF fulfilment_method, delivery_fee, selected_driver_id, selected_vehicle_type, delivery_address, delivery_zone_id, delivery_lat, delivery_lng ON public.marketplace_orders
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION marketplace_livestock_private.require_collection();
