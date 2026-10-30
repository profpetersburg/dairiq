/*
# Close the support tables to the browser

## Why

`support_conversations` and `support_messages` were created with the default
grant, which gives `anon` and `authenticated` INSERT, UPDATE, DELETE, TRUNCATE
and REFERENCES on top of SELECT. An earlier change revoked only SELECT and dropped
the two read policies.

Nothing is readable today, because RLS is on and there are no policies. But a
table that carries staff-only columns must not sit one permissive policy away
from being writable by every signed-in person, and TRUNCATE is never something a
browser needs. This revokes the rest.

## What still works

Every read and write in the app goes through a function:

- the chat: `support_open_conversation`, `support_messages_list`,
  `support_send_message`, `support_request_human`
- the person's own history: `support_my_conversations`
- the inbox: `support_admin_*`, `support_audit_list`
- the assistant: `support_ai_reply`, `support_kb_for_role` (service role only)

Each returns an explicit column list, so `internal_notes` and
`troubleshooting_log` never reach the person who raised the ticket.

The knowledge base and the audit log were created without the default grant and
are left as they are: no browser access, RLS on, deny by default.
*/

REVOKE ALL ON public.support_conversations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.support_messages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.support_audit_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.support_knowledge_articles FROM PUBLIC, anon, authenticated;

-- The edge function and the admin functions act as the service role.
GRANT SELECT, INSERT, UPDATE ON public.support_conversations TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.support_messages TO service_role;
GRANT SELECT, INSERT ON public.support_audit_log TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.support_knowledge_articles TO service_role;
