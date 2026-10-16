/*
# Add ration plan tables

1. New Tables
- `ration_plans` — named feed plans for a farm (e.g. "Lactating Cow Ration").
  - id (uuid PK), farm_id (uuid FK -> farms),
  - name (text, e.g. "Lactating Cow Diet"),
  - description (text),
  - target_group (text: Lactating, Dry, Heifer, Calf, All),
  - daily_feed_cost (numeric, computed: total cost of all components per day),
  - is_active (boolean, default true),
  - created_at, updated_at (timestamptz)
- `ration_components` — individual feed items that make up a ration plan.
  - id (uuid PK), ration_plan_id (uuid FK -> ration_plans ON DELETE CASCADE),
  - farm_id (uuid FK -> farms),
  - feed_inventory_id (uuid FK -> feed_inventory ON DELETE CASCADE),
  - quantity_per_day (numeric, amount fed per cow per day),
  - unit (text, inherited from feed_inventory but stored for display),
  - created_at (timestamptz)

2. Security
- RLS enabled on both tables.
- CRUD policies scoped to authenticated users with farm access via user_has_farm_access().
- 4 policies per table (SELECT, INSERT, UPDATE, DELETE).
- Index on ration_plans.farm_id and ration_components.ration_plan_id.

3. Important Notes
- daily_feed_cost on ration_plans is maintained by a trigger that sums
  (quantity_per_day * cost_per_unit) across all components whenever components
  are inserted, updated, or deleted.
- This enables cost-per-cow and cost-per-litre calculations in the UI.
*/

CREATE TABLE IF NOT EXISTS public.ration_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text DEFAULT '',
  target_group text NOT NULL DEFAULT 'All',
  daily_feed_cost numeric NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ration_plans_farm_id ON public.ration_plans(farm_id);

ALTER TABLE public.ration_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_ration_plans" ON public.ration_plans;
CREATE POLICY "select_own_ration_plans" ON public.ration_plans
  FOR SELECT TO authenticated USING (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "insert_own_ration_plans" ON public.ration_plans;
CREATE POLICY "insert_own_ration_plans" ON public.ration_plans
  FOR INSERT TO authenticated WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "update_own_ration_plans" ON public.ration_plans;
CREATE POLICY "update_own_ration_plations" ON public.ration_plans
  FOR UPDATE TO authenticated USING (public.user_has_farm_access(farm_id))
  WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "update_own_ration_plations" ON public.ration_plans;
CREATE POLICY "update_own_ration_plans" ON public.ration_plans
  FOR UPDATE TO authenticated USING (public.user_has_farm_access(farm_id))
  WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "delete_own_ration_plans" ON public.ration_plans;
CREATE POLICY "delete_own_ration_plans" ON public.ration_plans
  FOR DELETE TO authenticated USING (public.user_has_farm_access(farm_id));

CREATE TABLE IF NOT EXISTS public.ration_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ration_plan_id uuid NOT NULL REFERENCES public.ration_plans(id) ON DELETE CASCADE,
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  feed_inventory_id uuid NOT NULL REFERENCES public.feed_inventory(id) ON DELETE CASCADE,
  quantity_per_day numeric NOT NULL DEFAULT 0,
  unit text NOT NULL DEFAULT 'kg',
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ration_components_plan_id ON public.ration_components(ration_plan_id);
CREATE INDEX IF NOT EXISTS idx_ration_components_farm_id ON public.ration_components(farm_id);

ALTER TABLE public.ration_components ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_ration_components" ON public.ration_components;
CREATE POLICY "select_own_ration_components" ON public.ration_components
  FOR SELECT TO authenticated USING (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "insert_own_ration_components" ON public.ration_components;
CREATE POLICY "insert_own_ration_components" ON public.ration_components
  FOR INSERT TO authenticated WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "update_own_ration_components" ON public.ration_components;
CREATE POLICY "update_own_ration_components" ON public.ration_components
  FOR UPDATE TO authenticated USING (public.user_has_farm_access(farm_id))
  WITH CHECK (public.user_has_farm_access(farm_id));

DROP POLICY IF EXISTS "delete_own_ration_components" ON public.ration_components;
CREATE POLICY "delete_own_ration_components" ON public.ration_components
  FOR DELETE TO authenticated USING (public.user_has_farm_access(farm_id));

-- Trigger: recalculate daily_feed_cost when components change
CREATE OR REPLACE FUNCTION public.recalc_ration_cost()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_plan_id uuid;
  v_total numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_plan_id := NEW.ration_plan_id;
  ELSIF TG_OP = 'UPDATE' THEN
    v_plan_id := NEW.ration_plan_id;
  ELSIF TG_OP = 'DELETE' THEN
    v_plan_id := OLD.ration_plan_id;
  END IF;

  SELECT COALESCE(SUM(rc.quantity_per_day * fi.cost_per_unit), 0)
  INTO v_total
  FROM ration_components rc
  JOIN feed_inventory fi ON fi.id = rc.feed_inventory_id
  WHERE rc.ration_plan_id = v_plan_id;

  UPDATE ration_plans SET daily_feed_cost = v_total, updated_at = now()
  WHERE id = v_plan_id;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

DROP TRIGGER IF EXISTS trg_ration_cost_insert ON public.ration_components;
CREATE TRIGGER trg_ration_cost_insert
  AFTER INSERT ON public.ration_components
  FOR EACH ROW EXECUTE FUNCTION public.recalc_ration_cost();

DROP TRIGGER IF EXISTS trg_ration_cost_update ON public.ration_components;
CREATE TRIGGER trg_ration_cost_update
  AFTER UPDATE ON public.ration_components
  FOR EACH ROW EXECUTE FUNCTION public.recalc_ration_cost();

DROP TRIGGER IF EXISTS trg_ration_cost_delete ON public.ration_components;
CREATE TRIGGER trg_ration_cost_delete
  AFTER DELETE ON public.ration_components
  FOR EACH ROW EXECUTE FUNCTION public.recalc_ration_cost();
