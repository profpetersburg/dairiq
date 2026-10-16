/*
# Fix get_platform_users_with_email search_path

1. Changes
- Re-created `get_platform_users_with_email` with `SET search_path TO 'public'` to fix the mutable search_path security warning.
- The function logic is unchanged — it still returns all platform users with their emails for platform admins.
2. Security
- No RLS changes. The function is SECURITY DEFINER and already checks `is_platform_admin()` before returning data.
*/

CREATE OR REPLACE FUNCTION public.get_platform_users_with_email()
RETURNS TABLE(id uuid, user_id uuid, platform_role text, created_at timestamp with time zone, email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT pu.id, pu.user_id, pu.platform_role, pu.created_at, au.email
  FROM platform_users pu
  JOIN auth.users au ON au.id = pu.user_id
  ORDER BY pu.created_at;
END;
$function$;
