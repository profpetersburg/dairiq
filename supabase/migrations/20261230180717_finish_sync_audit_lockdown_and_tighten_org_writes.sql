/*
# Finish the offline sync and audit trail lockdown, and tighten organisation writes

1. Security — `sync_idempotency` (completing the previous migration)
- The original permissive policies were named `select_own_idempotency`,
  `insert_own_idempotency`, `update_own_idempotency` and `delete_old_idempotency` and all
  evaluated to `true`. Because permissive policies are OR'd, they still allowed any
  signed-in user to read every other user's cached sync responses. They are dropped here,
  leaving only the owner-scoped policies.

2. Security — `audit_log` (completing the previous migration)
- Drops the real `update_own_audit` and `delete_own_audit` policies so the farm change
  history is append-only in the policy layer as well as the grant layer.

3. Security — `organisations`
- An organisation owner/admin could write every column of their organisation, including
  `status` (undoing an operator suspension) and `stripe_customer_id` (re-pointing billing).
- UPDATE is now column-scoped to `name`, `country` and `currency`. Operator status changes
  move to the new `set_organisation_status` function, which checks platform admin rights
  itself.

4. Security — `org_memberships`
- The UPDATE policy treated ORG_ADMIN and ORG_OWNER identically, so an admin could set
  their own `role` to `ORG_OWNER`. The replacement keeps membership management working but
  only an existing organisation owner or a platform admin may create an ORG_OWNER row.

5. New function
- `set_organisation_status(p_org_id uuid, p_status text)`: platform-admin-only
  organisation status change. EXECUTE is revoked from PUBLIC and anon.
*/

DROP POLICY IF EXISTS "select_own_idempotency" ON public.sync_idempotency;
DROP POLICY IF EXISTS "insert_own_idempotency" ON public.sync_idempotency;
DROP POLICY IF EXISTS "update_own_idempotency" ON public.sync_idempotency;
DROP POLICY IF EXISTS "delete_old_idempotency" ON public.sync_idempotency;

DROP POLICY IF EXISTS "update_own_audit" ON public.audit_log;
DROP POLICY IF EXISTS "delete_own_audit" ON public.audit_log;

REVOKE UPDATE ON public.organisations FROM anon, authenticated;
GRANT UPDATE (name, country, currency) ON public.organisations TO authenticated;

CREATE OR REPLACE FUNCTION public.set_organisation_status(p_org_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('ACTIVE', 'SUSPENDED', 'PENDING', 'CANCELLED') THEN
    RAISE EXCEPTION 'Unsupported organisation status';
  END IF;

  UPDATE organisations SET status = p_status WHERE id = p_org_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.set_organisation_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_organisation_status(uuid, text) TO authenticated;

DROP POLICY IF EXISTS "update_org_memberships" ON public.org_memberships;
CREATE POLICY "update_org_memberships" ON public.org_memberships
  FOR UPDATE TO authenticated
  USING (is_org_manager(org_id))
  WITH CHECK (
    is_org_manager(org_id)
    AND (
      role <> 'ORG_OWNER'
      OR is_platform_admin()
      OR EXISTS (
        SELECT 1 FROM org_memberships owner_check
        WHERE owner_check.org_id = org_memberships.org_id
          AND owner_check.user_id = auth.uid()
          AND owner_check.status = 'ACTIVE'
          AND owner_check.role = 'ORG_OWNER'
      )
    )
  );
