/*
# Update get_platform_users_with_email to include two_factor_required

## Overview
The Security tab on the Platform page needs to display each admin's
2FA requirement status. The existing function didn't return the column.

## Changes
- Dropped and recreated get_platform_users_with_email to add two_factor_required column
*/

DROP FUNCTION IF EXISTS public.get_platform_users_with_email();

CREATE FUNCTION public.get_platform_users_with_email()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  platform_role text,
  created_at timestamptz,
  email text,
  two_factor_required boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT pu.id, pu.user_id, pu.platform_role, pu.created_at, au.email, pu.two_factor_required
  FROM public.platform_users pu
  JOIN auth.users au ON au.id = pu.user_id
  ORDER BY pu.created_at;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_platform_users_with_email() TO authenticated;
