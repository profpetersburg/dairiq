/*
# Remove unused token-based invitation policies

The token-based SELECT/UPDATE policies on farm_invitations used
current_setting('request.invite_token') which the Supabase JS client
does not set. The accept_farm_invitation RPC function (SECURITY DEFINER)
handles the entire flow server-side, so these client-side policies
are unnecessary. Removing them to avoid confusion.
*/

DROP POLICY IF EXISTS "select_invitation_by_token" ON farm_invitations;
DROP POLICY IF EXISTS "update_invitation_by_token" ON farm_invitations;
