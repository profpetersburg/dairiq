/*
# A support archive the team can actually read

## Why

The support tables are closed to the browser, and every read goes through a
function. But the platform inbox only lists tickets that are not closed, so a
ticket the team closed was unreachable: `support_admin_conversation` and
`support_audit_list` still work by id, yet nothing could list the id.

`support_admin_queue` now takes a scope, so the same function serves the live
queue and the archive. The default stays the live queue, so the existing call is
unchanged.

Also removes `support_can_view`, which is dead: its two callers were the read
policies dropped when the tables were closed, and leaving an unused
SECURITY DEFINER function granted to `authenticated` is an unnecessary surface.
*/

DROP FUNCTION IF EXISTS public.support_admin_queue();
DROP FUNCTION IF EXISTS public.support_can_view(uuid);

CREATE FUNCTION public.support_admin_queue(p_scope text DEFAULT 'ACTIVE')
RETURNS TABLE(
  id uuid,
  ticket_number text,
  requester_user_id uuid,
  requester_role text,
  requester_name text,
  requester_email text,
  requester_phone text,
  category text,
  status text,
  queue_state text,
  priority text,
  ai_summary text,
  escalated_reason text,
  troubleshooting_log text,
  assigned_admin_user_id uuid,
  assigned_admin_name text,
  resolution text,
  message_count integer,
  last_message_at timestamptz,
  escalated_at timestamptz,
  first_response_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz,
  age_minutes integer,
  last_message_preview text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_scope text := upper(btrim(COALESCE(p_scope, 'ACTIVE')));
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may view the support inbox'
      USING ERRCODE = '42501';
  END IF;

  IF v_scope NOT IN ('ACTIVE', 'ALL', 'CLOSED') THEN
    RAISE EXCEPTION 'Unknown scope' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.ticket_number,
    c.requester_user_id,
    c.requester_role,
    COALESCE(u.raw_user_meta_data->>'full_name', u.email, 'Unknown')::text AS requester_name,
    u.email::text AS requester_email,
    COALESCE(u.raw_user_meta_data->>'phone', u.phone)::text AS requester_phone,
    c.category,
    c.status,
    (CASE
      WHEN c.status = 'AI' THEN 'OPEN'
      WHEN c.status = 'WAITING_HUMAN' THEN 'AWAITING_ASSIGNMENT'
      WHEN c.status = 'HUMAN' AND c.assigned_admin_user_id IS NULL THEN 'ASSIGNED'
      WHEN c.status = 'HUMAN' THEN 'IN_PROGRESS'
      WHEN c.status = 'RESOLVED' THEN 'RESOLVED'
      ELSE 'CLOSED'
    END)::text AS queue_state,
    c.priority,
    c.ai_summary,
    c.escalated_reason,
    c.troubleshooting_log,
    c.assigned_admin_user_id,
    (SELECT COALESCE(a.raw_user_meta_data->>'full_name', a.email, 'DairiQ Support')::text
       FROM auth.users a WHERE a.id = c.assigned_admin_user_id) AS assigned_admin_name,
    c.resolution,
    c.message_count,
    c.last_message_at,
    c.escalated_at,
    c.first_response_at,
    c.resolved_at,
    c.created_at,
    GREATEST(0, (EXTRACT(EPOCH FROM (now() - c.created_at)) / 60)::integer) AS age_minutes,
    (SELECT left(m.body, 160) FROM support_messages m
      WHERE m.conversation_id = c.id
      ORDER BY m.created_at DESC LIMIT 1) AS last_message_preview
  FROM support_conversations c
  LEFT JOIN auth.users u ON u.id = c.requester_user_id
  WHERE
    CASE v_scope
      WHEN 'ACTIVE' THEN c.status <> 'CLOSED'
      WHEN 'CLOSED' THEN c.status = 'CLOSED'
      ELSE true
    END
  ORDER BY
    CASE c.status
      WHEN 'WAITING_HUMAN' THEN 0
      WHEN 'HUMAN' THEN 1
      ELSE 2
    END,
    CASE c.priority
      WHEN 'CRITICAL' THEN 0
      WHEN 'HIGH' THEN 1
      WHEN 'MEDIUM' THEN 2
      ELSE 3
    END,
    CASE WHEN c.status = 'WAITING_HUMAN'
      THEN COALESCE(c.escalated_at, c.last_message_at) END ASC NULLS LAST,
    c.last_message_at DESC
  LIMIT 400;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_queue(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_queue(text) TO authenticated;
