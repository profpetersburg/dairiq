-- SECURITY FIX
-- get_user_emails previously returned the email of ANY user id supplied, to any
-- signed-in caller, which made it an email-harvesting endpoint. Scope it to
-- users who share an organisation or farm with the caller (platform admins see
-- all). Callers in the app only ever request ids of members of their own
-- organisation or farm.

CREATE OR REPLACE FUNCTION public.get_user_emails(p_user_ids uuid[])
RETURNS TABLE(user_id uuid, email text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT u.id::uuid AS user_id, u.email
  FROM auth.users u
  WHERE u.id = ANY(p_user_ids)
    AND (
      is_platform_admin()
      OR EXISTS (
        SELECT 1
        FROM org_memberships me
        JOIN org_memberships them ON them.org_id = me.org_id
        WHERE me.user_id = auth.uid()
          AND me.status = 'ACTIVE'
          AND them.user_id = u.id
      )
      OR EXISTS (
        SELECT 1
        FROM farm_memberships me
        JOIN farm_memberships them ON them.farm_id = me.farm_id
        WHERE me.user_id = auth.uid()
          AND me.status = 'ACTIVE'
          AND them.user_id = u.id
      )
    );
$function$;

REVOKE EXECUTE ON FUNCTION public.get_user_emails(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_emails(uuid[]) TO authenticated, service_role;
