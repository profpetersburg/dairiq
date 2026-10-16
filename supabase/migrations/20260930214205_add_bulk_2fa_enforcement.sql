/*
# Bulk 2FA Enforcement for Platform Users

## Overview
Adds a function that allows a SUPER_ADMIN to enable or disable mandatory 2FA
for ALL platform users in a single call, excluding themselves (to prevent
locking themselves out).

## Changes
### New function: set_all_platform_2fa_required
- SECURITY DEFINER, callable by authenticated
- Verifies caller is SUPER_ADMIN
- Sets two_factor_required = p_required for all platform users EXCEPT the caller
- Audits the bulk change in platform_audit_log
- Returns jsonb with success status and count of affected users
*/

CREATE OR REPLACE FUNCTION public.set_all_platform_2fa_required(p_required boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_caller_id uuid;
  v_caller_role text;
  v_affected_count integer;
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

  UPDATE public.platform_users
  SET
    two_factor_required = p_required,
    two_factor_required_set_by = v_caller_id,
    two_factor_required_set_at = now()
  WHERE user_id <> v_caller_id;

  GET DIAGNOSTICS v_affected_count = ROW_COUNT;

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    CASE WHEN p_required THEN '2FA_REQUIRED_SET_ALL' ELSE '2FA_REQUIRED_CLEARED_ALL' END,
    'platform_users',
    v_caller_id,
    CASE WHEN p_required THEN 'Enforced mandatory 2FA for all platform users' ELSE 'Cleared mandatory 2FA for all platform users' END || ' (' || v_affected_count || ' users)'
  );

  RETURN jsonb_build_object('success', true, 'affected_count', v_affected_count);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.set_all_platform_2fa_required(boolean) TO authenticated;
