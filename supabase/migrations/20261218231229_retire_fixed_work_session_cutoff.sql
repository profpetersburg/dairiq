-- Retire the clock-based 21:00 supplier/driver expiry.
-- Keep the already-installed PostgREST pre-request hook and validate that
-- work-role JWTs still identify a real server-side session for this user.
-- Normal Auth token expiry, refresh, explicit sign-out, RLS and 2FA remain unchanged.
-- The legacy site_settings cutoff columns are intentionally left intact for
-- compatibility; these functions no longer read or enforce them.

CREATE OR REPLACE FUNCTION public.get_daily_work_session_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_session_id uuid;
  v_is_work_role boolean;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('applies', false, 'active', false);
  END IF;

  IF EXISTS (SELECT 1 FROM public.platform_users pu WHERE pu.user_id = v_user_id) THEN
    RETURN jsonb_build_object('applies', false, 'active', true);
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.suppliers s WHERE s.user_id = v_user_id
    UNION ALL
    SELECT 1 FROM public.delivery_drivers d
    WHERE d.user_id = v_user_id AND COALESCE(d.is_active, true)
  ) INTO v_is_work_role;

  IF NOT v_is_work_role THEN
    RETURN jsonb_build_object('applies', false, 'active', true);
  END IF;

  BEGIN
    v_session_id := (auth.jwt() ->> 'session_id')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_session_id := NULL;
  END;

  IF v_session_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM auth.sessions s
    WHERE s.id = v_session_id AND s.user_id = v_user_id
  ) THEN
    -- Legacy clients still receive an explicit expired-session result.
    RETURN jsonb_build_object('applies', true, 'active', false);
  END IF;

  -- There is no longer a scheduled daily expiry. In particular, a session
  -- opened before 21:00 remains active after 21:00 and across midnight.
  RETURN jsonb_build_object('applies', false, 'active', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_daily_work_session()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_status jsonb := public.get_daily_work_session_status();
BEGIN
  IF COALESCE((v_status->>'applies')::boolean, false)
     AND NOT COALESCE((v_status->>'active')::boolean, false) THEN
    RAISE insufficient_privilege
      USING MESSAGE = 'Your session has expired. Please sign in again.';
  END IF;
END;
$function$;

-- Preserve existing execution role boundaries, including fresh installations.
REVOKE EXECUTE ON FUNCTION public.get_daily_work_session_status() FROM PUBLIC, anon, authenticator;
GRANT EXECUTE ON FUNCTION public.get_daily_work_session_status() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.enforce_daily_work_session() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_daily_work_session() TO anon, authenticated, service_role, authenticator;
