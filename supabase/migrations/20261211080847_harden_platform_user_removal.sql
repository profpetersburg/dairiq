-- Serialize last-Super-Admin changes and make the guard return the correct trigger row.
-- This protects concurrent role removals and allows audited RPC deletions to complete.

CREATE OR REPLACE FUNCTION public.prevent_last_super_admin_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  super_admin_count integer;
BEGIN
  IF TG_OP = 'DELETE' AND OLD.platform_role = 'SUPER_ADMIN' THEN
    PERFORM pg_advisory_xact_lock(731900101, 1);
    SELECT count(*) INTO super_admin_count
    FROM public.platform_users
    WHERE platform_role = 'SUPER_ADMIN';

    IF super_admin_count <= 1 THEN
      RAISE EXCEPTION 'Cannot remove the last super admin. Assign another super admin first.';
    END IF;
  ELSIF TG_OP = 'UPDATE'
    AND OLD.platform_role = 'SUPER_ADMIN'
    AND NEW.platform_role <> 'SUPER_ADMIN' THEN
    PERFORM pg_advisory_xact_lock(731900101, 1);
    SELECT count(*) INTO super_admin_count
    FROM public.platform_users
    WHERE platform_role = 'SUPER_ADMIN';

    IF super_admin_count <= 1 THEN
      RAISE EXCEPTION 'Cannot demote the last super admin. Assign another super admin first.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$function$;

-- All platform-role removals must go through the audited, guarded RPC.
DROP POLICY IF EXISTS delete_platform_users ON public.platform_users;
CREATE POLICY delete_platform_users
  ON public.platform_users
  FOR DELETE
  TO authenticated
  USING (false);
