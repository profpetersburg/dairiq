-- Issue #216: email-bound invitation with one-time activation after native MFA.
CREATE TABLE staff_acquisition.invitations (
  staff_id uuid PRIMARY KEY REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  email text NOT NULL CHECK (email=lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash)=32),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  revoked_at timestamptz,
  CHECK (expires_at > created_at),
  CHECK (num_nonnulls(consumed_at,revoked_at)<=1)
);
CREATE UNIQUE INDEX staff_invitation_pending_email ON staff_acquisition.invitations(email)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;
ALTER TABLE staff_acquisition.invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.invitations FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE staff_acquisition.admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE staff_acquisition.admin_audit ADD CONSTRAINT admin_audit_action_check
  CHECK (action IN ('provision','deactivate','identity_removed','cutoff_changed','invite','activate'));

CREATE FUNCTION public.staff_admin_invite(p_email text,p_name text,p_role text,p_employment text,p_territory text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=staff_acquisition.require_staff_admin();
  target_email text:=lower(btrim(p_email));
  staff uuid:=gen_random_uuid(); suffix text:=upper(replace(staff::text,'-',''));
  token text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  expiry timestamptz:=now()+interval '72 hours';
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('sales_agent','sales_manager','regional_manager','finance','operations','support')
    OR p_employment IS NULL OR p_employment NOT IN ('permanent','contract','commission_only')
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 150
    OR target_email IS NULL OR length(target_email) NOT BETWEEN 3 AND 254
    OR target_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    OR length(coalesce(p_territory,''))>150
  THEN RAISE EXCEPTION 'Invalid staff details' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_email,216));
  IF EXISTS(SELECT FROM auth.users u WHERE lower(u.email)=target_email
    AND (u.id=actor OR EXISTS(SELECT FROM public.platform_users p WHERE p.user_id=u.id)
      OR EXISTS(SELECT FROM staff_acquisition.staff_directory s WHERE s.auth_user_id=u.id)))
  THEN RAISE EXCEPTION 'Account is not eligible for invitation' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.staff_directory(id,staff_code,display_name,workspace_role,employment_type,territory,status)
    VALUES(staff,'DQ-'||left(suffix,24),btrim(p_name),p_role,p_employment,nullif(btrim(p_territory),''),'invited');
  INSERT INTO staff_acquisition.invitations(staff_id,email,token_hash,expires_at)
    VALUES(staff,target_email,pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')),expiry);
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action) VALUES(actor,staff,'invite');
  RETURN jsonb_build_object('staff_id',staff,'code',token,'expires_at',expiry);
END;
$$;

-- Called before account creation; only long random token + matching email can return true.
-- No directory details or email enumeration.
CREATE FUNCTION public.staff_check_invitation(p_email text,p_code text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce(p_code ~ '^[a-f0-9]{64}$' AND EXISTS (
    SELECT FROM staff_acquisition.invitations i JOIN staff_acquisition.staff_directory s ON s.id=i.staff_id
    WHERE i.token_hash=pg_catalog.sha256(pg_catalog.convert_to(p_code,'UTF8'))
      AND i.email=lower(btrim(p_email)) AND i.expires_at>now()
      AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND s.status='invited'
  ),false);
$$;

CREATE FUNCTION public.staff_claim_invitation(p_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id';
  target_email text; assurance text; staff uuid; invitation staff_acquisition.invitations;
  digest bytea;
BEGIN
  IF actor IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR sid IS NULL OR sid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR p_code IS NULL OR p_code !~ '^[a-f0-9]{64}$'
  THEN RETURN 'invalid'; END IF;
  SELECT lower(u.email),s.aal::text INTO target_email,assurance
    FROM auth.users u JOIN auth.sessions s ON s.user_id=u.id
    WHERE u.id=actor AND s.id=sid::uuid AND u.email_confirmed_at IS NOT NULL
      AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous,false)
      AND (u.banned_until IS NULL OR u.banned_until<=now()) AND (s.not_after IS NULL OR s.not_after>now());
  IF NOT FOUND OR EXISTS(SELECT FROM public.platform_users WHERE user_id=actor) THEN RETURN 'invalid'; END IF;
  digest:=pg_catalog.sha256(pg_catalog.convert_to(p_code,'UTF8'));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_email,216));
  SELECT i.staff_id INTO staff FROM staff_acquisition.invitations i WHERE i.token_hash=digest AND i.email=target_email;
  IF staff IS NULL THEN RETURN 'invalid'; END IF;
  -- Same locking order as deactivation: directory before invitation.
  PERFORM 1 FROM staff_acquisition.staff_directory s WHERE s.id=staff AND s.status='invited' AND s.auth_user_id IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN 'invalid'; END IF;
  SELECT * INTO invitation FROM staff_acquisition.invitations i WHERE i.staff_id=staff FOR UPDATE;
  IF invitation.token_hash IS DISTINCT FROM digest OR invitation.email IS DISTINCT FROM target_email
    OR invitation.expires_at<=now() OR invitation.consumed_at IS NOT NULL OR invitation.revoked_at IS NOT NULL
    OR EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE auth_user_id=actor)
  THEN RETURN 'invalid'; END IF;
  IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR assurance IS DISTINCT FROM 'aal2' THEN RETURN 'mfa_required'; END IF;
  UPDATE staff_acquisition.staff_directory SET auth_user_id=actor,status='active' WHERE id=staff;
  UPDATE staff_acquisition.invitations SET consumed_at=now() WHERE staff_id=staff;
  INSERT INTO staff_acquisition.referral_codes(code,staff_id) VALUES(upper(replace(staff::text,'-','')),staff);
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action) VALUES(actor,staff,'activate');
  RETURN 'activated';
