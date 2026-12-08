CREATE OR REPLACE FUNCTION public.supplier_catalogue_with_dimensions()
RETURNS TABLE(id uuid,name text,description text,category text,brand text,sku text,unit text,pack_size numeric,pack_size_unit text,
 unit_weight_kg numeric,unit_volume_litres numeric,currency text,unit_price numeric,effective_price numeric,image_path text,
 stock_on_hand numeric,stock_reserved numeric,stock_available numeric,low_stock_threshold numeric,min_order_qty numeric,
 max_order_qty numeric,is_active boolean,is_published boolean,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT p.id,p.name,p.description,p.category,p.brand,p.sku,p.unit,p.pack_size,p.pack_size_unit,p.unit_weight_kg,p.unit_volume_litres,
 p.currency,p.unit_price,effective_unit_price(p.id,1),p.image_path,p.stock_on_hand,p.stock_reserved,
 greatest(p.stock_on_hand-p.stock_reserved,0),p.low_stock_threshold,p.min_order_qty,p.max_order_qty,p.is_active,p.is_published,p.created_at
 FROM public.supplier_products p WHERE p.supplier_id=public.current_supplier_id() ORDER BY p.created_at DESC;
$$;
REVOKE ALL ON FUNCTION public.supplier_catalogue_with_dimensions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.supplier_catalogue_with_dimensions() TO authenticated;
