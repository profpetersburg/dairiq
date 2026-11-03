/*
# Add System Admin role, Marketplace Admin, Insurance Admin, and permission functions

## Summary

This migration introduces three new platform-level roles and the backend
enforcement to support them:

1. **SYSTEM_ADMIN** — a new platform_users.platform_role value that grants
   full operational access across all platform modules (marketplace,
   insurance, farm admin, supplier admin, platform users, settings,
   reports) without being a Super Admin.

2. **MARKETPLACE_ADMIN** — a privileged permission stored in a new
   `platform_admin_grants` table. Only Super Admins (or authorised
   Super Users who have been explicitly granted it) can hold this.

3. **INSURANCE_ADMIN** — same pattern as MARKETPLACE_ADMIN but for the
   insurance module.

## New Tables

### platform_admin_grants
- `id` (uuid, PK)
- `user_id` (uuid, references auth.users)
- `grant_type` (text: 'MARKETPLACE_ADMIN' or 'INSURANCE_ADMIN')
- `granted_by` (uuid, references auth.users — who assigned it)
- `granted_at` (timestamptz)
- `revoked_by` (uuid, nullable — who revoked it)
- `revoked_at` (timestamptz, nullable)
- `created_at` (timestamptz)

Unique constraint on (user_id, grant_type) where revoked_at IS NULL
via a partial unique index.

## Modified Functions

### is_platform_admin()
Updated to also return true for SYSTEM_ADMIN.

### is_system_admin() — NEW
Returns true if the caller has platform_role = 'SYSTEM_ADMIN'.

### is_marketplace_admin() — NEW
Returns true if the caller is a Super Admin, a System Admin,
or has an active MARKETPLACE_ADMIN grant.

### is_insurance_admin() — NEW
Returns true if the caller is a Super Admin, a System Admin,
or has an active INSURANCE_ADMIN grant.

### can_manage_platform_users() — NEW
Returns true if the caller is a Super Admin or System Admin.
Used to gate who can add/remove platform users and assign roles.

### can_grant_marketplace_admin() — NEW
Returns true if the caller is a Super Admin.
Only Super Admins can grant/revoke MARKETPLACE_ADMIN and INSURANCE_ADMIN.

### grant_platform_admin(user_id, grant_type) — NEW
SECURITY DEFINER function that creates an admin grant. Only callable
by Super Admins. Records who granted it and when.

### revoke_platform_admin(user_id, grant_type) — NEW
SECURITY DEFINER function that revokes an admin grant. Only callable
by Super Admins. Records who revoked it and when.

### add_platform_user(email, role) — NEW
SECURITY DEFINER function that adds a platform user. Only callable
by Super Admins or System Admins. Validates that the role is not
SUPER_ADMIN (only Super Admins can promote to that). Records audit.

## Security

- RLS enabled on platform_admin_grants.
- SELECT granted to authenticated (so users can see who has grants).
- INSERT/UPDATE/DELETE only via SECURITY DEFINER functions.
- All privileged functions check is_super_admin() or can_manage_platform_users().
- Audit log entries recorded for all grant/revoke operations.
*/

-- 1. Create platform_admin_grants table
CREATE TABLE IF NOT EXISTS public.platform_admin_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  grant_type text NOT NULL CHECK (grant_type IN ('MARKETPLACE_ADMIN', 'INSURANCE_ADMIN')),
  granted_by uuid NOT NULL REFERENCES auth.users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES auth.users(id),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_admin_grants ENABLE ROW LEVEL SECURITY;

-- Only one active grant per (user, grant_type)
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_admin_grants_active
  ON public.platform_admin_grants (user_id, grant_type)
  WHERE revoked_at IS NULL;

-- Grant SELECT to authenticated so the UI can display grants
GRANT SELECT ON public.platform_admin_grants TO authenticated;

-- 2. Update is_platform_admin to include SYSTEM_ADMIN
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM platform_users
    WHERE platform_users.user_id = auth.uid()
    AND platform_users.platform_role IN (
      'SUPER_ADMIN', 'SYSTEM_ADMIN',
      'PLATFORM_SUPPORT', 'PLATFORM_BILLING', 'PLATFORM_OPERATIONS', 'PLATFORM_ANALYST'
    )
  );
END;
$function$;

