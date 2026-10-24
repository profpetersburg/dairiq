-- Two functions still run with the caller's search_path. A caller-controlled search path can
-- shadow the objects they reference, so pin them to public like every other function here.
ALTER FUNCTION public.marketplace_categories() SET search_path TO 'public';
ALTER FUNCTION public.touch_order_rating() SET search_path TO 'public';
