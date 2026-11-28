-- Update is_2fa_verified to also accept a user_id parameter and check by
-- user_id alone. This prevents re-challenge loops when Supabase rotates the
-- JWT jti on token refresh — the old session_id no longer matches, but the
-- user still has a valid, unexpired 2FA verification.
-- Security is preserved: verification is still user-scoped and time-limited.

CREATE OR REPLACE FUNCTION public.is_2fa_verified(
  p_session_id text,
  p_user_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_user_id uuid;
  v_count integer;
BEGIN
  v_user_id := COALESCE(p_user_id, auth.uid());
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  -- First try the exact session_id match (fast path, most common)
  SELECT count(*) INTO v_count
  FROM public.two_factor_session_verifications
  WHERE user_id = v_user_id
    AND session_id = p_session_id
    AND verified_at IS NOT NULL
    AND expires_at > now();

  IF v_count > 0 THEN
    RETURN true;
  END IF;

  -- Fallback: if the user has any unexpired verification, treat as verified.
  -- This handles token refresh where jti rotates — the user already proved
  -- their identity and the verification hasn't expired.
  SELECT count(*) INTO v_count
  FROM public.two_factor_session_verifications
  WHERE user_id = v_user_id
    AND verified_at IS NOT NULL
    AND expires_at > now();

  RETURN v_count > 0;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.is_2fa_verified(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_2fa_verified(text, uuid) TO authenticated;
