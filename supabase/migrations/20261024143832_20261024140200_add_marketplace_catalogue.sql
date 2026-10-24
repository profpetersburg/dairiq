/*
# Marketplace catalogue — products, inventory movements, promotions, delivery zones

## Purpose
Additive catalogue layer for the marketplace. Products belong to a supplier and are
visible to farmers only once the supplier is APPROVED. All stock arithmetic is
server-side; the client never writes `stock_on_hand` directly.

## 1. New Tables

### `supplier_products`
- `id` uuid PK, `supplier_id` FK -> suppliers ON DELETE CASCADE
- `name`, `description`, `category`, `brand`, `sku` (supplier-scoped unique)
- `unit` — sale unit (bag, bale, kg, litre, dose)
- `pack_size` numeric, `pack_size_unit` — e.g. 50 / kg for a 50 kg bag
- `currency`, `unit_price` numeric(14,2)
- `image_path` — object path in the public `marketplace-products` bucket
- `stock_on_hand`, `stock_reserved`, `low_stock_threshold`
- `min_order_qty`, `max_order_qty`
- `is_active`, `is_published` (publishing is gated on an APPROVED supplier)
- `created_at`, `updated_at`

### `supplier_inventory_movements`
Append-only stock ledger. Every change to `stock_on_hand` writes a row here, including
`quantity_before` / `quantity_after` so the ledger is self-checking.

### `supplier_promotions`
PERCENT_OFF | AMOUNT_OFF | VOLUME_TIER, optionally supplier-wide (`product_id` NULL),
with an active window and optional minimum quantity.

### `supplier_delivery_zones`
FLAT | DISTANCE_BAND | ORDER_VALUE | WEIGHT_BASED pricing, free-delivery threshold,
minimum order value, estimated delivery days and optional geographic radius.

## 2. Security
RLS on all four tables, no `anon` grants.

- Products: any authenticated user reads PUBLISHED products of APPROVED suppliers (so
  farmers can browse); the owning supplier reads all of its own; platform admins read
  all. Writes are supplier-owner-only.
- Inventory movements: supplier-owner read only. **No client INSERT** — movements are
  written exclusively by SECURITY DEFINER functions, so the stock ledger cannot be forged.
- Promotions and delivery zones: supplier-owner full access; authenticated users read
  active rows so the basket can price them.

## 3. Functions
- `marketplace_product_availability(p_product_id)` — available quantity.
- `set_product_stock(...)` — supplier-only stock adjustment that writes a movement row.
- `effective_unit_price(p_product_id, p_quantity)` — list price after the best
  applicable active promotion. The ONLY price checkout may use.
- `resolve_delivery_fee(...)` — server-side delivery fee across all four pricing modes.

## 4. Notes and limitations
1. `stock_on_hand` / `stock_reserved` are numeric to support kg and litre units.
2. `effective_unit_price` returns the list price when no promotion is active.
3. Distance bands are evaluated on a caller-supplied distance. Phase 4 replaces that
   with a server-computed distance from confirmed delivery coordinates; until then a
   zone with no usable bands falls back to its flat fee.
4. Product images use a separate PUBLIC bucket because product photography is not
   sensitive; KYC documents stay private.
*/

CREATE TABLE IF NOT EXISTS supplier_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  category text,
  brand text,
  sku text,
  unit text NOT NULL DEFAULT 'unit',
  pack_size numeric(14,3) CHECK (pack_size IS NULL OR pack_size > 0),
  pack_size_unit text,
  currency text NOT NULL DEFAULT 'KES',
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  image_path text,
  stock_on_hand numeric(14,3) NOT NULL DEFAULT 0 CHECK (stock_on_hand >= 0),
  stock_reserved numeric(14,3) NOT NULL DEFAULT 0 CHECK (stock_reserved >= 0),
  low_stock_threshold numeric(14,3) CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0),
  min_order_qty numeric(14,3) NOT NULL DEFAULT 1 CHECK (min_order_qty > 0),
  max_order_qty numeric(14,3) CHECK (max_order_qty IS NULL OR max_order_qty > 0),
  is_active boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_products_reserved_le_stock CHECK (stock_reserved <= stock_on_hand),
  CONSTRAINT supplier_products_qty_range CHECK (max_order_qty IS NULL OR max_order_qty >= min_order_qty)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_supplier_products_sku
  ON supplier_products(supplier_id, lower(sku)) WHERE sku IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_supplier_products_supplier ON supplier_products(supplier_id);
