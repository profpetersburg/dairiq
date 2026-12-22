-- All application roles must use an invitation and verified MFA for new staff.
-- Existing active staff and historical records are not changed.
REVOKE EXECUTE ON FUNCTION public.staff_admin_provision_existing(text,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.staff_admin_provision_existing(text,text,text,text,text) IS 'Retired legacy direct provisioning; no application role may execute. Use staff_admin_invite and staff_claim_invitation.';
