/*
# Create feed management tables

1. New Tables
- `feed_inventory` — tracks feed types per farm with current stock, unit, reorder threshold, and cost per unit.
  - id (uuid PK), farm_id (uuid FK -> farms), name (text, e.g. "Dairy Meal"), 
    category (text: Concentrate, Forage, Mineral, Supplement, Other),
    unit (text: kg, bags, bales, litres), 
    current_stock (numeric, default 0),
    reorder_level (numeric, default 0 — triggers low-stock alert when stock falls below this),
    cost_per_unit (numeric, default 0),
    notes (text),
    created_at, updated_at (timestamptz)
- `feed_transactions` — records feed restocks and consumption.
  - id (uuid PK), feed_inventory_id (uuid FK -> feed_inventory),
    farm_id (uuid FK -> farms),
    type (text: RESTOCK or CONSUME),
    quantity (numeric, positive for restock, positive value consumed),
    date (date),
    notes (text),
    created_at (timestamptz)

2. Security
- RLS enabled on both tables.
- CRUD policies scoped to authenticated users with farm access via user_has_farm_access().
- 4 policies per table (SELECT, INSERT, UPDATE, DELETE).
- Index on feed_inventory.farm_id and feed_transactions.farm_id for query performance.

3. Important Notes
- When a feed_transaction is inserted, the feed_inventory.current_stock is updated via trigger:
  - RESTOCK adds quantity to current_stock
  - CONSUME subtracts quantity from current_stock
- A trigger also updates feed_inventory.updated_at on any stock change.
*/

CREATE TABLE IF NOT EXISTS public.feed_inventory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Other',
  unit text NOT NULL DEFAULT 'kg',
  current_stock numeric NOT NULL DEFAULT 0,
  reorder_level numeric NOT NULL DEFAULT 0,
  cost_per_unit numeric NOT NULL DEFAULT 0,
  notes text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_feed_inventory_farm_id ON public.feed_inventory(farm_id);

ALTER TABLE public.feed_inventory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_feed_inventory" ON public.feed_inventory;
CREATE POLICY "select_own_feed_inventory" ON public.feed_inventory
  FOR SELECT TO authenticated USING (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "insert_own_feed_inventory" ON public.feed_inventory;
CREATE POLICY "insert_own_feed_inventory" ON public.feed_inventory
  FOR INSERT TO authenticated WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "update_own_feed_inventory" ON public.feed_inventory;
CREATE POLICY "update_own_feed_inventory" ON public.feed_inventory
  FOR UPDATE TO authenticated USING (public.user_has_farm_access(farm_id))
  WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "delete_own_feed_inventory" ON public.feed_inventory;
CREATE POLICY "delete_own_feed_inventory" ON public.feed_inventory
  FOR DELETE TO authenticated USING (public.user_has_farm_access(farm_id));

CREATE TABLE IF NOT EXISTS public.feed_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feed_inventory_id uuid NOT NULL REFERENCES public.feed_inventory(id) ON DELETE CASCADE,
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('RESTOCK', 'CONSUME')),
  quantity numeric NOT NULL DEFAULT 0,
  date date NOT NULL DEFAULT CURRENT_DATE,
  notes text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_feed_transactions_farm_id ON public.feed_transactions(farm_id);
CREATE INDEX IF NOT EXISTS idx_feed_transactions_feed_id ON public.feed_transactions(feed_inventory_id);

ALTER TABLE public.feed_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_feed_transactions" ON public.feed_transactions;
CREATE POLICY "select_own_feed_transactions" ON public.feed_transactions
  FOR SELECT TO authenticated USING (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "insert_own_feed_transactions" ON public.feed_transactions;
CREATE POLICY "insert_own_feed_transactions" ON public.feed_transactions
  FOR INSERT TO authenticated WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "update_own_feed_transactions" ON public.feed_transactions;
CREATE POLICY "update_own_feed_transactions" ON public.feed_transactions
  FOR UPDATE TO authenticated USING (public.user_has_farm_access(farm_id))
  WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "delete_own_feed_transactions" ON public.feed_transactions;
CREATE POLICY "delete_own_feed_transactions" ON public.feed_transactions
  FOR DELETE TO authenticated USING (public.user_has_farm_access(farm_id));

-- Trigger: update feed_inventory.current_stock when a transaction is inserted
CREATE OR REPLACE FUNCTION public.update_feed_stock_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.type = 'RESTOCK' THEN
    UPDATE feed_inventory SET current_stock = current_stock + NEW.quantity, updated_at = now()
    WHERE id = NEW.feed_inventory_id;
  ELSIF NEW.type = 'CONSUME' THEN
    UPDATE feed_inventory SET current_stock = current_stock - NEW.quantity, updated_at = now()
    WHERE id = NEW.feed_inventory_id;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_feed_stock_insert ON public.feed_transactions;
CREATE TRIGGER trg_feed_stock_insert
  AFTER INSERT ON public.feed_transactions
  FOR EACH ROW EXECUTE FUNCTION public.update_feed_stock_on_insert();

-- Trigger: reverse stock change when a transaction is deleted
CREATE OR REPLACE FUNCTION public.reverse_feed_stock_on_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.type = 'RESTOCK' THEN
    UPDATE feed_inventory SET current_stock = current_stock - OLD.quantity, updated_at = now()
    WHERE id = OLD.feed_inventory_id;
  ELSIF OLD.type = 'CONSUME' THEN
    UPDATE feed_inventory SET current_stock = current_stock + OLD.quantity, updated_at = now()
    WHERE id = OLD.feed_inventory_id;
  END IF;
  RETURN OLD;
END;
$function$;

DROP TRIGGER IF EXISTS trg_feed_stock_delete ON public.feed_transactions;
CREATE TRIGGER trg_feed_stock_delete
  AFTER DELETE ON public.feed_transactions
  FOR EACH ROW EXECUTE FUNCTION public.reverse_feed_stock_on_delete();

-- Trigger: reverse old and apply new when a transaction is updated
CREATE OR REPLACE FUNCTION public.update_feed_stock_on_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Reverse old effect
  IF OLD.type = 'RESTOCK' THEN
    UPDATE feed_inventory SET current_stock = current_stock - OLD.quantity WHERE id = OLD.feed_inventory_id;
  ELSIF OLD.type = 'CONSUME' THEN
    UPDATE feed_inventory SET current_stock = current_stock + OLD.quantity WHERE id = OLD.feed_inventory_id;
  END IF;
  -- Apply new effect
  IF NEW.type = 'RESTOCK' THEN
    UPDATE feed_inventory SET current_stock = current_stock + NEW.quantity, updated_at = now() WHERE id = NEW.feed_inventory_id;
  ELSIF NEW.type = 'CONSUME' THEN
    UPDATE feed_inventory SET current_stock = current_stock - NEW.quantity, updated_at = now() WHERE id = NEW.feed_inventory_id;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_feed_stock_update ON public.feed_transactions;
CREATE TRIGGER trg_feed_stock_update
  AFTER UPDATE ON public.feed_transactions
  FOR EACH ROW EXECUTE FUNCTION public.update_feed_stock_on_update();
