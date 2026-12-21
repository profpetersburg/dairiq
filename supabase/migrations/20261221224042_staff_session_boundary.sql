-- Staff phase 2A: existing Auth sessions, native MFA and a fail-closed workspace.
CREATE TABLE staff_acquisition.session_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  cutoff_nairobi time NOT NULL DEFAULT time '21:00'
);
ALTER TABLE staff_acquisition.session_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.session_settings FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON staff_acquisition.session_settings TO service_role;
INSERT INTO staff_acquisition.session_settings (id) VALUES (true);

CREATE FUNCTION public.get_my_staff_workspace() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_id uuid := auth.uid();
  staff staff_acquisition.staff_directory;
  session_key text := auth.jwt()->>'session_id';
  session_started timestamptz;
  assurance text;
  cutoff time;
  local_now timestamp := pg_catalog.timezone('Africa/Nairobi', pg_catalog.now());
  cutoff_at timestamp;
BEGIN
  IF actor_id IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false'
    OR session_key IS NULL
    OR session_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN RETURN jsonb_build_object('status','sign_in'); END IF;

  SELECT sess.created_at, sess.aal::text INTO session_started, assurance
  FROM auth.sessions AS sess JOIN auth.users AS u ON u.id = sess.user_id
  WHERE sess.id = session_key::uuid AND sess.user_id = actor_id
    AND (sess.not_after IS NULL OR sess.not_after > now())
    AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous, false)
    AND (u.banned_until IS NULL OR u.banned_until <= now())
    AND u.email_confirmed_at IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','sign_in'); END IF;

  SELECT * INTO staff FROM staff_acquisition.staff_directory
  WHERE auth_user_id = actor_id AND status = 'active';
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_authorized'); END IF;

  SELECT cutoff_nairobi INTO cutoff FROM staff_acquisition.session_settings WHERE id;
  IF cutoff IS NULL THEN RETURN jsonb_build_object('status','not_authorized'); END IF;
  cutoff_at := local_now::date + cutoff;
  IF local_now < cutoff_at THEN cutoff_at := cutoff_at - interval '1 day'; END IF;
  IF session_started < pg_catalog.timezone('Africa/Nairobi', cutoff_at)
  THEN RETURN jsonb_build_object('status','reauthenticate'); END IF;

  IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR assurance IS DISTINCT FROM 'aal2'
  THEN RETURN jsonb_build_object('status','mfa_required'); END IF;

  RETURN jsonb_build_object('status','ready','staff',jsonb_build_object(
    'staffCode', staff.staff_code, 'displayName', staff.display_name,
    'workspaceRole', staff.workspace_role
  ), 'expiresAt', pg_catalog.timezone('Africa/Nairobi', cutoff_at + interval '1 day'));
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_staff_workspace() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_staff_workspace() TO authenticated;
