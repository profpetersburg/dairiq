-- The compare table previously hardcoded "Not yet rated" because the browse function
-- carried no rating. The supplier aggregate columns already exist and are maintained by
-- refresh_rating_aggregates(), so expose them here. Adding OUT columns changes the
-- function's return type, which CREATE OR REPLACE cannot do, so drop and recreate with
-- the identical parameter list and re-grant EXECUTE afterwards.
DROP FUNCTION IF EXISTS public.marketplace_browse_products(text, text, uuid, uuid, text, integer, integer);

CREATE FUNCTION public.marketplace_browse_products(
  p_search text DEFAULT NULL::text,
  p_category text DEFAULT NULL::text,
  p_supplier_id uuid DEFAULT NULL::uuid,
  p_product_id uuid DEFAULT NULL::uuid,
  p_sort text DEFAULT 'relevance'::text,
  p_limit integer DEFAULT 24,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(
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
  supplier_since timestamp with time zone,
  supplier_rating_avg numeric,
  supplier_rating_count integer
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
  s.created_at,
  s.rating_avg,
  coalesce(s.rating_count, 0)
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
$function$;

-- Browsing requires a signed-in buyer, so anon never had legitimate access; the
-- recreate is the moment to state that explicitly rather than inherit a default.
REVOKE ALL ON FUNCTION public.marketplace_browse_products(text, text, uuid, uuid, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketplace_browse_products(text, text, uuid, uuid, text, integer, integer) TO authenticated, service_role;
