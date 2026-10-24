/*
# Marketplace Phase 2 — catalogue read functions

Two SECURITY DEFINER read functions so the storefront and the supplier portal each get
one call with the columns they are allowed to see, instead of the client joining tables
whose policies deliberately hide other suppliers' rows.

`marketplace_browse_products` is the buyer-facing search. It cannot leak a seller's
contact details or a hidden product: the supplier columns returned are the public ones
only, and the WHERE clause pins `is_published AND is_active AND supplier_is_approved()`.
Search, category filter and sorting all happen in the database, so a large catalogue
pages with LIMIT/OFFSET rather than shipping every row to the browser.

`supplier_catalogue` returns the calling supplier's own products — including unpublished
drafts, which only they may see — with the effective (promotional) price and the quantity
already reserved by open orders, so the portal shows a truthful available figure.

Both are STABLE, SET search_path, revoked from anon, and granted only to authenticated.
*/

CREATE OR REPLACE FUNCTION marketplace_browse_products(
  p_search text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_supplier_id uuid DEFAULT NULL,
  p_product_id uuid DEFAULT NULL,
  p_sort text DEFAULT 'relevance',
  p_limit integer DEFAULT 24,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  supplier_id uuid,
  name text,
  description text,
  category text,
  brand text,
  sku text,
  unit text,
  pack_size numeric,
  pack_size_unit text,
  currency text,
  unit_price numeric,
  effective_price numeric,
  stock_available numeric,
  min_order_qty numeric,
  max_order_qty numeric,
  image_path text,
  supplier_name text,
  supplier_county text,
  supplier_town text,
  supplier_since timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    p.id,
    p.supplier_id,
    p.name,
    p.description,
    p.category,
    p.brand,
    p.sku,
    p.unit,
    p.pack_size,
    p.pack_size_unit,
    p.currency,
    p.unit_price,
    effective_unit_price(p.id, 1),
    greatest(p.stock_on_hand - p.stock_reserved, 0),
    p.min_order_qty,
    p.max_order_qty,
    p.image_path,
    coalesce(s.trading_name, s.legal_name),
    s.county,
    s.town,
    s.created_at
  FROM supplier_products p
  JOIN suppliers s ON s.id = p.supplier_id
  WHERE auth.uid() IS NOT NULL
    AND p.is_published
    AND p.is_active
    AND supplier_is_approved(p.supplier_id)
    AND (p_product_id IS NULL OR p.id = p_product_id)
    AND (p_supplier_id IS NULL OR p.supplier_id = p_supplier_id)
    AND (p_category IS NULL OR p_category = '' OR p.category = p_category)
    AND (
      p_search IS NULL OR btrim(p_search) = ''
      OR p.name ILIKE '%' || btrim(p_search) || '%'
      OR coalesce(p.brand, '') ILIKE '%' || btrim(p_search) || '%'
      OR coalesce(p.description, '') ILIKE '%' || btrim(p_search) || '%'
      OR coalesce(p.category, '') ILIKE '%' || btrim(p_search) || '%'
      OR coalesce(s.trading_name, s.legal_name, '') ILIKE '%' || btrim(p_search) || '%'
    )
  ORDER BY
    CASE WHEN p_sort = 'price_asc'  THEN effective_unit_price(p.id, 1) END ASC NULLS LAST,
    CASE WHEN p_sort = 'price_desc' THEN effective_unit_price(p.id, 1) END DESC NULLS LAST,
    CASE WHEN p_sort = 'newest'     THEN p.created_at END DESC NULLS LAST,
    CASE WHEN p_sort NOT IN ('price_asc', 'price_desc', 'newest') THEN p.name END ASC,
    p.name ASC
  LIMIT least(greatest(coalesce(p_limit, 24), 1), 60)
  OFFSET greatest(coalesce(p_offset, 0), 0);
$$;

REVOKE EXECUTE ON FUNCTION marketplace_browse_products(text, text, uuid, uuid, text, integer, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION marketplace_browse_products(text, text, uuid, uuid, text, integer, integer)
  TO authenticated;

CREATE OR REPLACE FUNCTION supplier_catalogue()
RETURNS TABLE (
  id uuid,
  name text,
  description text,
  category text,
  brand text,
  sku text,
  unit text,
  pack_size numeric,
  pack_size_unit text,
  currency text,
  unit_price numeric,
  effective_price numeric,
  image_path text,
  stock_on_hand numeric,
  stock_reserved numeric,
  stock_available numeric,
  low_stock_threshold numeric,
  min_order_qty numeric,
  max_order_qty numeric,
  is_active boolean,
  is_published boolean,
  created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    p.id, p.name, p.description, p.category, p.brand, p.sku, p.unit,
    p.pack_size, p.pack_size_unit, p.currency, p.unit_price,
    effective_unit_price(p.id, 1),
    p.image_path, p.stock_on_hand, p.stock_reserved,
    greatest(p.stock_on_hand - p.stock_reserved, 0),
    p.low_stock_threshold, p.min_order_qty, p.max_order_qty,
    p.is_active, p.is_published, p.created_at
  FROM supplier_products p
  WHERE p.supplier_id = current_supplier_id()
  ORDER BY p.created_at DESC;
$$;

REVOKE EXECUTE ON FUNCTION supplier_catalogue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supplier_catalogue() TO authenticated;
