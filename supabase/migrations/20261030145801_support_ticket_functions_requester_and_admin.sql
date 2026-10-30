/*
# Support ticket functions: requester side and administrator side

## Why

The tables now carry internal columns (`internal_notes`, `troubleshooting_log`)
that the person who opened the ticket must never receive, so the previous
`RETURNS support_conversations` shape would have leaked them. Every function here
returns an explicit, safe column list instead, which means the functions whose
return type changes are dropped and recreated.

This adds the ticket lifecycle: numbering, priority, assignment, internal notes,
status changes, ageing, and an audit trail.

## Queue vocabulary

The stored status stays the five-value machine the chat already uses (`AI`,
`WAITING_HUMAN`, `HUMAN`, `RESOLVED`, `CLOSED`) because the conversation widget
depends on it. The inbox derives the support-process labels from it, so the
dashboard speaks in the vocabulary the team uses without a second state machine
to keep in sync:

- `AI`                  -> Open (the assistant is handling it)
- `WAITING_HUMAN`       -> Awaiting assignment
- `HUMAN` + assignee    -> In progress
- `HUMAN` + no assignee -> Assigned (queued to the team)
- `RESOLVED`            -> Resolved
- `CLOSED`              -> Closed
*/

-- Return types change, so the old shapes are dropped first. Nothing else depends
-- on them: they are called from the browser, not from other SQL.
DROP FUNCTION IF EXISTS public.support_open_conversation();
DROP FUNCTION IF EXISTS public.support_request_human(uuid, text);
DROP FUNCTION IF EXISTS public.support_admin_queue();
DROP FUNCTION IF EXISTS public.support_admin_takeover(uuid);
DROP FUNCTION IF EXISTS public.support_admin_resolve(uuid, text);

