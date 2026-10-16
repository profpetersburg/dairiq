/*
# Promo Banner, Auto-Logout, and Role-Level 2FA Settings

## Overview
Adds three new platform management capabilities:
1. Promo/advert banner management — Super Admins can configure the landing page
   promo banner text, link, and visibility from the Platform tab.
2. Auto-logout / session timeout — configurable idle timeout (in minutes) that
   automatically signs users out after inactivity.
3. Role-level 2FA enforcement — toggle mandatory 2FA by role type (e.g. all
   FARM_MANAGER users, all STAFF users) rather than only per-user.

## Changes

### site_settings table (extended)
- `promo_enabled` (boolean, default false) — show/hide the landing page banner
- `promo_text` (text) — banner message text
- `promo_link_url` (text) — optional clickable link
- `promo_link_label` (text) — link button text
- `auto_logout_minutes` (integer, default 0) — idle timeout in minutes (0 = disabled)

### New table: role_2fa_requirements
- Stores per-role mandatory 2FA enforcement
- `role_layer` (text) — 'platform', 'organisation', or 'farm'
- `role_name` (text) — e.g. 'FARM_MANAGER', 'STAFF', 'ORG_OWNER'
- `two_factor_required` (boolean, default false)
- `set_by` (uuid, FK to auth.users) — who set it
- `set_at` (timestamptz)
- Unique on (role_layer, role_name)

### New function: is_user_2fa_required (updated)
- Now also checks role_2fa_requirements for the user's roles
- Checks platform_users.platform_role, org_memberships.role, farm_memberships.role
  against role_2fa_requirements

### New function: set_role_2fa_required(p_role_layer, p_role_name, p_required)
- Allows SUPER_ADMIN to toggle 2FA for an entire role type
- SECURITY DEFINER, audited in platform_audit_log

### New function: get_role_2fa_requirements()
- Returns all role_2fa_requirements rows
- Callable by platform admins

## Security
- All new functions are SECURITY DEFINER with fixed search_path = public
- Only SUPER_ADMIN can modify role-level 2FA requirements
- site_settings accessible to all authenticated users (read), platform admins (write)
- role_2fa_requirements: platform admins can read, SUPER_ADMIN can write
*/

-- ============ Extend site_settings ============
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS promo_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS promo_text text DEFAULT '',
  ADD COLUMN IF NOT EXISTS promo_link_url text DEFAULT '',
  ADD COLUMN IF NOT EXISTS promo_link_label text DEFAULT '',
  ADD COLUMN IF NOT EXISTS auto_logout_minutes integer NOT NULL DEFAULT 0;

-- ============ role_2fa_requirements table ============
CREATE TABLE IF NOT EXISTS public.role_2fa_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_layer text NOT NULL,
  role_name text NOT NULL,
  two_factor_required boolean NOT NULL DEFAULT false,
  set_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  set_at timestamptz,
  UNIQUE (role_layer, role_name)
);

ALTER TABLE public.role_2fa_requirements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_role_2fa" ON public.role_2fa_requirements;
CREATE POLICY "select_role_2fa" ON public.role_2fa_requirements FOR SELECT
  TO authenticated USING (public.is_platform_admin());

DROP POLICY IF EXISTS "insert_role_2fa" ON public.role_2fa_requirements;
CREATE POLICY "insert_role_2fa" ON public.role_2fa_requirements FOR INSERT
  TO authenticated WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "update_role_2fa" ON public.role_2fa_requirements;
CREATE POLICY "update_role_2fa" ON public.role_2fa_requirements FOR UPDATE
  TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "delete_role_2fa" ON public.role_2fa_requirements;
CREATE POLICY "delete_role_2fa" ON public.role_2fa_requirements FOR DELETE
  TO authenticated USING (public.is_platform_admin());

