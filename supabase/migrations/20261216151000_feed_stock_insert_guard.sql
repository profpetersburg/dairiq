-- Guard all feed transaction inserts against invalid quantities, cross-farm IDs,
-- and stock deductions that would take inventory below zero.
CREATE OR REPLACE FUNCTION public.update_feed_stock_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF NEW.quantity IS NULL OR NEW.quantity <= 0 THEN
    RAISE EXCEPTION 'Feed transaction quantity must be greater than zero';
  END IF;

  IF NEW.type = 'RESTOCK' THEN
    UPDATE public.feed_inventory
      SET current_stock = current_stock + NEW.quantity, updated_at = now()
      WHERE id = NEW.feed_inventory_id AND farm_id = NEW.farm_id;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
  ELSIF NEW.type = 'CONSUME' THEN
    UPDATE public.feed_inventory
      SET current_stock = current_stock - NEW.quantity, updated_at = now()
      WHERE id = NEW.feed_inventory_id AND farm_id = NEW.farm_id
        AND current_stock >= NEW.quantity;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated = 0 THEN
      RAISE EXCEPTION 'Insufficient feed stock or feed item does not belong to this farm';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported feed transaction type: %', NEW.type;
  END IF;

  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Feed item does not belong to this farm';
  END IF;
  RETURN NEW;
END;
$$;

-- Ensure the existing stock triggers continue to call the guarded handlers.
DROP TRIGGER IF EXISTS trg_feed_stock_insert ON public.feed_transactions;
CREATE TRIGGER trg_feed_stock_insert
AFTER INSERT ON public.feed_transactions
FOR EACH ROW EXECUTE FUNCTION public.update_feed_stock_on_insert();
