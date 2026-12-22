-- Existing Resend configuration; only Super Admin can reserve an email for a pending invitation.
CREATE TABLE staff_acquisition.invitation_email_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES staff_acquisition.invitations(staff_id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','failed','unknown')),
  completed_at timestamptz,
  provider_id text,
  CHECK ((status='pending')=(completed_at IS NULL)),
  CHECK ((status='accepted')=(provider_id IS NOT NULL))
);
CREATE INDEX staff_invite_email_by_invitation ON staff_acquisition.invitation_email_attempts(staff_id,requested_at DESC);
CREATE INDEX staff_invite_email_by_admin ON staff_acquisition.invitation_email_attempts(requested_by,requested_at DESC);
ALTER TABLE staff_acquisition.invitation_email_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.invitation_email_attempts FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_admin_prepare_invitation_email(p_staff_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin();
  row_staff staff_acquisition.staff_directory; inv staff_acquisition.invitations;
  prior staff_acquisition.invitation_email_attempts; token text; attempt uuid;
BEGIN
  -- Lock the same staff and invitation rows as activation, cancellation or code reveal.
  SELECT * INTO row_staff FROM staff_acquisition.staff_directory WHERE id=p_staff_id AND status='invited' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  SELECT * INTO inv FROM staff_acquisition.invitations WHERE staff_id=p_staff_id FOR UPDATE;
  IF NOT FOUND OR inv.expires_at<=now() OR inv.consumed_at IS NOT NULL OR inv.revoked_at IS NOT NULL
    THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  IF inv.vault_secret_id IS NULL THEN RETURN jsonb_build_object('status','legacy'); END IF;
  SELECT * INTO prior FROM staff_acquisition.invitation_email_attempts WHERE staff_id=p_staff_id
    ORDER BY requested_at DESC,id DESC LIMIT 1;
  IF FOUND AND (prior.requested_at>now()-interval '1 minute'
    OR (prior.status='pending' AND prior.requested_at>now()-interval '10 minutes'))
    THEN RETURN jsonb_build_object('status','rate_limited'); END IF;
  -- Serialize the actor's hourly budget across different invitations as well.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,217));
  IF (SELECT count(*) FROM staff_acquisition.invitation_email_attempts
    WHERE requested_by=actor AND requested_at>now()-interval '1 hour')>=30
    THEN RETURN jsonb_build_object('status','rate_limited'); END IF;
  SELECT decrypted_secret INTO token FROM vault.decrypted_secrets
    WHERE id=inv.vault_secret_id AND name='staff_invitation_'||p_staff_id::text;
  IF token IS NULL OR pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')) IS DISTINCT FROM inv.token_hash
    THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  INSERT INTO staff_acquisition.invitation_email_attempts(staff_id,requested_by)
    VALUES(p_staff_id,actor) RETURNING id INTO attempt;
  RETURN jsonb_build_object('status','ready','attempt_id',attempt,'email',inv.email,
    'name',row_staff.display_name,'code',token,'expires_at',inv.expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_prepare_invitation_email(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_prepare_invitation_email(uuid) TO authenticated;

-- Only the email worker can record a provider outcome; never accept status from the browser.
CREATE FUNCTION public.staff_finish_invitation_email(p_attempt_id uuid,p_status text,p_provider_id text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('accepted','failed','unknown')
    OR (p_status='accepted' AND (p_provider_id IS NULL OR length(p_provider_id) NOT BETWEEN 1 AND 200))
    OR (p_status<>'accepted' AND p_provider_id IS NOT NULL)
    THEN RAISE EXCEPTION 'Invalid email outcome' USING ERRCODE='22023'; END IF;
  UPDATE staff_acquisition.invitation_email_attempts SET status=p_status,completed_at=now(),provider_id=p_provider_id
    WHERE id=p_attempt_id AND status='pending';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.staff_finish_invitation_email(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_finish_invitation_email(uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.staff_admin_directory(p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  RETURN jsonb_build_object('cutoff',(SELECT cutoff_nairobi FROM staff_acquisition.session_settings WHERE id),
    'total',(SELECT count(*) FROM staff_acquisition.staff_directory),
    'staff',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id) FROM (
      SELECT s.id,s.staff_code,s.display_name,s.workspace_role,s.employment_type,s.territory,
        s.manager_id,s.status,s.created_at,s.deactivated_at,r.code AS referral_code,r.revoked_at,
        coalesce(u.email,i.email) AS email,i.expires_at AS invitation_expires_at,
        (i.vault_secret_id IS NOT NULL) AS invitation_retrievable,
        sent.status AS invitation_email_status,sent.requested_at AS invitation_email_attempt_at
      FROM staff_acquisition.staff_directory s
      LEFT JOIN staff_acquisition.referral_codes r ON r.staff_id=s.id
      LEFT JOIN auth.users u ON u.id=s.auth_user_id
      LEFT JOIN staff_acquisition.invitations i ON i.staff_id=s.id
      LEFT JOIN LATERAL (SELECT status,requested_at FROM staff_acquisition.invitation_email_attempts WHERE staff_id=s.id ORDER BY requested_at DESC,id DESC LIMIT 1) sent ON true
      ORDER BY s.created_at DESC,s.id
      LIMIT least(greatest(coalesce(p_limit,100),1),100) OFFSET greatest(coalesce(p_offset,0),0)
    ) t),'[]'::jsonb));
END;
$$;
