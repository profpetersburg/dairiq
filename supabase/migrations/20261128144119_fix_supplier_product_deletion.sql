/*
# Fix supplier product deletion blocked by foreign key constraints

## Problem
Suppliers cannot delete products from their catalog. The delete operation fails with
"Your changes were not saved. Please try again." because:
1. `marketplace_order_items.product_id` has ON DELETE RESTRICT and is NOT NULL —
   any order item referencing the product blocks deletion, even for completed/cancelled orders.
2. `order_ratings.product_id` has ON DELETE NO ACTION — also blocks deletion.

The `marketplace_order_items` table already stores denormalized product fields
(`product_name`, `sku`, `unit`, `pack_size`) so order history is preserved even
without the live product row.

## Changes

### 1. marketplace_order_items.product_id — nullable + ON DELETE SET NULL
- ALTER COLUMN product_id DROP NOT NULL (allows the FK to be set NULL on product deletion)
- Recreate the foreign key constraint with ON DELETE SET NULL instead of RESTRICT
- Order history remains intact because the denormalized columns (product_name, sku, etc.)
  are copied at order time and do not depend on the product row existing.

### 2. order_ratings.product_id — ON DELETE SET NULL
- Recreate the foreign key constraint with ON DELETE SET NULL instead of NO ACTION
- The product_id was already nullable.

### 3. New function: delete_supplier_product(p_product_id uuid)
- SECURITY DEFINER function that:
  a) Verifies the calling user owns the product (supplier_id = current_supplier_id())
  b) Checks for active orders containing this product
     (active = status NOT IN terminal states: DELIVERED, CANCELLED, REFUNDED)
  c) If active orders exist: raises an exception with code P2003 and a descriptive message
  d) If no active orders: deletes the product (inventory movements and promotions cascade)
- REVOKE EXECUTE from PUBLIC/anon; GRANT EXECUTE to authenticated

### Security
- Function is SECURITY DEFINER with search_path = public
- Ownership check uses current_supplier_id() (SECURITY DEFINER, validated)
- Only the product owner can call this successfully
- Active-order check protects buyers with pending orders
*/

-- 1. Make marketplace_order_items.product_id nullable and change FK to SET NULL
ALTER TABLE marketplace_order_items ALTER COLUMN product_id DROP NOT NULL;

ALTER TABLE marketplace_order_items
  DROP CONSTRAINT marketplace_order_items_product_id_fkey;

ALTER TABLE marketplace_order_items
  ADD CONSTRAINT marketplace_order_items_product_id_fkey
  FOREIGN KEY (product_id) REFERENCES supplier_products(id)
  ON DELETE SET NULL;

-- 2. Change order_ratings.product_id FK to SET NULL
ALTER TABLE order_ratings
  DROP CONSTRAINT order_ratings_product_id_fkey;

ALTER TABLE order_ratings
  ADD CONSTRAINT order_ratings_product_id_fkey
  FOREIGN KEY (product_id) REFERENCES supplier_products(id)
  ON DELETE SET NULL;

-- 3. Create the delete_supplier_product function
CREATE OR REPLACE FUNCTION public.delete_supplier_product(p_product_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_supplier_id uuid;
  v_active_count integer;
BEGIN
  -- Verify the calling user owns this product
  SELECT sp.supplier_id INTO v_supplier_id
  FROM supplier_products sp
  WHERE sp.id = p_product_id;

  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_supplier_id <> current_supplier_id() THEN
    RAISE EXCEPTION 'You do not own this product' USING ERRCODE = 'P2003';
  END IF;

  -- Check for active orders (non-terminal statuses)
  SELECT COUNT(*) INTO v_active_count
  FROM marketplace_order_items oi
  JOIN marketplace_orders o ON o.id = oi.order_id
  WHERE oi.product_id = p_product_id
    AND o.status NOT IN ('DELIVERED', 'CANCELLED', 'REFUNDED');

  IF v_active_count > 0 THEN
    RAISE EXCEPTION 'This product has active orders and cannot be deleted'
    USING ERRCODE = 'P2003';
  END IF;

  -- Safe to delete: no active orders reference this product
  DELETE FROM supplier_products WHERE id = p_product_id;
END;
$$;

-- Revoke default EXECUTE from PUBLIC and anon, grant only to authenticated
REVOKE EXECUTE ON FUNCTION public.delete_supplier_product(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_supplier_product(uuid) TO authenticated;
