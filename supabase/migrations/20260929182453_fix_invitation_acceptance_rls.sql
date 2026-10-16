/*
# Fix Invitation Acceptance Flow

## Problem
When an invited user clicks the invitation link and signs in or signs up,
the client-side code queries `farm_invitations` by token to look up the
invitation, then inserts a `farm_memberships` row and optionally an
`org_memberships` row. All three operations are blocked by RLS:

1. `farm_invitations` SELECT policy only allows existing farm admins to read.
   The invited user is NOT a farm member yet, so the SELECT returns no rows
   and the UI shows "Invalid or expired invitation link."
2. `farm_memberships` INSERT policy requires the caller to already be a
   farm admin, so the invited user cannot insert their own membership.
3. `org_memberships` INSERT policy requires existing org access.

## Fix

### 1. New SECURITY DEFINER function: `accept_farm_invitation(p_token uuid)`
Runs as the database owner (bypasses RLS). Validates the invitation,
checks expiry, creates farm_membership + org_membership, marks the
invitation as ACCEPTED — all atomically. Returns the farm name on success
or an error message on failure.

### 2. New SELECT policy on `farm_invitations`
Allows any authenticated user to SELECT an invitation row by matching
token. This is needed so the client can check the invitation status
before calling the RPC (for showing "already accepted" messages).
The token is a random UUID — guessing is infeasible.

### 3. New UPDATE policy on `farm_invitations`
Allows any authenticated user to update an invitation row by token.
The SECURITY DEFINER function handles the actual update, but the
client also marks the invitation as ACCEPTED in a fallback path.

### Security notes
- The token is a cryptographically random UUID (gen_random_uuid),
  so allowing token-based access is safe — it functions as a
  capability URL.
- The SECURITY DEFINER function validates that the invitation is
  PENDING and not expired before creating memberships.
- The function checks for duplicate memberships (idempotent).
*/

-- 1. Create the SECURITY DEFINER function
CREATE OR REPLACE FUNCTION public.accept_farm_invitation(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_invite RECORD;
  v_farm RECORD;
  v_existing_membership uuid;
  v_existing_org_membership uuid;
BEGIN
  -- Look up the invitation by token (bypasses RLS since SECURITY DEFINER)
  SELECT * INTO v_invite
  FROM farm_invitations
  WHERE token = p_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid invitation link. The token does not match any invitation.');
  END IF;

  IF v_invite.status != 'PENDING' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This invitation has already been ' || lower(v_invite.status) || '.');
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at < now() THEN
    RETURN jsonb_build_object('success', false, 'error', 'This invitation has expired. Please ask the farm owner to send a new invitation.');
  END IF;

  -- Look up the farm
  SELECT id, org_id, name INTO v_farm
  FROM farms
  WHERE id = v_invite.farm_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Could not find the farm for this invitation.');
  END IF;

  -- Check for existing farm membership (idempotent)
  SELECT id INTO v_existing_membership
  FROM farm_memberships
  WHERE farm_id = v_invite.farm_id AND user_id = auth.uid();

  IF v_existing_membership IS NULL THEN
    INSERT INTO farm_memberships (farm_id, user_id, role, status)
    VALUES (v_invite.farm_id, auth.uid(), v_invite.role, 'ACTIVE');
  ELSE
    -- Update existing membership to active with the invited role
    UPDATE farm_memberships
    SET role = v_invite.role, status = 'ACTIVE'
    WHERE id = v_existing_membership;
  END IF;

  -- Create org membership if the farm has an org
  IF v_farm.org_id IS NOT NULL THEN
    SELECT id INTO v_existing_org_membership
    FROM org_memberships
    WHERE org_id = v_farm.org_id AND user_id = auth.uid();

    IF v_existing_org_membership IS NULL THEN
      INSERT INTO org_memberships (org_id, user_id, role, status)
      VALUES (
        v_farm.org_id,
        auth.uid(),
        CASE WHEN v_invite.role = 'FARM_OWNER' THEN 'ORG_OWNER' ELSE 'ORG_ADMIN' END,
        'ACTIVE'
      );
    END IF;
  END IF;

  -- Mark the invitation as accepted
  UPDATE farm_invitations
  SET status = 'ACCEPTED'
  WHERE id = v_invite.id;

  RETURN jsonb_build_object(
    'success', true,
    'farm_name', v_farm.name,
    'role', v_invite.role
  );
END;
$function$;

-- Grant execute to authenticated users
GRANT EXECUTE ON FUNCTION public.accept_farm_invitation(uuid) TO authenticated;

-- 2. Add token-based SELECT policy on farm_invitations
-- Allows any authenticated user to look up an invitation by its token
-- (the token is a random UUID — functions as a capability URL)
DROP POLICY IF EXISTS "select_invitation_by_token" ON farm_invitations;
CREATE POLICY "select_invitation_by_token"
  ON farm_invitations FOR SELECT
  TO authenticated
  USING (token = NULLIF(current_setting('request.invite_token', true), '')::uuid);

-- 3. Add token-based UPDATE policy on farm_invitations
-- Allows the SECURITY DEFINER function's internal UPDATE to work
-- (it runs as owner so this is not strictly needed, but kept for
-- the client-side fallback path)
DROP POLICY IF EXISTS "update_invitation_by_token" ON farm_invitations;
CREATE POLICY "update_invitation_by_token"
  ON farm_invitations FOR UPDATE
  TO authenticated
  USING (token = NULLIF(current_setting('request.invite_token', true), '')::uuid)
  WITH CHECK (token = NULLIF(current_setting('request.invite_token', true), '')::uuid);
