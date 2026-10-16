/*
# Mandatory 2FA for Platform Administrators

## Overview
Adds the ability for Super Admins to enforce mandatory 2FA on any platform user.
When a platform user has `two_factor_required = true`, they must complete 2FA
verification before accessing any protected app resources — even if they haven't
self-enabled 2FA from their settings page.

## Changes
### platform_users table
- `two_factor_required` (boolean, default false) — when true, 2FA is mandatory for this admin
- `two_factor_required_set_by` (uuid, nullable, FK to auth.users) — who set the requirement
- `two_factor_required_set_at` (timestamptz, nullable) — when it was set

### Helper function: is_platform_2fa_required
- Checks if a given user ID has mandatory 2FA from their platform role
- Callable by authenticated users (to check their own requirement)
- Returns boolean

### Helper function: set_platform_2fa_required
- Allows a SUPER_ADMIN to set/clear mandatory 2FA on another platform user
- SECURITY DEFINER, callable by authenticated
- Verifies the caller is SUPER_ADMIN before making changes
- Audits the change in platform_audit_log
*/

ALTER TABLE public.platform_users
  ADD COLUMN IF NOT EXISTS two_factor_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS two_factor_required_set_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS two_factor_required_set_at timestamptz;

-- Check if a user has mandatory 2FA from their platform role
CREATE OR REPLACE FUNCTION public.is_platform_2fa_required(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_required boolean;
BEGIN
  SELECT two_factor_required INTO v_required
  FROM public.platform_users
  WHERE user_id = p_user_id;
  RETURN COALESCE(v_required, false);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.is_platform_2fa_required(uuid) TO authenticated;

-- Allow SUPER_ADMIN to set/clear mandatory 2FA on platform users
CREATE OR REPLACE FUNCTION public.set_platform_2fa_required(
  p_target_user_id uuid,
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
  v_target_role text;
  v_target_email text;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  -- Check caller is SUPER_ADMIN
  SELECT platform_role INTO v_caller_role
  FROM public.platform_users
  WHERE user_id = v_caller_id;

  IF v_caller_role IS NULL OR v_caller_role <> 'SUPER_ADMIN' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins can manage mandatory 2FA');
  END IF;

  -- Get target user's role
  SELECT platform_role INTO v_target_role
  FROM public.platform_users
  WHERE user_id = p_target_user_id;

  IF v_target_role IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Target user is not a platform user');
  END IF;

  -- Don't allow removing 2FA requirement from yourself
  IF p_target_user_id = v_caller_id AND p_required = false THEN
    RETURN jsonb_build_object('success', false, 'error', 'You cannot remove mandatory 2FA from yourself');
  END IF;

  -- Update the target
  UPDATE public.platform_users
  SET
    two_factor_required = p_required,
    two_factor_required_set_by = v_caller_id,
    two_factor_required_set_at = now()
  WHERE user_id = p_target_user_id;

  -- Get target email for audit
  SELECT email INTO v_target_email FROM auth.users WHERE id = p_target_user_id;

  -- Audit the change
  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    CASE WHEN p_required THEN '2FA_REQUIRED_SET' ELSE '2FA_REQUIRED_CLEARED' END,
    'platform_users',
    p_target_user_id,
    CASE WHEN p_required THEN 'Enforced mandatory 2FA' ELSE 'Cleared mandatory 2FA' END || ' for ' || COALESCE(v_target_email, p_target_user_id::text)
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.set_platform_2fa_required(uuid, boolean) TO authenticated;
