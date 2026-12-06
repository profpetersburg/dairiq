CREATE OR REPLACE FUNCTION public.get_my_vet_farm_labels(p_farm_ids uuid[] DEFAULT NULL)
RETURNS TABLE(farm_id uuid, farm_name text, farm_location text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT f.id, f.name, f.location
  FROM public.farms AS f
  WHERE f.id = ANY(COALESCE(p_farm_ids, ARRAY[]::uuid[]))
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.farm_veterinarians AS fv
      WHERE fv.farm_id = f.id
        AND fv.veterinarian_user_id = auth.uid()
    );
$$;

REVOKE ALL ON FUNCTION public.get_my_vet_farm_labels(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_vet_farm_labels(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.get_my_vet_farm_labels(uuid[]) IS
  'Returns farm display labels only for farms linked to the authenticated veterinarian; does not grant access to farm records.';