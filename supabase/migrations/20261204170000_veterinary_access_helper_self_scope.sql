-- Prevent authenticated callers from probing another user's farm access.
-- RLS and application calls pass auth.uid(); explicit user lookup is reserved
-- for platform superadmins and trusted database-side execution contexts.

CREATE OR REPLACE FUNCTION public.vet_has_farm_access(
  p_farm_id uuid,
  p_user_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_user uuid := COALESCE(p_user_id, auth.uid());
BEGIN
  IF v_user IS NULL THEN
    RETURN false;
  END IF;

  IF v_actor IS NOT NULL
     AND p_user_id IS NOT NULL
     AND p_user_id <> v_actor
     AND NOT public.is_platform_super_admin() THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.platform_users
    WHERE user_id = v_user
      AND platform_role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
  ) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.farm_memberships
    WHERE farm_id = p_farm_id
      AND user_id = v_user
      AND status = 'ACTIVE'
  ) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.farm_veterinarians fv
    JOIN public.veterinarian_profiles vp
      ON vp.user_id = fv.veterinarian_user_id
    WHERE fv.farm_id = p_farm_id
      AND fv.veterinarian_user_id = v_user
      AND fv.status = 'ACCEPTED'
      AND vp.verification_status = 'APPROVED'
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.vet_has_farm_access(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vet_has_farm_access(uuid, uuid) TO authenticated;
