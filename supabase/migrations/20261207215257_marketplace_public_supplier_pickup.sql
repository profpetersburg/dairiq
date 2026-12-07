CREATE OR REPLACE FUNCTION public.marketplace_public_supplier_pickup(p_supplier_id uuid)
RETURNS TABLE(physical_address text,county text,town text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public
AS $$
  SELECT s.physical_address,s.county,s.town
  FROM public.suppliers s
  WHERE s.id=p_supplier_id AND auth.uid() IS NOT NULL
    AND (public.supplier_is_approved(s.id) OR s.user_id=auth.uid() OR public.is_platform_admin());
$$;
REVOKE EXECUTE ON FUNCTION public.marketplace_public_supplier_pickup(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.marketplace_public_supplier_pickup(uuid) TO authenticated;
