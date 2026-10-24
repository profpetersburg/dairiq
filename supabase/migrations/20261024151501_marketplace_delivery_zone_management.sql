-- Supplier delivery zones had RLS policies but no table grants for `authenticated`,
-- so the feature was unreachable. Grant the verbs the policies already scope, and
-- keep anon out entirely.
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_delivery_zones TO authenticated;

REVOKE ALL ON supplier_delivery_zones FROM anon;

-- The buyer-side checkout quotes a fee before creating the order. It must call the
-- same function the order uses so the quote and the charge cannot disagree.
REVOKE EXECUTE ON FUNCTION resolve_delivery_fee(uuid, numeric, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION resolve_delivery_fee(uuid, numeric, numeric, numeric) TO authenticated;

-- Keep the updated_at column honest on zone edits.
CREATE OR REPLACE FUNCTION touch_supplier_delivery_zone()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_touch_supplier_delivery_zone ON supplier_delivery_zones;
CREATE TRIGGER trg_touch_supplier_delivery_zone
  BEFORE UPDATE ON supplier_delivery_zones
  FOR EACH ROW EXECUTE FUNCTION touch_supplier_delivery_zone();

-- Only one zone per supplier may carry a given name, so the checkout dropdown stays unambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_zones_supplier_name
  ON supplier_delivery_zones (supplier_id, lower(name));
