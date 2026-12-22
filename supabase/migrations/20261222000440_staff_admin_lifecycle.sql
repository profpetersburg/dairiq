-- Issue #216: safe staff lifecycle and Super Admin provisioning API.
-- No Auth users or invitations are created, no commissions or payments are enabled.
CREATE TABLE staff_acquisition.admin_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  staff_id uuid REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('provision','deactivate','identity_removed','cutoff_changed')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE staff_acquisition.admin_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.admin_audit FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION staff_acquisition.normalize_staff_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.auth_user_id IS NOT NULL AND NEW.auth_user_id IS NULL THEN
    NEW.status := 'deactivated';
    NEW.deactivated_at := coalesce(OLD.deactivated_at, now());
  END IF;
  IF OLD.status = 'deactivated' AND NEW.status <> 'deactivated' THEN
    RAISE EXCEPTION 'Deactivated staff cannot be reactivated in this release' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.normalize_staff_lifecycle() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER normalize_staff_lifecycle BEFORE UPDATE ON staff_acquisition.staff_directory
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.normalize_staff_lifecycle();

CREATE FUNCTION staff_acquisition.record_staff_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status='deactivated' AND OLD.status<>'deactivated' THEN
    UPDATE staff_acquisition.referral_codes SET revoked_at=now()
      WHERE staff_id=NEW.id AND revoked_at IS NULL;
    INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action)
      VALUES(auth.uid(),NEW.id,'deactivate');
  END IF;
  IF OLD.auth_user_id IS NOT NULL AND NEW.auth_user_id IS NULL THEN
    INSERT INTO staff_acquisition.admin_audit(actor_id,staff_id,action)
      VALUES(auth.uid(),NEW.id,'identity_removed');
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.record_staff_lifecycle() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER record_staff_lifecycle AFTER UPDATE ON staff_acquisition.staff_directory
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.record_staff_lifecycle();

-- Independent from workspace_role: staff roles never confer platform permissions.
-- Check the live, same-user native MFA session and the exact existing Super Admin role.
CREATE FUNCTION staff_acquisition.require_staff_admin() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  sid text := auth.jwt()->>'session_id';
BEGIN
  IF actor IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
    OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2'
    OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR sid IS NULL OR sid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR NOT public.is_super_admin()
  THEN RAISE EXCEPTION 'Verified Super Admin session required' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
     WHERE s.id=sid::uuid AND s.user_id=actor AND s.aal::text='aal2'
       AND (s.not_after IS NULL OR s.not_after>now()) AND u.deleted_at IS NULL
       AND NOT coalesce(u.is_anonymous,false) AND u.email_confirmed_at IS NOT NULL
       AND (u.banned_until IS NULL OR u.banned_until<=now()))
  THEN RAISE EXCEPTION 'Verified Super Admin session required' USING ERRCODE='42501'; END IF;
  RETURN actor;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.require_staff_admin() FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.staff_admin_directory(p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM staff_acquisition.require_staff_admin();
  RETURN jsonb_build_object('cutoff',(SELECT cutoff_nairobi FROM staff_acquisition.session_settings WHERE id),
    'total',(SELECT count(*) FROM staff_acquisition.staff_directory),
    'staff',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id) FROM (
      SELECT s.id,s.staff_code,s.display_name,s.workspace_role,s.employment_type,s.territory,
        s.manager_id,s.status,s.created_at,s.deactivated_at,r.code AS referral_code,r.revoked_at,
        u.email
      FROM staff_acquisition.staff_directory s
      LEFT JOIN staff_acquisition.referral_codes r ON r.staff_id=s.id
      LEFT JOIN auth.users u ON u.id=s.auth_user_id
      ORDER BY s.created_at DESC,s.id
      LIMIT least(greatest(coalesce(p_limit,100),1),100) OFFSET greatest(coalesce(p_offset,0),0)
    ) t),'[]'::jsonb));
END;
$$;

-- Phase 2B only: link one already verified account, don't send emails or create Auth identities.
CREATE FUNCTION public.staff_admin_provision_existing(p_email text,p_name text,p_role text,p_employment text,p_territory text DEFAULT NULL)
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

CREATE FUNCTION public.staff_admin_deactivate(p_staff_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := staff_acquisition.require_staff_admin();
BEGIN
  UPDATE staff_acquisition.staff_directory SET status='deactivated', deactivated_at=now()
    WHERE id=p_staff_id AND status<>'deactivated' AND auth_user_id IS DISTINCT FROM actor;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.staff_admin_set_cutoff(p_cutoff time)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := staff_acquisition.require_staff_admin(); previous time;
BEGIN
  IF p_cutoff IS NULL OR p_cutoff >= time '24:00' THEN
    RAISE EXCEPTION 'Invalid Nairobi cut-off' USING ERRCODE='22023';
  END IF;
  SELECT cutoff_nairobi INTO STRICT previous FROM staff_acquisition.session_settings WHERE id FOR UPDATE;
  UPDATE staff_acquisition.session_settings SET cutoff_nairobi=p_cutoff WHERE id;
  INSERT INTO staff_acquisition.admin_audit(actor_id,action,detail)
    VALUES(actor,'cutoff_changed',jsonb_build_object('previous',previous,'new',p_cutoff));
END;
$$;

REVOKE ALL ON FUNCTION public.staff_admin_directory(integer,integer), public.staff_admin_provision_existing(text,text,text,text,text), public.staff_admin_deactivate(uuid), public.staff_admin_set_cutoff(time) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_directory(integer,integer), public.staff_admin_provision_existing(text,text,text,text,text), public.staff_admin_deactivate(uuid), public.staff_admin_set_cutoff(time) TO authenticated;
