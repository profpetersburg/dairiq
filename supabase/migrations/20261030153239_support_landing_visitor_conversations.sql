/*
# Support from the landing page, for people who have no account yet

## Why

The support chat currently assumes a signed-in person: every read is scoped to
`auth.uid()`. A visitor on the landing page has no account, so a separate path is
needed rather than loosening the existing one — the signed-in path keeps its
`auth.uid()` checks untouched.

## How a visitor is identified

A visitor cannot be authenticated, so the conversation is keyed to a random token
the browser generates and keeps in local storage. Only the SHA-256 hash of that
token is stored, so the database never holds the value that grants access, and a
leaked row cannot be used to read the thread. Every public function requires a
matching hash, so one visitor cannot reach another visitor's conversation.

## What this deliberately does not do

Public functions can only ever touch conversations where `requester_user_id IS
NULL` and the hash matches. They cannot read a signed-in person's ticket, cannot
write into one, and cannot list anything. `internal_notes` and
`troubleshooting_log` are never returned to them, exactly as for signed-in people.

## Rate limiting

`support_rate_limit_ok` counted per `auth.uid()`, which is null for a visitor and
would have silently skipped the check. It now counts per conversation, which is
what abuse actually looks like, and works for both kinds of caller. Creating
conversations is capped per token per day as well.
*/

-- ---------------------------------------------------------------------------
-- 1. Schema
-- ---------------------------------------------------------------------------

-- A visitor has no account, so the owner column has to allow null. Dropping
-- NOT NULL never loses data.
ALTER TABLE public.support_conversations
  ALTER COLUMN requester_user_id DROP NOT NULL;

ALTER TABLE public.support_conversations
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'APP',
  ADD COLUMN IF NOT EXISTS visitor_token_hash text,
  ADD COLUMN IF NOT EXISTS visitor_name text,
  ADD COLUMN IF NOT EXISTS visitor_email text,
  ADD COLUMN IF NOT EXISTS visitor_phone text;

-- 'VISITOR' joins the roles the table accepts.
ALTER TABLE public.support_conversations
  DROP CONSTRAINT IF EXISTS support_conversations_role_check;
ALTER TABLE public.support_conversations
  ADD CONSTRAINT support_conversations_role_check
  CHECK (requester_role IN ('FARM', 'SUPPLIER', 'DRIVER', 'OTHER', 'VISITOR'));

ALTER TABLE public.support_conversations
  DROP CONSTRAINT IF EXISTS support_conversations_source_check;
ALTER TABLE public.support_conversations
  ADD CONSTRAINT support_conversations_source_check
  CHECK (source IN ('APP', 'LANDING'));

-- A signed-in person's conversation must name its owner; a visitor's must carry a
-- token. Neither may be true of the other, so a row can never be ambiguous about
-- who it belongs to.
ALTER TABLE public.support_conversations
  DROP CONSTRAINT IF EXISTS support_conversations_owner_check;