-- ---------------------------------------------------------------------------
-- 1. Requester side
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.support_open_conversation()
RETURNS TABLE(
  id uuid,
  ticket_number text,
  requester_role text,
  category text,
  status text,
  priority text,
  message_count integer,
  last_message_at timestamptz,
  escalated_at timestamptz,
  resolved_at timestamptz,
  resolution text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to contact support' USING ERRCODE = '42501';
  END IF;

  SELECT c.id INTO v_id
  FROM support_conversations c
  WHERE c.requester_user_id = v_uid AND c.status NOT IN ('RESOLVED', 'CLOSED')
  ORDER BY c.created_at DESC
  LIMIT 1;

  IF v_id IS NULL THEN
    v_role := CASE
      WHEN current_supplier_id() IS NOT NULL THEN 'SUPPLIER'
      WHEN current_driver_id() IS NOT NULL THEN 'DRIVER'
      WHEN EXISTS (
        SELECT 1 FROM farm_memberships fm
        WHERE fm.user_id = v_uid AND fm.status = 'ACTIVE'
      ) THEN 'FARM'
      ELSE 'OTHER'
    END;

    INSERT INTO support_conversations (requester_user_id, requester_role, ticket_number)
    VALUES (v_uid, v_role, support_next_ticket_number())
    RETURNING support_conversations.id INTO v_id;
  END IF;

  RETURN QUERY
  SELECT
    c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
    c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
    c.resolution, c.created_at
  FROM support_conversations c
  WHERE c.id = v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_open_conversation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_open_conversation() TO authenticated;

-- Every ticket this person has raised, newest first: "view the status of my
-- support requests".
CREATE OR REPLACE FUNCTION public.support_my_conversations(p_limit integer DEFAULT 25)
RETURNS TABLE(
  id uuid,
  ticket_number text,
  category text,
  status text,
  priority text,
  message_count integer,
  last_message_at timestamptz,
  escalated_at timestamptz,
  resolved_at timestamptz,
  resolution text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    c.id, c.ticket_number, c.category, c.status, c.priority,
    c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
    c.resolution, c.created_at
  FROM support_conversations c
  WHERE c.requester_user_id = v_uid
  ORDER BY c.created_at DESC
  LIMIT LEAST(COALESCE(p_limit, 25), 100);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_my_conversations(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_my_conversations(integer) TO authenticated;

-- The person's own message, now rate limited.
CREATE OR REPLACE FUNCTION public.support_send_message(
  p_conversation_id uuid,
  p_body text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row support_conversations;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to send a message' USING ERRCODE = '42501';
  END IF;

  IF p_body IS NULL OR length(btrim(p_body)) = 0 THEN
    RAISE EXCEPTION 'Write a message before sending' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row FROM support_conversations WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.requester_user_id <> v_uid THEN
    RAISE EXCEPTION 'This is not your conversation' USING ERRCODE = '42501';
  END IF;

  IF v_row.status IN ('RESOLVED', 'CLOSED') THEN
    RAISE EXCEPTION 'This conversation is closed. Start a new one.' USING ERRCODE = '22023';
  END IF;

  PERFORM support_rate_limit_ok(p_conversation_id);

  INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
  VALUES (p_conversation_id, 'USER', v_uid, left(btrim(p_body), 4000))
  RETURNING id INTO v_id;

  UPDATE support_conversations SET
    message_count = message_count + 1,
    last_message_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id;

  RETURN v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_send_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_send_message(uuid, text) TO authenticated;

-- Asks for a person, and records why on the ticket.
CREATE FUNCTION public.support_request_human(
  p_conversation_id uuid,
  p_reason text DEFAULT NULL::text
)
RETURNS TABLE(
  id uuid,
  ticket_number text,
  requester_role text,
  category text,
  status text,
  priority text,
  message_count integer,
  last_message_at timestamptz,
  escalated_at timestamptz,
  resolved_at timestamptz,
  resolution text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row support_conversations;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM support_conversations WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.requester_user_id <> v_uid THEN
    RAISE EXCEPTION 'This is not your conversation' USING ERRCODE = '42501';
  END IF;

  IF v_row.status IN ('WAITING_HUMAN', 'HUMAN') THEN
    RETURN QUERY
    SELECT c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
           c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
           c.resolution, c.created_at
    FROM support_conversations c WHERE c.id = p_conversation_id;
    RETURN;
  END IF;

  IF v_row.status IN ('RESOLVED', 'CLOSED') THEN
    RAISE EXCEPTION 'This conversation is closed. Start a new one.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
  VALUES (
    p_conversation_id, 'SYSTEM', NULL,
    'A DairiQ team member has been asked to join this conversation.'
  );

  UPDATE support_conversations SET
    status = 'WAITING_HUMAN',
    escalated_at = COALESCE(escalated_at, now()),
    escalated_reason = COALESCE(
      NULLIF(btrim(COALESCE(p_reason, '')), ''),
      escalated_reason,
      'The person asked to speak to a human.'
    ),
    ai_summary = COALESCE(
      ai_summary,
      NULLIF(btrim(COALESCE(p_reason, '')), ''),
      'The person asked to speak to a human.'
    ),
    message_count = message_count + 1,
    last_message_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (p_conversation_id, v_uid, 'USER', 'REQUESTED_HUMAN', p_reason);

  RETURN QUERY
  SELECT c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
         c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
         c.resolution, c.created_at
  FROM support_conversations c WHERE c.id = p_conversation_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_request_human(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_request_human(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Administrator side
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.support_admin_queue()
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
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may view the support inbox'
      USING ERRCODE = '42501';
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
  WHERE c.status <> 'CLOSED'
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
    c.last_message_at DESC;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_queue() TO authenticated;

-- One ticket, with everything a colleague needs: profile, the assistant's
-- handover, what was tried, and the staff-only notes.
CREATE OR REPLACE FUNCTION public.support_admin_conversation(p_conversation_id uuid)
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
  internal_notes text,
  assigned_admin_user_id uuid,
  assigned_admin_name text,
  resolution text,
  message_count integer,
  last_message_at timestamptz,
  escalated_at timestamptz,
  first_response_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may open a support ticket'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.ticket_number,
    c.requester_user_id,
    c.requester_role,
    COALESCE(u.raw_user_meta_data->>'full_name', u.email, 'Unknown')::text,
    u.email::text,
    COALESCE(u.raw_user_meta_data->>'phone', u.phone)::text,
    c.category,
    c.status,
    (CASE
      WHEN c.status = 'AI' THEN 'OPEN'
      WHEN c.status = 'WAITING_HUMAN' THEN 'AWAITING_ASSIGNMENT'
      WHEN c.status = 'HUMAN' AND c.assigned_admin_user_id IS NULL THEN 'ASSIGNED'
      WHEN c.status = 'HUMAN' THEN 'IN_PROGRESS'
      WHEN c.status = 'RESOLVED' THEN 'RESOLVED'
      ELSE 'CLOSED'
    END)::text,
    c.priority,
    c.ai_summary,
    c.escalated_reason,
    c.troubleshooting_log,
    c.internal_notes,
    c.assigned_admin_user_id,
    (SELECT COALESCE(a.raw_user_meta_data->>'full_name', a.email, 'DairiQ Support')::text
       FROM auth.users a WHERE a.id = c.assigned_admin_user_id),
    c.resolution,
    c.message_count,
    c.last_message_at,
    c.escalated_at,
    c.first_response_at,
    c.resolved_at,
    c.created_at
  FROM support_conversations c
  LEFT JOIN auth.users u ON u.id = c.requester_user_id
  WHERE c.id = p_conversation_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_conversation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_conversation(uuid) TO authenticated;

-- Who a ticket can be assigned to.
CREATE OR REPLACE FUNCTION public.support_admin_agents()
RETURNS TABLE(user_id uuid, full_name text, email text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may list support staff'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT DISTINCT
    pu.user_id,
    COALESCE(u.raw_user_meta_data->>'full_name', u.email, 'DairiQ Support')::text AS full_name,
    u.email::text AS email
  FROM platform_users pu
  JOIN auth.users u ON u.id = pu.user_id
  ORDER BY 2;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_agents() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_agents() TO authenticated;

CREATE OR REPLACE FUNCTION public.support_admin_assign(
  p_conversation_id uuid,
  p_admin_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may assign a support ticket'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM platform_users pu WHERE pu.user_id = p_admin_user_id) THEN
    RAISE EXCEPTION 'That person is not a member of the DairiQ team' USING ERRCODE = '22023';
  END IF;

  UPDATE support_conversations SET
    assigned_admin_user_id = p_admin_user_id,
    status = CASE WHEN status = 'AI' THEN 'HUMAN' ELSE status END,
    updated_at = now()
  WHERE id = p_conversation_id AND status <> 'CLOSED';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found or already closed' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (p_conversation_id, v_uid, 'ADMIN', 'ASSIGNED', p_admin_user_id::text);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_assign(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_assign(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.support_admin_priority(
  p_conversation_id uuid,
  p_priority text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_priority text := upper(btrim(COALESCE(p_priority, '')));
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may change a ticket priority'
      USING ERRCODE = '42501';
  END IF;

  IF v_priority NOT IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW') THEN
    RAISE EXCEPTION 'Choose a priority of critical, high, medium or low' USING ERRCODE = '22023';
  END IF;

  UPDATE support_conversations SET
    priority = v_priority,
    updated_at = now()
  WHERE id = p_conversation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (p_conversation_id, v_uid, 'ADMIN', 'PRIORITY_CHANGED', v_priority);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_priority(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_priority(uuid, text) TO authenticated;

-- An internal note. Deliberately never written to support_messages, so the person
-- who raised the ticket cannot see it.
CREATE OR REPLACE FUNCTION public.support_admin_note(
  p_conversation_id uuid,
  p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_name text;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may add a support note'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean IS NULL THEN
    RAISE EXCEPTION 'Write a note before saving' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(u.raw_user_meta_data->>'full_name', u.email, 'DairiQ Support')
  INTO v_name FROM auth.users u WHERE u.id = v_uid;

  UPDATE support_conversations SET
    internal_notes = COALESCE(internal_notes || E'\n', '')
      || to_char(now(), 'YYYY-MM-DD HH24:MI') || ' · ' || COALESCE(v_name, 'DairiQ Support')
      || ': ' || left(v_clean, 2000),
    updated_at = now()
  WHERE id = p_conversation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (p_conversation_id, v_uid, 'ADMIN', 'NOTE_ADDED', left(v_clean, 500));
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_note(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_note(uuid, text) TO authenticated;

CREATE FUNCTION public.support_admin_takeover(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may take over a conversation'
      USING ERRCODE = '42501';
  END IF;

  UPDATE support_conversations SET
    status = 'HUMAN',
    assigned_admin_user_id = COALESCE(assigned_admin_user_id, v_uid),
    escalated_at = COALESCE(escalated_at, now()),
    first_response_at = COALESCE(first_response_at, now()),
    updated_at = now()
  WHERE id = p_conversation_id AND status <> 'CLOSED';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found or already closed' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (p_conversation_id, v_uid, 'ADMIN', 'TAKEN_OVER', NULL);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_takeover(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_takeover(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.support_admin_reply(
  p_conversation_id uuid,
  p_body text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row support_conversations;
  v_id uuid;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may reply to support'
      USING ERRCODE = '42501';
  END IF;

  IF p_body IS NULL OR length(btrim(p_body)) = 0 THEN
    RAISE EXCEPTION 'Write a reply before sending' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row FROM support_conversations WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.status = 'CLOSED' THEN
    RAISE EXCEPTION 'This conversation is closed' USING ERRCODE = '22023';
  END IF;

  INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
  VALUES (p_conversation_id, 'ADMIN', v_uid, left(btrim(p_body), 4000))
  RETURNING id INTO v_id;

  -- Replying is taking over: the assistant steps aside from here on.
  UPDATE support_conversations SET
    status = 'HUMAN',
    assigned_admin_user_id = COALESCE(assigned_admin_user_id, v_uid),
    escalated_at = COALESCE(escalated_at, now()),
    first_response_at = COALESCE(first_response_at, now()),
    message_count = message_count + 1,
    last_message_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (p_conversation_id, v_uid, 'ADMIN', 'REPLIED', left(btrim(p_body), 500));

  RETURN v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_reply(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_reply(uuid, text) TO authenticated;

CREATE FUNCTION public.support_admin_resolve(
  p_conversation_id uuid,
  p_resolution text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_resolution text := COALESCE(NULLIF(btrim(COALESCE(p_resolution, '')), ''), 'Resolved');
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may resolve a conversation'
      USING ERRCODE = '42501';
  END IF;

  UPDATE support_conversations SET
    status = 'RESOLVED',
    resolution = v_resolution,
    resolved_at = now(),
    resolved_by = v_uid,
    updated_at = now()
  WHERE id = p_conversation_id AND status <> 'CLOSED';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found or already closed' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (p_conversation_id, v_uid, 'ADMIN', 'RESOLVED', v_resolution);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_resolve(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_resolve(uuid, text) TO authenticated;

-- Changing a ticket's state: hand it back to the assistant, return it to the
-- queue, or close it.
CREATE OR REPLACE FUNCTION public.support_admin_set_status(
  p_conversation_id uuid,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_status text := upper(btrim(COALESCE(p_status, '')));
  v_note text;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may change a ticket status'
      USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('AI', 'WAITING_HUMAN', 'HUMAN', 'RESOLVED', 'CLOSED') THEN
    RAISE EXCEPTION 'Unknown ticket status' USING ERRCODE = '22023';
  END IF;

  IF v_status = 'CLOSED' THEN
    UPDATE support_conversations SET
      status = 'CLOSED',
      resolved_at = COALESCE(resolved_at, now()),
      resolved_by = COALESCE(resolved_by, v_uid),
      updated_at = now()
    WHERE id = p_conversation_id;
  ELSE
    UPDATE support_conversations SET
      status = v_status,
      assigned_admin_user_id = CASE WHEN v_status = 'WAITING_HUMAN' THEN NULL
                                    ELSE assigned_admin_user_id END,
      resolved_at = CASE WHEN v_status = 'AI' THEN NULL ELSE resolved_at END,
      updated_at = now()
    WHERE id = p_conversation_id;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  v_note := CASE v_status
    WHEN 'AI' THEN 'Returned to the DairiQ Assistant.'
    WHEN 'WAITING_HUMAN' THEN 'Returned to the support queue for the team.'
    WHEN 'HUMAN' THEN 'Marked as being handled by the team.'
    WHEN 'RESOLVED' THEN 'Marked as resolved.'
    ELSE 'Ticket closed.'
  END;

  INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
  VALUES (p_conversation_id, 'SYSTEM', NULL, v_note);

  UPDATE support_conversations SET
    message_count = message_count + 1,
    last_message_at = now()
  WHERE id = p_conversation_id;

  INSERT INTO support_audit_log (conversation_id, actor_user_id, actor_role, action, detail)
  VALUES (p_conversation_id, v_uid, 'ADMIN', 'STATUS_CHANGED', v_status);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_set_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_set_status(uuid, text) TO authenticated;

-- The audit trail: every assistant reply, escalation, takeover and status change.
CREATE OR REPLACE FUNCTION public.support_audit_list(
  p_conversation_id uuid,
  p_limit integer DEFAULT 100
)
RETURNS TABLE(
  id uuid,
  actor_role text,
  actor_name text,
  action text,
  detail text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may read the support audit trail'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    l.id,
    l.actor_role,
    (CASE
      WHEN l.actor_role = 'AI' THEN 'DairiQ Assistant'
      WHEN l.actor_role = 'SYSTEM' THEN 'DairiQ'
      ELSE COALESCE(
        (SELECT COALESCE(u.raw_user_meta_data->>'full_name', u.email, 'DairiQ Support')
           FROM auth.users u WHERE u.id = l.actor_user_id),
        'DairiQ'
      )
    END)::text AS actor_name,
    l.action,
    l.detail,
    l.created_at
  FROM support_audit_log l
  WHERE l.conversation_id = p_conversation_id
  ORDER BY l.created_at DESC
  LIMIT LEAST(COALESCE(p_limit, 100), 300);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_audit_list(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_audit_list(uuid, integer) TO authenticated;