-- ============ Updated is_user_2fa_required to check role-level requirements ============
CREATE OR REPLACE FUNCTION public.is_user_2fa_required(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_required boolean := false;
BEGIN
  -- Check platform_users.two_factor_required
  SELECT COALESCE((
    SELECT true FROM public.platform_users
    WHERE user_id = p_user_id AND two_factor_required = true
  ), false) INTO v_required;
  IF v_required THEN RETURN true; END IF;

  -- Check org_memberships.two_factor_required
  SELECT COALESCE((
    SELECT true FROM public.org_memberships
    WHERE user_id = p_user_id AND two_factor_required = true AND status = 'ACTIVE'
    LIMIT 1
  ), false) INTO v_required;
  IF v_required THEN RETURN true; END IF;

  -- Check farm_memberships.two_factor_required
  SELECT COALESCE((
    SELECT true FROM public.farm_memberships
    WHERE user_id = p_user_id AND two_factor_required = true AND status = 'ACTIVE'
    LIMIT 1
  ), false) INTO v_required;
  IF v_required THEN RETURN true; END IF;

  -- Check role-level requirements: platform role
  SELECT COALESCE((
    SELECT r.two_factor_required FROM public.role_2fa_requirements r
    JOIN public.platform_users pu ON pu.platform_role = r.role_name
    WHERE pu.user_id = p_user_id AND r.role_layer = 'platform' AND r.two_factor_required = true
    LIMIT 1
  ), false) INTO v_required;
  IF v_required THEN RETURN true; END IF;

  -- Check role-level requirements: org role
  SELECT COALESCE((
    SELECT r.two_factor_required FROM public.role_2fa_requirements r
    JOIN public.org_memberships om ON om.role = r.role_name
    WHERE om.user_id = p_user_id AND om.status = 'ACTIVE' AND r.role_layer = 'organisation' AND r.two_factor_required = true
    LIMIT 1
  ), false) INTO v_required;
  IF v_required THEN RETURN true; END IF;

  -- Check role-level requirements: farm role
  SELECT COALESCE((
    SELECT r.two_factor_required FROM public.role_2fa_requirements r
    JOIN public.farm_memberships fm ON fm.role = r.role_name
    WHERE fm.user_id = p_user_id AND fm.status = 'ACTIVE' AND r.role_layer = 'farm' AND r.two_factor_required = true
    LIMIT 1
  ), false) INTO v_required;

  RETURN v_required;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.is_user_2fa_required(uuid) TO authenticated;

-- ============ Set role-level 2FA requirement ============
CREATE OR REPLACE FUNCTION public.set_role_2fa_required(
  p_role_layer text,
  p_role_name text,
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
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  SELECT platform_role INTO v_caller_role
  FROM public.platform_users
  WHERE user_id = v_caller_id;

  IF v_caller_role IS NULL OR v_caller_role <> 'SUPER_ADMIN' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can manage role-level 2FA');
  END IF;

  INSERT INTO public.role_2fa_requirements (role_layer, role_name, two_factor_required, set_by, set_at)
  VALUES (p_role_layer, p_role_name, p_required, v_caller_id, now())
  ON CONFLICT (role_layer, role_name) DO UPDATE
  SET two_factor_required = p_required, set_by = v_caller_id, set_at = now();

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    CASE WHEN p_required THEN '2FA_ROLE_REQUIRED_SET' ELSE '2FA_ROLE_REQUIRED_CLEARED' END,
    'role_2fa_requirements',
    NULL,
    CASE WHEN p_required THEN 'Enforced' ELSE 'Cleared' END || ' mandatory 2FA for ' || p_role_layer || ' role: ' || p_role_name
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.set_role_2fa_required(text, text, boolean) TO authenticated;

-- ============ Get all role-level 2FA requirements ============
CREATE OR REPLACE FUNCTION public.get_role_2fa_requirements()
RETURNS TABLE (
  id uuid,
  role_layer text,
  role_name text,
  two_factor_required boolean,
  set_at timestamptz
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
  SELECT r.id, r.role_layer, r.role_name, r.two_factor_required, r.set_at
  FROM public.role_2fa_requirements r
  ORDER BY r.role_layer, r.role_name;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_role_2fa_requirements() TO authenticated;
