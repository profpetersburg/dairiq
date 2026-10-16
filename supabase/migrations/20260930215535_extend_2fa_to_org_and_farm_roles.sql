/*
# Extend Mandatory 2FA to Organisation and Farm Roles

## Overview
Currently mandatory 2FA enforcement only exists for platform_users (Super Admins
and platform staff). This migration extends the same capability to organisation
role holders (ORG_OWNER, ORG_ADMIN) and farm role holders (FARM_OWNER, FARM_ADMIN,
FARM_MANAGER, etc.).

A Super Admin can now enforce 2FA on any user who holds a role at any of the
three layers: platform, organisation, or farm.

## Changes

### org_memberships table
- Added `two_factor_required` (boolean, default false)
- Added `two_factor_required_set_by` (uuid, FK to auth.users)
- Added `two_factor_required_set_at` (timestamptz)

### farm_memberships table
- Added `two_factor_required` (boolean, default false)
- Added `two_factor_required_set_by` (uuid, FK to auth.users)
- Added `two_factor_required_set_at` (timestamptz)

### New function: is_user_2fa_required(p_user_id uuid)
- Unified check across all three role layers
- Returns true if ANY of the user's platform_users, org_memberships, or
  farm_memberships rows have two_factor_required = true
- Replaces is_platform_2fa_required as the single source of truth
- Callable by authenticated users (to check their own requirement)

### New function: set_org_member_2fa_required(p_target_user_id, p_org_id, p_required)
- Allows a SUPER_ADMIN to set/clear mandatory 2FA on an org member
- SECURITY DEFINER, callable by authenticated
- Audits the change in platform_audit_log

### New function: set_farm_member_2fa_required(p_target_user_id, p_farm_id, p_required)
- Allows a SUPER_ADMIN to set/clear mandatory 2FA on a farm member
- SECURITY DEFINER, callable by authenticated
- Audits the change in platform_audit_log

### New function: get_all_2fa_required_users()
- Returns all users across all three layers who have two_factor_required = true
- SECURITY DEFINER, callable by authenticated (platform admins only)
- Returns user_id, email, source (platform/org/farm), role, entity_name

### Updated function: is_platform_2fa_required
- Now delegates to is_user_2fa_required for backward compatibility

## Security
- All new functions are SECURITY DEFINER with fixed search_path = public
- Only SUPER_ADMIN can set 2FA on org/farm members
- All changes audited in platform_audit_log
*/

-- ============ Add columns to org_memberships ============
ALTER TABLE public.org_memberships
  ADD COLUMN IF NOT EXISTS two_factor_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS two_factor_required_set_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS two_factor_required_set_at timestamptz;

-- ============ Add columns to farm_memberships ============
ALTER TABLE public.farm_memberships
  ADD COLUMN IF NOT EXISTS two_factor_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS two_factor_required_set_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS two_factor_required_set_at timestamptz;

