/*
# Recreate support_can_view — still called by support_messages_list

## Why
Migration 20261030151121 dropped `support_can_view(uuid)` claiming it was
dead code — its two callers were the RLS read policies that were removed when
the support tables were closed to the browser. But the migration overlooked
that `support_messages_list` (a live SECURITY DEFINER function still granted
to `authenticated`) also calls `support_can_view` in its body. With the
function gone, every call to `fetchSupportMessages` from the support chat
widget throws "function support_can_view(uuid) does not exist", which the
widget surfaces as "We could not open your conversation. Please try again."

This is most visible when a user reopens the chat with an existing unclosed
conversation: `openSupportConversation` succeeds (it doesn't call
`support_can_view`), but the parallel `fetchSupportMessages` call fails,
setting the widget to its failed state.

## Fix
Recreate the function with its original body — a simple ownership / platform
admin check — and grant EXECUTE to `authenticated` only (not `anon`, since
the function reads `auth.uid()`).

## No table changes
No columns, policies, or grants on tables are altered.
*/

CREATE OR REPLACE FUNCTION public.support_can_view(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM support_conversations c
    WHERE c.id = p_conversation_id
      AND (c.requester_user_id = auth.uid() OR is_platform_admin())
  );
$$;

REVOKE EXECUTE ON FUNCTION public.support_can_view(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_can_view(uuid) TO authenticated;