-- 3. New role-checking functions
CREATE OR REPLACE FUNCTION public.is_system_admin()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
SELECT EXISTS (
  SELECT 1 FROM public.platform_users pu
  WHERE pu.user_id = auth.uid()
  AND pu.platform_role = 'SYSTEM_ADMIN'
);
$function$;

CREATE OR REPLACE FUNCTION public.is_marketplace_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF public.is_super_admin() OR public.is_system_admin() THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.platform_admin_grants g
    WHERE g.user_id = auth.uid()
    AND g.grant_type = 'MARKETPLACE_ADMIN'
    AND g.revoked_at IS NULL
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_insurance_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF public.is_super_admin() OR public.is_system_admin() THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.platform_admin_grants g
    WHERE g.user_id = auth.uid()
    AND g.grant_type = 'INSURANCE_ADMIN'
    AND g.revoked_at IS NULL
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_platform_users()
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN public.is_super_admin() OR public.is_system_admin();
END;
$function$;

CREATE OR REPLACE FUNCTION public.can_grant_marketplace_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN public.is_super_admin();
END;
$function$;

-- 4. Grant/Revoke functions for admin grants
CREATE OR REPLACE FUNCTION public.grant_platform_admin(
  p_target_user_id uuid,
  p_grant_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_id uuid := auth.uid();
  v_grant_type text := upper(btrim(COALESCE(p_grant_type, '')));
BEGIN
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  IF NOT public.is_super_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can grant admin privileges');
  END IF;

  IF v_grant_type NOT IN ('MARKETPLACE_ADMIN', 'INSURANCE_ADMIN') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unknown grant type');
  END IF;

  -- Revoke any existing active grant of this type for this user first (idempotent upsert)
  UPDATE public.platform_admin_grants
  SET revoked_by = v_caller_id, revoked_at = now()
  WHERE user_id = p_target_user_id
    AND grant_type = v_grant_type
    AND revoked_at IS NULL;

  INSERT INTO public.platform_admin_grants (user_id, grant_type, granted_by)
  VALUES (p_target_user_id, v_grant_type, v_caller_id);

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    'ADMIN_GRANT_' || v_grant_type,
    'platform_admin_grants',
    p_target_user_id,
    'Granted ' || v_grant_type || ' to user ' || p_target_user_id::text
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_platform_admin(
  p_target_user_id uuid,
  p_grant_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_id uuid := auth.uid();
  v_grant_type text := upper(btrim(COALESCE(p_grant_type, '')));
BEGIN
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  IF NOT public.is_super_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can revoke admin privileges');
  END IF;

  IF v_grant_type NOT IN ('MARKETPLACE_ADMIN', 'INSURANCE_ADMIN') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unknown grant type');
  END IF;

  UPDATE public.platform_admin_grants
  SET revoked_by = v_caller_id, revoked_at = now()
  WHERE user_id = p_target_user_id
    AND grant_type = v_grant_type
    AND revoked_at IS NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'No active grant found');
  END IF;

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    'ADMIN_REVOKE_' || v_grant_type,
    'platform_admin_grants',
    p_target_user_id,
    'Revoked ' || v_grant_type || ' from user ' || p_target_user_id::text
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

-- 5. Function to add a platform user with role validation
CREATE OR REPLACE FUNCTION public.add_platform_user(
  p_email text,
  p_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_id uuid := auth.uid();
  v_role text := upper(btrim(COALESCE(p_role, '')));
  v_target_user_id uuid;
  v_is_super boolean;
BEGIN
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  v_is_super := public.is_super_admin();

  IF NOT (v_is_super OR public.is_system_admin()) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins or System Admins can add platform users');
  END IF;

  IF v_role NOT IN ('PLATFORM_SUPPORT', 'PLATFORM_BILLING', 'PLATFORM_OPERATIONS',
                     'PLATFORM_ANALYST', 'SYSTEM_ADMIN') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid platform role');
  END IF;

  -- Only Super Admins can create other Super Admins
  IF v_role = 'SUPER_ADMIN' AND NOT v_is_super THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can assign the Super Admin role');
  END IF;

  -- SYSTEM_ADMIN can only be created by Super Admins
  IF v_role = 'SYSTEM_ADMIN' AND NOT v_is_super THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can assign the System Admin role');
  END IF;

  -- Find the user by email
  SELECT id INTO v_target_user_id
  FROM auth.users
  WHERE lower(email) = lower(btrim(p_email));

  IF v_target_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No user found with that email');
  END IF;

  -- Check if already a platform user
  IF EXISTS (SELECT 1 FROM public.platform_users WHERE user_id = v_target_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'User is already a platform user');
  END IF;

  INSERT INTO public.platform_users (user_id, platform_role)
  VALUES (v_target_user_id, v_role);

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    'PLATFORM_USER_ADDED',
    'platform_users',
    v_target_user_id,
    'Added ' || lower(btrim(p_email)) || ' as ' || v_role
  );

  RETURN jsonb_build_object('success', true, 'user_id', v_target_user_id);
END;
$function$;

-- 6. Function to change a platform user's role
CREATE OR REPLACE FUNCTION public.change_platform_user_role(
  p_target_user_id uuid,
  p_new_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_id uuid := auth.uid();
  v_role text := upper(btrim(COALESCE(p_new_role, '')));
  v_current_role text;
  v_is_super boolean;
BEGIN
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  v_is_super := public.is_super_admin();

  IF NOT (v_is_super OR public.is_system_admin()) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins or System Admins can change platform user roles');
  END IF;

  IF v_role NOT IN ('PLATFORM_SUPPORT', 'PLATFORM_BILLING', 'PLATFORM_OPERATIONS',
                     'PLATFORM_ANALYST', 'SYSTEM_ADMIN', 'SUPER_ADMIN') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid platform role');
  END IF;

  -- Only Super Admins can assign Super Admin
  IF v_role = 'SUPER_ADMIN' AND NOT v_is_super THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can assign the Super Admin role');
  END IF;

  -- Only Super Admins can assign System Admin
  IF v_role = 'SYSTEM_ADMIN' AND NOT v_is_super THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can assign the System Admin role');
  END IF;

  -- Get current role
  SELECT platform_role INTO v_current_role
  FROM public.platform_users
  WHERE user_id = p_target_user_id;

  IF v_current_role IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'User is not a platform user');
  END IF;

  -- Prevent non-super-admins from modifying Super Admins
  IF v_current_role = 'SUPER_ADMIN' AND NOT v_is_super THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can modify other Super Admins');
  END IF;

  -- Prevent self-promotion to Super Admin
  IF p_target_user_id = v_caller_id AND v_role = 'SUPER_ADMIN' AND NOT v_is_super THEN
    RETURN jsonb_build_object('success', false, 'error', 'Cannot promote yourself to Super Admin');
  END IF;

  UPDATE public.platform_users
  SET platform_role = v_role
  WHERE user_id = p_target_user_id;

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    'PLATFORM_USER_ROLE_CHANGED',
    'platform_users',
    p_target_user_id,
    'Changed role from ' || v_current_role || ' to ' || v_role
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

-- 7. Function to list platform admin grants (for the UI)
CREATE OR REPLACE FUNCTION public.list_platform_admin_grants()
RETURNS TABLE(
  user_id uuid,
  grant_type text,
  granted_by uuid,
  granted_by_name text,
  granted_at timestamptz,
  revoked_by uuid,
  revoked_by_name text,
  revoked_at timestamptz
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform administrators may view admin grants'
    USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    g.user_id,
    g.grant_type,
    g.granted_by,
    COALESCE(a.raw_user_meta_data->>'full_name', a.email, 'Unknown')::text,
    g.granted_at,
    g.revoked_by,
    CASE WHEN g.revoked_by IS NOT NULL THEN
      COALESCE(b.raw_user_meta_data->>'full_name', b.email, 'Unknown')::text
    ELSE NULL END,
    g.revoked_at
  FROM public.platform_admin_grants g
  LEFT JOIN auth.users a ON a.id = g.granted_by
  LEFT JOIN auth.users b ON b.id = g.revoked_by
  ORDER BY g.granted_at DESC;
END;
$function$;

-- 8. Revoke EXECUTE from anon for all new functions, grant to authenticated
REVOKE EXECUTE ON FUNCTION public.is_system_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_system_admin() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_marketplace_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_marketplace_admin() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_insurance_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_insurance_admin() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.can_manage_platform_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_platform_users() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.can_grant_marketplace_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_grant_marketplace_admin() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.grant_platform_admin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_platform_admin(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.revoke_platform_admin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_platform_admin(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.add_platform_user(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_platform_user(text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.change_platform_user_role(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_platform_user_role(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.list_platform_admin_grants() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_platform_admin_grants() TO authenticated;

-- Also ensure is_platform_admin is restricted
REVOKE EXECUTE ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;
