/*
# Fix resolved tickets staying in the marketplace admin support queue

## Problem
The `support_admin_queue` function treated the 'ACTIVE' scope as
"anything not CLOSED" — meaning tickets marked 'RESOLVED' kept
appearing in the active inbox even after an admin resolved them.
Conversely, the 'CLOSED' scope only showed 'CLOSED' tickets, so
resolved tickets vanished from every view except 'ALL'.

## Fix
Update the scope filter:
- 'ACTIVE' now excludes both 'RESOLVED' and 'CLOSED' tickets.
- 'CLOSED' now includes both 'RESOLVED' and 'CLOSED' tickets.

This way, resolving a ticket immediately removes it from the active
queue, and the admin can still see all resolved/closed tickets by
switching to the "Closed" scope.

## Security
No security changes — the function is already SECURITY DEFINER with
a platform-admin check. Only the WHERE clause changes.
*/

CREATE OR REPLACE FUNCTION public.support_admin_queue(p_scope text DEFAULT 'ACTIVE'::text)
RETURNS TABLE(
  id uuid,
  ticket_number text,
  requester_user_id uuid,
  requester_role text,
  requester_name text,
  requester_email text,
  requester_phone text,
  source text,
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
  last_message_at timestamp with time zone,
  escalated_at timestamp with time zone,
  first_response_at timestamp with time zone,
  resolved_at timestamp with time zone,
  created_at timestamp with time zone,
  age_minutes integer,
  last_message_preview text
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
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
    COALESCE(
      NULLIF(btrim(COALESCE(c.visitor_name, '')), ''),
      u.raw_user_meta_data->>'full_name',
      u.email,
      'Landing page visitor'
    )::text AS requester_name,
    COALESCE(NULLIF(btrim(COALESCE(c.visitor_email, '')), ''), u.email)::text AS requester_email,
    COALESCE(
      NULLIF(btrim(COALESCE(c.visitor_phone, '')), ''),
      u.raw_user_meta_data->>'phone',
      u.phone
    )::text AS requester_phone,
    c.source,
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
      WHEN 'ACTIVE' THEN c.status NOT IN ('RESOLVED', 'CLOSED')
      WHEN 'CLOSED' THEN c.status IN ('RESOLVED', 'CLOSED')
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

GRANT EXECUTE ON FUNCTION public.support_admin_queue(text) TO authenticated;