-- ============ Unified 2FA check function ============
CREATE OR REPLACE FUNCTION public.is_user_2fa_required(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_required boolean := false;
BEGIN
  -- Check platform_users
  SELECT COALESCE((
    SELECT two_factor_required FROM public.platform_users
    WHERE user_id = p_user_id AND two_factor_required = true
  ), false) INTO v_required;
  IF v_required THEN RETURN true; END IF;

  -- Check org_memberships
  SELECT COALESCE((
    SELECT true FROM public.org_memberships
    WHERE user_id = p_user_id AND two_factor_required = true AND status = 'ACTIVE'
    LIMIT 1
  ), false) INTO v_required;
  IF v_required THEN RETURN true; END IF;

  -- Check farm_memberships
  SELECT COALESCE((
    SELECT true FROM public.farm_memberships
    WHERE user_id = p_user_id AND two_factor_required = true AND status = 'ACTIVE'
    LIMIT 1
  ), false) INTO v_required;

  RETURN v_required;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.is_user_2fa_required(uuid) TO authenticated;

-- ============ Update is_platform_2fa_required to delegate ============
CREATE OR REPLACE FUNCTION public.is_platform_2fa_required(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  RETURN public.is_user_2fa_required(p_user_id);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.is_platform_2fa_required(uuid) TO authenticated;

-- ============ Set 2FA on org member ============
CREATE OR REPLACE FUNCTION public.set_org_member_2fa_required(
  p_target_user_id uuid,
  p_org_id uuid,
  p_required boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_target_email text;
  v_org_name text;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  SELECT platform_role INTO v_caller_role
  FROM public.platform_users
  WHERE user_id = v_caller_id;

  IF v_caller_role IS NULL OR v_caller_role <> 'SUPER_ADMIN' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can manage mandatory 2FA');
  END IF;

  SELECT name INTO v_org_name FROM public.organisations WHERE id = p_org_id;
  IF v_org_name IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Organisation not found');
  END IF;

  UPDATE public.org_memberships
  SET
    two_factor_required = p_required,
    two_factor_required_set_by = v_caller_id,
    two_factor_required_set_at = now()
  WHERE user_id = p_target_user_id AND org_id = p_org_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Organisation membership not found for this user');
  END IF;

  SELECT email INTO v_target_email FROM auth.users WHERE id = p_target_user_id;

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    CASE WHEN p_required THEN '2FA_REQUIRED_SET' ELSE '2FA_REQUIRED_CLEARED' END,
    'org_memberships',
    p_target_user_id,
    CASE WHEN p_required THEN 'Enforced mandatory 2FA' ELSE 'Cleared mandatory 2FA' END
      || ' for ' || COALESCE(v_target_email, p_target_user_id::text)
      || ' in org ' || v_org_name
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.set_org_member_2fa_required(uuid, uuid, boolean) TO authenticated;

-- ============ Set 2FA on farm member ============
CREATE OR REPLACE FUNCTION public.set_farm_member_2fa_required(
  p_target_user_id uuid,
  p_farm_id uuid,
  p_required boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_target_email text;
  v_farm_name text;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  SELECT platform_role INTO v_caller_role
  FROM public.platform_users
  WHERE user_id = v_caller_id;

  IF v_caller_role IS NULL OR v_caller_role <> 'SUPER_ADMIN' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can manage mandatory 2FA');
  END IF;

  SELECT name INTO v_farm_name FROM public.farms WHERE id = p_farm_id;
  IF v_farm_name IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Farm not found');
  END IF;

  UPDATE public.farm_memberships
  SET
    two_factor_required = p_required,
    two_factor_required_set_by = v_caller_id,
    two_factor_required_set_at = now()
  WHERE user_id = p_target_user_id AND farm_id = p_farm_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Farm membership not found for this user');
  END IF;

  SELECT email INTO v_target_email FROM auth.users WHERE id = p_target_user_id;

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    CASE WHEN p_required THEN '2FA_REQUIRED_SET' ELSE '2FA_REQUIRED_CLEARED' END,
    'farm_memberships',
    p_target_user_id,
    CASE WHEN p_required THEN 'Enforced mandatory 2FA' ELSE 'Cleared mandatory 2FA' END
      || ' for ' || COALESCE(v_target_email, p_target_user_id::text)
      || ' in farm ' || v_farm_name
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.set_farm_member_2fa_required(uuid, uuid, boolean) TO authenticated;

-- ============ List all users with 2FA required across all layers ============
CREATE OR REPLACE FUNCTION public.get_all_2fa_required_users()
RETURNS TABLE (
  user_id uuid,
  email text,
  source text,
  role text,
  entity_id uuid,
  entity_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RETURN;
  END IF;

  -- Platform users
  RETURN QUERY
  SELECT pu.user_id, au.email, 'platform'::text, pu.platform_role, pu.id, NULL::text
  FROM public.platform_users pu
  JOIN auth.users au ON au.id = pu.user_id
  WHERE pu.two_factor_required = true;

  -- Org members
  RETURN QUERY
  SELECT om.user_id, au.email, 'organisation'::text, om.role, om.org_id, o.name
  FROM public.org_memberships om
  JOIN auth.users au ON au.id = om.user_id
  JOIN public.organisations o ON o.id = om.org_id
  WHERE om.two_factor_required = true AND om.status = 'ACTIVE';

  -- Farm members
  RETURN QUERY
  SELECT fm.user_id, au.email, 'farm'::text, fm.role, fm.farm_id, f.name
  FROM public.farm_memberships fm
  JOIN auth.users au ON au.id = fm.user_id
  JOIN public.farms f ON f.id = fm.farm_id
  WHERE fm.two_factor_required = true AND fm.status = 'ACTIVE';
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_all_2fa_required_users() TO authenticated;

-- ============ List org members with 2FA status (for Security tab) ============
CREATE OR REPLACE FUNCTION public.get_org_members_with_2fa()
RETURNS TABLE (
  user_id uuid,
  email text,
  role text,
  org_id uuid,
  org_name text,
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
  SELECT om.user_id, au.email, om.role, om.org_id, o.name, om.two_factor_required
  FROM public.org_memberships om
  JOIN auth.users au ON au.id = om.user_id
  JOIN public.organisations o ON o.id = om.org_id
  WHERE om.status = 'ACTIVE'
  ORDER BY o.name, au.email;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_org_members_with_2fa() TO authenticated;

-- ============ List farm members with 2FA status (for Security tab) ============
CREATE OR REPLACE FUNCTION public.get_farm_members_with_2fa()
RETURNS TABLE (
  user_id uuid,
  email text,
  role text,
  farm_id uuid,
  farm_name text,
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
  SELECT fm.user_id, au.email, fm.role, fm.farm_id, f.name, fm.two_factor_required
  FROM public.farm_memberships fm
  JOIN auth.users au ON au.id = fm.user_id
  JOIN public.farms f ON f.id = fm.farm_id
  WHERE fm.status = 'ACTIVE'
  ORDER BY f.name, au.email;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_farm_members_with_2fa() TO authenticated;
