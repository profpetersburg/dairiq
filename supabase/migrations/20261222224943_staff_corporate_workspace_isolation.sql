-- Reserve DairiQ work identities for staff without changing existing admin privileges.
CREATE OR REPLACE FUNCTION staff_acquisition.is_staff_workspace_identity(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id=p_user
      AND NOT EXISTS (SELECT 1 FROM public.platform_users p WHERE p.user_id=u.id)
      AND (
        lower(btrim(u.email)) ~ '^[^@[:space:]]+@dairiq[.]com$'
        OR EXISTS (
          SELECT 1 FROM staff_acquisition.staff_directory s WHERE s.auth_user_id=u.id
        )
        OR EXISTS (
          SELECT 1 FROM staff_acquisition.invitations i
          JOIN staff_acquisition.staff_directory s ON s.id=i.staff_id
          WHERE i.email=lower(btrim(u.email)) AND s.status='invited'
            AND i.revoked_at IS NULL AND i.consumed_at IS NULL AND i.expires_at>now()
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION staff_acquisition.is_staff_workspace_identity(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_account_workspace()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id=auth.uid() AND deleted_at IS NULL)
  THEN RETURN 'sign_in'; END IF;
  IF staff_acquisition.is_staff_workspace_identity(auth.uid()) THEN RETURN 'staff'; END IF;
  RETURN 'public';
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_account_workspace() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_account_workspace() TO authenticated;

-- The email must have a live admin-issued invitation before an Auth identity can
-- be created. Auth confirmation, the secret invitation code, and AAL2 are still
-- independently required by staff_claim_invitation before staff access is granted.
CREATE OR REPLACE FUNCTION staff_acquisition.guard_corporate_auth_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF lower(btrim(NEW.email)) ~ '^[^@[:space:]]+@dairiq[.]com$'
    AND NOT EXISTS (
      SELECT 1 FROM staff_acquisition.invitations i
      JOIN staff_acquisition.staff_directory s ON s.id=i.staff_id
      WHERE i.email=lower(btrim(NEW.email)) AND s.status='invited'
        AND s.auth_user_id IS NULL AND i.expires_at>now()
        AND i.revoked_at IS NULL AND i.consumed_at IS NULL
    )
  THEN RAISE EXCEPTION 'DairiQ work accounts require a staff invitation' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.guard_corporate_auth_signup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS staff_guard_corporate_auth_signup ON auth.users;
CREATE TRIGGER staff_guard_corporate_auth_signup BEFORE INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.guard_corporate_auth_signup();

-- Do not allow changing account type through Auth email updates. Existing
-- platform administrators remain able to manage their own email.
CREATE OR REPLACE FUNCTION staff_acquisition.guard_corporate_auth_email_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF lower(btrim(NEW.email)) IS DISTINCT FROM lower(btrim(OLD.email))
    AND (coalesce(lower(btrim(NEW.email)) ~ '^[^@[:space:]]+@dairiq[.]com$',false)
      OR coalesce(lower(btrim(OLD.email)) ~ '^[^@[:space:]]+@dairiq[.]com$',false))
    AND NOT EXISTS (SELECT 1 FROM public.platform_users WHERE user_id=OLD.id)
  THEN RAISE EXCEPTION 'Contact DairiQ support to change a work email' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.guard_corporate_auth_email_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS staff_guard_corporate_auth_email_change ON auth.users;
CREATE TRIGGER staff_guard_corporate_auth_email_change BEFORE UPDATE OF email ON auth.users
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.guard_corporate_auth_email_change();

-- Protect the actual onboarding/membership writes, including SECURITY DEFINER
-- farm invite RPCs. The target identity (not client metadata) is authoritative.
CREATE OR REPLACE FUNCTION staff_acquisition.guard_public_workspace_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE target_user uuid;
BEGIN
  target_user := (to_jsonb(NEW)->>TG_ARGV[0])::uuid;
  IF TG_OP='UPDATE' THEN
    IF target_user IS NOT DISTINCT FROM (to_jsonb(OLD)->>TG_ARGV[0])::uuid THEN RETURN NEW; END IF;
  END IF;
  IF staff_acquisition.is_staff_workspace_identity(target_user) THEN
    RAISE EXCEPTION 'Use a separate personal account for public DairiQ workspaces' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.guard_public_workspace_identity() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE tbl text; col text;
BEGIN
  FOR tbl,col IN SELECT * FROM (VALUES
    ('organisations','owner_user_id'),('farms','user_id'),('farm_memberships','user_id'),
    ('org_memberships','user_id'),('suppliers','user_id'),('delivery_drivers','user_id'),
    ('veterinarian_profiles','user_id')
  ) AS t(tbl,col)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS staff_guard_public_workspace_identity ON public.%I',tbl);
    EXECUTE format('CREATE TRIGGER staff_guard_public_workspace_identity BEFORE INSERT OR UPDATE OF %I ON public.%I FOR EACH ROW EXECUTE FUNCTION staff_acquisition.guard_public_workspace_identity(%L)',col,tbl,col);
  END LOOP;
END $$;