END;
$$;

CREATE FUNCTION staff_acquisition.revoke_pending_invitation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.status='deactivated' AND OLD.status='invited' THEN
    UPDATE staff_acquisition.invitations SET revoked_at=now()
      WHERE staff_id=NEW.id AND consumed_at IS NULL AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.revoke_pending_invitation() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER revoke_pending_invitation AFTER UPDATE ON staff_acquisition.staff_directory
  FOR EACH ROW EXECUTE FUNCTION staff_acquisition.revoke_pending_invitation();

REVOKE ALL ON FUNCTION public.staff_admin_invite(text,text,text,text,text), public.staff_check_invitation(text,text), public.staff_claim_invitation(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_invite(text,text,text,text,text),public.staff_claim_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_check_invitation(text,text) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.staff_admin_directory(p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  RETURN jsonb_build_object('cutoff',(SELECT cutoff_nairobi FROM staff_acquisition.session_settings WHERE id),
    'total',(SELECT count(*) FROM staff_acquisition.staff_directory),
    'staff',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id) FROM (
      SELECT s.id,s.staff_code,s.display_name,s.workspace_role,s.employment_type,s.territory,
        s.manager_id,s.status,s.created_at,s.deactivated_at,r.code AS referral_code,r.revoked_at,
        coalesce(u.email,i.email) AS email,i.expires_at AS invitation_expires_at
      FROM staff_acquisition.staff_directory s
      LEFT JOIN staff_acquisition.referral_codes r ON r.staff_id=s.id
      LEFT JOIN auth.users u ON u.id=s.auth_user_id
      LEFT JOIN staff_acquisition.invitations i ON i.staff_id=s.id
      ORDER BY s.created_at DESC,s.id
      LIMIT least(greatest(coalesce(p_limit,100),1),100) OFFSET greatest(coalesce(p_offset,0),0)
    ) t),'[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_admin_provision_existing(p_email text,p_name text,p_role text,p_employment text,p_territory text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := staff_acquisition.require_staff_admin();
  target uuid; staff uuid := gen_random_uuid(); suffix text := upper(replace(staff::text,'-',''));
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('sales_agent','sales_manager','regional_manager','finance','operations','support')
    OR p_employment IS NULL OR p_employment NOT IN ('permanent','contract','commission_only')
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 150
    OR p_email IS NULL OR length(btrim(p_email)) NOT BETWEEN 3 AND 254
    OR length(coalesce(p_territory,''))>150
  THEN RAISE EXCEPTION 'Invalid staff details' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(lower(btrim(p_email)),216));
  IF EXISTS(SELECT FROM staff_acquisition.invitations WHERE email=lower(btrim(p_email)) AND consumed_at IS NULL AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'Pending invitation must be cancelled or accepted first' USING ERRCODE='22023'; END IF;
  SELECT id INTO target FROM auth.users
    WHERE lower(email)=lower(btrim(p_email)) AND email_confirmed_at IS NOT NULL
      AND deleted_at IS NULL AND NOT coalesce(is_anonymous,false)
      AND (banned_until IS NULL OR banned_until<=now())
    FOR SHARE;
  IF target IS NULL OR target=actor OR EXISTS(SELECT 1 FROM public.platform_users WHERE user_id=target)
  THEN RAISE EXCEPTION 'Eligible verified non-platform account required' USING ERRCODE='22023'; END IF;
  INSERT INTO staff_acquisition.staff_directory(id,auth_user_id,staff_code,display_name,workspace_role,employment_type,territory,status)
    VALUES(staff,target,'DQ-'||left(suffix,24),btrim(p_name),p_role,p_employment,nullif(btrim(p_territory),''),'active');
  INSERT INTO staff_acquisition.referral_codes(code,staff_id) VALUES(suffix,staff);
  INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action) VALUES(actor,staff,'provision');
  RETURN staff;
END;
$$;

