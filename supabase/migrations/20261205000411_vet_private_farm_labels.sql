-- Expose only the names and locations of farms connected to the signed-in veterinarian.
CREATE OR REPLACE FUNCTION public.get_my_vet_farm_labels(p_farm_ids uuid[] DEFAULT NULL)
RETURNS TABLE(farm_id uuid, farm_name text, farm_location text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT f.id, f.name, f.location
  FROM public.farms f
  JOIN public.farm_veterinarians fv ON fv.farm_id = f.id
  WHERE fv.veterinarian_user_id = auth.uid()
    AND (p_farm_ids IS NULL OR f.id = ANY(p_farm_ids))
    AND EXISTS (
      SELECT 1
      FROM public.veterinarian_profiles vp
      WHERE vp.user_id = auth.uid()
        AND vp.verification_status = 'APPROVED'
    )
$$;

REVOKE ALL ON FUNCTION public.get_my_vet_farm_labels(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_vet_farm_labels(uuid[]) TO authenticated;