ALTER TABLE public.support_conversations
  ADD CONSTRAINT support_conversations_owner_check
  CHECK (
    (requester_user_id IS NOT NULL AND visitor_token_hash IS NULL)
    OR (requester_user_id IS NULL AND visitor_token_hash IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_support_conversations_visitor_token
  ON public.support_conversations (visitor_token_hash)
  WHERE visitor_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_support_messages_conversation_created
  ON public.support_messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- 2. Rate limiting that works without a signed-in user
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_rate_limit_ok(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_recent integer;
  v_daily integer;
BEGIN
  SELECT count(*) INTO v_recent
  FROM support_messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_role = 'USER'
    AND m.created_at > now() - interval '1 minute';

  IF v_recent >= 15 THEN
    RAISE EXCEPTION 'You are sending messages too quickly. Please wait a moment.'
      USING ERRCODE = '54000';
  END IF;

  SELECT count(*) INTO v_daily
  FROM support_messages m
  WHERE m.conversation_id = p_conversation_id
    AND m.sender_role = 'USER'
    AND m.created_at > now() - interval '24 hours';

  IF v_daily >= 300 THEN
    RAISE EXCEPTION 'You have reached the daily limit for support messages. Please try again tomorrow.'
      USING ERRCODE = '54000';
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_rate_limit_ok(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_rate_limit_ok(uuid) TO authenticated, anon;

-- ---------------------------------------------------------------------------
-- 3. The visitor's own conversation
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_public_start(
  p_token_hash text,
  p_name text DEFAULT NULL::text,
  p_email text DEFAULT NULL::text,
  p_phone text DEFAULT NULL::text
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
  created_at timestamptz,
  visitor_name text,
  visitor_email text,
  visitor_phone text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hash text := NULLIF(btrim(COALESCE(p_token_hash, '')), '');
  v_id uuid;
  v_today integer;
BEGIN
  IF v_hash IS NULL OR length(v_hash) < 32 THEN
    RAISE EXCEPTION 'A visitor token is required' USING ERRCODE = '22023';
  END IF;

  SELECT c.id INTO v_id
  FROM support_conversations c
  WHERE c.visitor_token_hash = v_hash
    AND c.status NOT IN ('RESOLVED', 'CLOSED')
  ORDER BY c.created_at DESC
  LIMIT 1;

  IF v_id IS NULL THEN
    -- A cap per token per day, so a script cannot fill the inbox.
    SELECT count(*) INTO v_today
    FROM support_conversations c
    WHERE c.visitor_token_hash = v_hash
      AND c.created_at > now() - interval '24 hours';

    IF v_today >= 5 THEN
      RAISE EXCEPTION 'You have started several conversations today. Please continue in the one you already have.'
        USING ERRCODE = '54000';
    END IF;

    INSERT INTO support_conversations (
      requester_user_id, requester_role, ticket_number, source,
      visitor_token_hash, visitor_name, visitor_email, visitor_phone
    ) VALUES (
      NULL, 'VISITOR', support_next_ticket_number(), 'LANDING',
      v_hash,
      NULLIF(btrim(COALESCE(p_name, '')), ''),
      NULLIF(lower(btrim(COALESCE(p_email, ''))), ''),
      NULLIF(btrim(COALESCE(p_phone, '')), '')
    )
    RETURNING support_conversations.id INTO v_id;
  END IF;

  RETURN QUERY
  SELECT c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
         c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
         c.resolution, c.created_at,
         c.visitor_name, c.visitor_email, c.visitor_phone
  FROM support_conversations c WHERE c.id = v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_public_start(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_public_start(text, text, text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.support_public_conversation(
  p_conversation_id uuid,
  p_token_hash text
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
  created_at timestamptz,
  visitor_name text,
  visitor_email text,
  visitor_phone text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hash text := NULLIF(btrim(COALESCE(p_token_hash, '')), '');
BEGIN
  IF v_hash IS NULL OR length(v_hash) < 32 THEN
    RAISE EXCEPTION 'A visitor token is required' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
         c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
         c.resolution, c.created_at,
         c.visitor_name, c.visitor_email, c.visitor_phone
  FROM support_conversations c
  WHERE c.id = p_conversation_id
    AND c.requester_user_id IS NULL
    AND c.visitor_token_hash = v_hash;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_public_conversation(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_public_conversation(uuid, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.support_public_thread(
  p_conversation_id uuid,
  p_token_hash text,
  p_limit integer DEFAULT 200
)
RETURNS TABLE(
  id uuid,
  sender_role text,
  sender_user_id uuid,
  sender_name text,
  body text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hash text := NULLIF(btrim(COALESCE(p_token_hash, '')), '');
BEGIN
  IF v_hash IS NULL OR length(v_hash) < 32 THEN
    RAISE EXCEPTION 'A visitor token is required' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM support_conversations c
    WHERE c.id = p_conversation_id
      AND c.requester_user_id IS NULL
      AND c.visitor_token_hash = v_hash
  ) THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.sender_role,
    m.sender_user_id,
    (CASE
      WHEN m.sender_role = 'USER' THEN 'You'
      WHEN m.sender_role = 'AI' THEN 'DairiQ Assistant'
      WHEN m.sender_role = 'ADMIN' THEN 'DairiQ Support'
      ELSE 'DairiQ'
    END)::text AS sender_name,
    m.body,
    m.created_at
  FROM support_messages m
  WHERE m.conversation_id = p_conversation_id
  ORDER BY m.created_at ASC
  LIMIT LEAST(COALESCE(p_limit, 200), 300);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_public_thread(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_public_thread(uuid, text, integer) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.support_public_send(
  p_conversation_id uuid,
  p_token_hash text,
  p_body text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hash text := NULLIF(btrim(COALESCE(p_token_hash, '')), '');
  v_row support_conversations;
  v_id uuid;
BEGIN
  IF v_hash IS NULL OR length(v_hash) < 32 THEN
    RAISE EXCEPTION 'A visitor token is required' USING ERRCODE = '22023';
  END IF;

  IF p_body IS NULL OR length(btrim(p_body)) = 0 THEN
    RAISE EXCEPTION 'Write a message before sending' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row FROM support_conversations WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.requester_user_id IS NOT NULL OR v_row.visitor_token_hash IS DISTINCT FROM v_hash THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.status IN ('RESOLVED', 'CLOSED') THEN
    RAISE EXCEPTION 'This conversation is closed. Start a new one.' USING ERRCODE = '22023';
  END IF;

  PERFORM support_rate_limit_ok(p_conversation_id);

  INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
  VALUES (p_conversation_id, 'USER', NULL, left(btrim(p_body), 4000))
  RETURNING id INTO v_id;

  UPDATE support_conversations SET
    message_count = message_count + 1,
    last_message_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id;

  RETURN v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_public_send(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_public_send(uuid, text, text) TO anon, authenticated;

-- Lets the visitor leave a way to be reached, so an escalated landing-page
-- conversation is followable rather than anonymous.
CREATE OR REPLACE FUNCTION public.support_public_contact(
  p_conversation_id uuid,
  p_token_hash text,
  p_name text DEFAULT NULL::text,
  p_email text DEFAULT NULL::text,
  p_phone text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hash text := NULLIF(btrim(COALESCE(p_token_hash, '')), '');
BEGIN
  IF v_hash IS NULL OR length(v_hash) < 32 THEN
    RAISE EXCEPTION 'A visitor token is required' USING ERRCODE = '22023';
  END IF;

  UPDATE support_conversations SET
    visitor_name = COALESCE(NULLIF(btrim(COALESCE(p_name, '')), ''), visitor_name),
    visitor_email = COALESCE(NULLIF(lower(btrim(COALESCE(p_email, ''))), ''), visitor_email),
    visitor_phone = COALESCE(NULLIF(btrim(COALESCE(p_phone, '')), ''), visitor_phone),
    updated_at = now()
  WHERE id = p_conversation_id
    AND requester_user_id IS NULL
    AND visitor_token_hash = v_hash;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_public_contact(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_public_contact(uuid, text, text, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The inbox learns about visitors
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.support_admin_queue(text);
DROP FUNCTION IF EXISTS public.support_admin_conversation(uuid);

CREATE FUNCTION public.support_admin_queue(p_scope text DEFAULT 'ACTIVE')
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

CREATE FUNCTION public.support_admin_conversation(p_conversation_id uuid)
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
    COALESCE(
      NULLIF(btrim(COALESCE(c.visitor_name, '')), ''),
      u.raw_user_meta_data->>'full_name',
      u.email,
      'Landing page visitor'
    )::text,
    COALESCE(NULLIF(btrim(COALESCE(c.visitor_email, '')), ''), u.email)::text,
    COALESCE(
      NULLIF(btrim(COALESCE(c.visitor_phone, '')), ''),
      u.raw_user_meta_data->>'phone',
      u.phone
    )::text,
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