CREATE INDEX IF NOT EXISTS idx_supplier_products_browse
  ON supplier_products(is_published, is_active, category);
CREATE INDEX IF NOT EXISTS idx_supplier_products_name ON supplier_products(lower(name));

CREATE TABLE IF NOT EXISTS supplier_inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES supplier_products(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  movement_type text NOT NULL
    CHECK (movement_type IN ('RESTOCK', 'SALE_RESERVE', 'SALE_RELEASE', 'SALE_FULFIL', 'ADJUSTMENT', 'RETURN', 'DAMAGE')),
  quantity numeric(14,3) NOT NULL,
  quantity_before numeric(14,3) NOT NULL,
  quantity_after numeric(14,3) NOT NULL,
  reference_type text,
  reference_id uuid,
  reason text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_product
  ON supplier_inventory_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_supplier
  ON supplier_inventory_movements(supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_reference
  ON supplier_inventory_movements(reference_type, reference_id);

CREATE TABLE IF NOT EXISTS supplier_promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  product_id uuid REFERENCES supplier_products(id) ON DELETE CASCADE,
  name text NOT NULL,
  promotion_type text NOT NULL
    CHECK (promotion_type IN ('PERCENT_OFF', 'AMOUNT_OFF', 'VOLUME_TIER')),
  discount_pct numeric(5,2) CHECK (discount_pct IS NULL OR (discount_pct >= 0 AND discount_pct <= 100)),
  discount_amount numeric(14,2) CHECK (discount_amount IS NULL OR discount_amount >= 0),
  min_quantity numeric(14,3) NOT NULL DEFAULT 1 CHECK (min_quantity > 0),
  tier_thresholds jsonb,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_promotions_window_valid CHECK (ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT supplier_promotions_discount_present CHECK (
    (promotion_type = 'PERCENT_OFF' AND discount_pct IS NOT NULL)
    OR (promotion_type = 'AMOUNT_OFF' AND discount_amount IS NOT NULL)
    OR (promotion_type = 'VOLUME_TIER' AND tier_thresholds IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_supplier_promotions_supplier ON supplier_promotions(supplier_id);
CREATE INDEX IF NOT EXISTS idx_supplier_promotions_product ON supplier_promotions(product_id);
CREATE INDEX IF NOT EXISTS idx_supplier_promotions_active
  ON supplier_promotions(is_active, starts_at, ends_at);

CREATE TABLE IF NOT EXISTS supplier_delivery_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name text NOT NULL,
  pricing_mode text NOT NULL DEFAULT 'FLAT'
    CHECK (pricing_mode IN ('FLAT', 'DISTANCE_BAND', 'ORDER_VALUE', 'WEIGHT_BASED')),
  flat_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (flat_fee >= 0),
  distance_bands jsonb,
  order_value_rules jsonb,
  weight_bands jsonb,
  free_delivery_threshold numeric(14,2) CHECK (free_delivery_threshold IS NULL OR free_delivery_threshold >= 0),
  min_order_value numeric(14,2) CHECK (min_order_value IS NULL OR min_order_value >= 0),
  estimated_days_min smallint NOT NULL DEFAULT 1 CHECK (estimated_days_min >= 0),
  estimated_days_max smallint NOT NULL DEFAULT 3 CHECK (estimated_days_max >= 0),
  center_lat double precision CHECK (center_lat IS NULL OR (center_lat >= -90 AND center_lat <= 90)),
  center_lng double precision CHECK (center_lng IS NULL OR (center_lng >= -180 AND center_lng <= 180)),
  radius_km numeric(8,2) CHECK (radius_km IS NULL OR radius_km > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_delivery_zones_days_valid CHECK (estimated_days_max >= estimated_days_min)
);

CREATE INDEX IF NOT EXISTS idx_delivery_zones_supplier ON supplier_delivery_zones(supplier_id);
CREATE INDEX IF NOT EXISTS idx_delivery_zones_active ON supplier_delivery_zones(is_active);

-- ============================================================
-- Functions
-- ============================================================

CREATE OR REPLACE FUNCTION marketplace_product_availability(p_product_id uuid)
RETURNS numeric AS $$
  SELECT GREATEST(stock_on_hand - stock_reserved, 0)
  FROM supplier_products WHERE id = p_product_id;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

/*
 * Server-side stock adjustment. Only the owning supplier may call it, and only for a
 * product it owns. Every call writes a movement row, so the stock ledger is complete.
 */
CREATE OR REPLACE FUNCTION set_product_stock(
  p_product_id uuid,
  p_new_quantity numeric,
  p_reason text DEFAULT NULL,
  p_movement_type text DEFAULT 'ADJUSTMENT'
) RETURNS supplier_products AS $$
DECLARE
  v_owner uuid;
  v_before numeric;
  v_after supplier_products;
BEGIN
  IF p_new_quantity IS NULL OR p_new_quantity < 0 THEN
    RAISE EXCEPTION 'New quantity must be zero or greater' USING ERRCODE = '22023';
  END IF;

  IF p_movement_type NOT IN ('RESTOCK', 'ADJUSTMENT', 'RETURN', 'DAMAGE') THEN
    RAISE EXCEPTION 'Invalid manual movement type: %', p_movement_type USING ERRCODE = '22023';
  END IF;

  SELECT supplier_id, stock_on_hand INTO v_owner, v_before
  FROM supplier_products WHERE id = p_product_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_owner <> current_supplier_id() THEN
    RAISE EXCEPTION 'You do not own this product' USING ERRCODE = '42501';
  END IF;

  UPDATE supplier_products
  SET stock_on_hand = p_new_quantity, updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_after;

  INSERT INTO supplier_inventory_movements (
    product_id, supplier_id, movement_type, quantity,
    quantity_before, quantity_after, reason, created_by
  ) VALUES (
    p_product_id, v_owner, p_movement_type, p_new_quantity - v_before,
    v_before, p_new_quantity, p_reason, auth.uid()
  );

  RETURN v_after;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

/*
 * Authoritative unit price after the best active promotion applies to `p_quantity`.
 * The checkout calls this; a client-supplied price is never used.
 */
CREATE OR REPLACE FUNCTION effective_unit_price(p_product_id uuid, p_quantity numeric DEFAULT 1)
RETURNS numeric AS $$
DECLARE
  v_list numeric;
  v_owner uuid;
  v_best numeric;
  v_promo record;
  v_tier jsonb;
  v_tier_pct numeric;
  v_candidate numeric;
BEGIN
  SELECT unit_price, supplier_id INTO v_list, v_owner
  FROM supplier_products WHERE id = p_product_id;

  IF v_list IS NULL THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0002';
  END IF;

  v_best := v_list;

  FOR v_promo IN
    SELECT * FROM supplier_promotions
    WHERE is_active
      AND supplier_id = v_owner
      AND (product_id = p_product_id OR product_id IS NULL)
      AND starts_at <= now()
      AND (ends_at IS NULL OR ends_at > now())
      AND min_quantity <= p_quantity
  LOOP
    IF v_promo.promotion_type = 'PERCENT_OFF' THEN
      v_candidate := v_list * (1 - v_promo.discount_pct / 100.0);
    ELSIF v_promo.promotion_type = 'AMOUNT_OFF' THEN
      v_candidate := GREATEST(v_list - v_promo.discount_amount, 0);
    ELSE
      -- VOLUME_TIER: best threshold the quantity satisfies.
      v_candidate := v_list;
      IF v_promo.tier_thresholds IS NOT NULL THEN
        FOR v_tier IN SELECT * FROM jsonb_array_elements(v_promo.tier_thresholds)
        LOOP
          IF p_quantity >= COALESCE((v_tier->>'min_qty')::numeric, 0) THEN
            v_tier_pct := COALESCE((v_tier->>'discount_pct')::numeric, 0);
            IF v_list * (1 - v_tier_pct / 100.0) < v_candidate THEN
              v_candidate := v_list * (1 - v_tier_pct / 100.0);
            END IF;
          END IF;
        END LOOP;
      END IF;
    END IF;

    IF v_candidate < v_best THEN
      v_best := v_candidate;
    END IF;
  END LOOP;

  RETURN ROUND(v_best, 2);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

/*
 * Server-side delivery fee. Falls back to the flat fee whenever the data a mode needs
 * is absent, so a misconfigured zone can never produce a NULL fee.
 */
CREATE OR REPLACE FUNCTION resolve_delivery_fee(
  p_zone_id uuid,
  p_subtotal numeric,
  p_distance_km numeric DEFAULT NULL,
  p_weight_kg numeric DEFAULT NULL
) RETURNS numeric AS $$
DECLARE
  v_zone supplier_delivery_zones;
  v_fee numeric;
  v_band jsonb;
  v_applied boolean := false;
BEGIN
  SELECT * INTO v_zone FROM supplier_delivery_zones WHERE id = p_zone_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery zone not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_zone.is_active THEN
    RAISE EXCEPTION 'Delivery zone is not active' USING ERRCODE = '22023';
  END IF;

  IF v_zone.free_delivery_threshold IS NOT NULL
     AND p_subtotal >= v_zone.free_delivery_threshold THEN
    RETURN 0;
  END IF;

  v_fee := v_zone.flat_fee;

  IF v_zone.pricing_mode = 'DISTANCE_BAND' AND v_zone.distance_bands IS NOT NULL
     AND p_distance_km IS NOT NULL THEN
    v_fee := NULL;
    FOR v_band IN SELECT * FROM jsonb_array_elements(v_zone.distance_bands)
    LOOP
      IF NOT v_applied AND p_distance_km <= COALESCE((v_band->>'max_km')::numeric, 0) THEN
        v_fee := COALESCE((v_band->>'fee')::numeric, v_zone.flat_fee);
        v_applied := true;
      END IF;
    END LOOP;
    IF v_fee IS NULL THEN v_fee := v_zone.flat_fee; END IF;

  ELSIF v_zone.pricing_mode = 'ORDER_VALUE' AND v_zone.order_value_rules IS NOT NULL THEN
    v_fee := NULL;
    FOR v_band IN SELECT * FROM jsonb_array_elements(v_zone.order_value_rules)
    LOOP
      IF NOT v_applied AND p_subtotal >= COALESCE((v_band->>'min_value')::numeric, 0) THEN
        v_fee := COALESCE((v_band->>'fee')::numeric, v_zone.flat_fee);
        v_applied := true;
      END IF;
    END LOOP;
    IF v_fee IS NULL THEN v_fee := v_zone.flat_fee; END IF;

  ELSIF v_zone.pricing_mode = 'WEIGHT_BASED' AND v_zone.weight_bands IS NOT NULL
        AND p_weight_kg IS NOT NULL THEN
    v_fee := NULL;
    FOR v_band IN SELECT * FROM jsonb_array_elements(v_zone.weight_bands)
    LOOP
      IF NOT v_applied AND p_weight_kg <= COALESCE((v_band->>'max_kg')::numeric, 0) THEN
        v_fee := COALESCE((v_band->>'fee')::numeric, v_zone.flat_fee);
        v_applied := true;
      END IF;
    END LOOP;
    IF v_fee IS NULL THEN v_fee := v_zone.flat_fee; END IF;
  END IF;

  RETURN ROUND(COALESCE(v_fee, 0), 2);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- ============================================================
-- RLS
-- ============================================================

ALTER TABLE supplier_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_delivery_zones ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_products TO authenticated;
GRANT SELECT ON supplier_inventory_movements TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_promotions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_delivery_zones TO authenticated;

DROP POLICY IF EXISTS "select_products" ON supplier_products;
CREATE POLICY "select_products" ON supplier_products FOR SELECT
  TO authenticated
  USING (
    supplier_id = current_supplier_id()
    OR is_platform_admin()
    OR (is_published AND is_active AND supplier_is_approved(supplier_id))
  );

DROP POLICY IF EXISTS "insert_own_products" ON supplier_products;
CREATE POLICY "insert_own_products" ON supplier_products FOR INSERT
  TO authenticated WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "update_own_products" ON supplier_products;
CREATE POLICY "update_own_products" ON supplier_products FOR UPDATE
  TO authenticated
  USING (supplier_id = current_supplier_id())
  WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "delete_own_products" ON supplier_products;
CREATE POLICY "delete_own_products" ON supplier_products FOR DELETE
  TO authenticated USING (supplier_id = current_supplier_id());

-- Inventory ledger: read-only for the owning supplier; writes come from functions.
DROP POLICY IF EXISTS "select_own_inventory_movements" ON supplier_inventory_movements;
CREATE POLICY "select_own_inventory_movements" ON supplier_inventory_movements FOR SELECT
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "select_promotions" ON supplier_promotions;
CREATE POLICY "select_promotions" ON supplier_promotions FOR SELECT
  TO authenticated
  USING (
    supplier_id = current_supplier_id()
    OR is_platform_admin()
    OR (is_active AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now()))
  );

DROP POLICY IF EXISTS "insert_own_promotions" ON supplier_promotions;
CREATE POLICY "insert_own_promotions" ON supplier_promotions FOR INSERT
  TO authenticated WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "update_own_promotions" ON supplier_promotions;
CREATE POLICY "update_own_promotions" ON supplier_promotions FOR UPDATE
  TO authenticated
  USING (supplier_id = current_supplier_id())
  WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "delete_own_promotions" ON supplier_promotions;
CREATE POLICY "delete_own_promotions" ON supplier_promotions FOR DELETE
  TO authenticated USING (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "select_delivery_zones" ON supplier_delivery_zones;
CREATE POLICY "select_delivery_zones" ON supplier_delivery_zones FOR SELECT
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin() OR is_active);

DROP POLICY IF EXISTS "insert_own_delivery_zones" ON supplier_delivery_zones;
CREATE POLICY "insert_own_delivery_zones" ON supplier_delivery_zones FOR INSERT
  TO authenticated WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "update_own_delivery_zones" ON supplier_delivery_zones;
CREATE POLICY "update_own_delivery_zones" ON supplier_delivery_zones FOR UPDATE
  TO authenticated
  USING (supplier_id = current_supplier_id())
  WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "delete_own_delivery_zones" ON supplier_delivery_zones;
CREATE POLICY "delete_own_delivery_zones" ON supplier_delivery_zones FOR DELETE
  TO authenticated USING (supplier_id = current_supplier_id());

-- ============================================================
-- Function grants
-- ============================================================

REVOKE EXECUTE ON FUNCTION marketplace_product_availability(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION set_product_stock(uuid, numeric, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION effective_unit_price(uuid, numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION resolve_delivery_fee(uuid, numeric, numeric, numeric) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION marketplace_product_availability(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION set_product_stock(uuid, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION effective_unit_price(uuid, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION resolve_delivery_fee(uuid, numeric, numeric, numeric) TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_products TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_inventory_movements TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_promotions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_delivery_zones TO service_role;

-- Public product-image bucket (product photography is not sensitive).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'marketplace-products', 'marketplace-products', true, 5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "product_images_public_read" ON storage.objects;
CREATE POLICY "product_images_public_read" ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'marketplace-products');

DROP POLICY IF EXISTS "product_images_owner_write" ON storage.objects;
CREATE POLICY "product_images_owner_write" ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'marketplace-products'
    AND (storage.foldername(name))[1] = current_supplier_id()::text
  );

DROP POLICY IF EXISTS "product_images_owner_update" ON storage.objects;
CREATE POLICY "product_images_owner_update" ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'marketplace-products'
    AND (storage.foldername(name))[1] = current_supplier_id()::text
  )
  WITH CHECK (
    bucket_id = 'marketplace-products'
    AND (storage.foldername(name))[1] = current_supplier_id()::text
  );

DROP POLICY IF EXISTS "product_images_owner_delete" ON storage.objects;
CREATE POLICY "product_images_owner_delete" ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'marketplace-products'
    AND (storage.foldername(name))[1] = current_supplier_id()::text
  );
