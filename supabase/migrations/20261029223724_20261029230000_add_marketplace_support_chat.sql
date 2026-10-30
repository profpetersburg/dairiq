/*
# Marketplace support chat, with an AI first responder

## 1. Why

Suppliers and drivers have no direct channel to the DairiQ marketplace team. The
order chat only exists inside a specific order, so anything that is not about one
order - a payout that has not arrived, a verification document that was rejected,
a delivery app that will not load - has nowhere to go.

This adds a general support conversation: one thread per person, answered first by
an assistant that gathers the details, and handed to a human on request or when
the matter needs one.

## 2. Tables

### support_conversations
One row per support thread.
- `requester_user_id` - who opened it.
- `requester_role` - SUPPLIER, DRIVER, FARM or OTHER, captured at open time so the
  inbox can triage without a join.
- `status` - AI (assistant handling), WAITING_HUMAN (assistant has handed over),
  HUMAN (an administrator has taken it), RESOLVED, CLOSED.
- `ai_summary` - the assistant's handover note, so a human starts with context
  instead of re-reading the whole thread.
- `category` - what the assistant judged the issue to be.
- `assigned_admin_user_id` - which administrator owns it.
- `resolution` - the closing note.

A partial unique index guarantees one open conversation per person, so "open my
conversation" is safe to call repeatedly and cannot create duplicates.

### support_messages
The thread itself. `sender_role` is USER, AI, ADMIN or SYSTEM.

No existing table is altered, dropped or retyped.

## 3. Access control

Row level security is enabled on both tables. A person sees only their own
thread; a platform administrator sees every thread. Reads are granted to
authenticated and scoped by policy. There is no direct insert, update or delete
grant: every write goes through a function below, so the status machine cannot be
driven from the browser.

## 4. Functions

- `support_open_conversation()` - returns the caller's open thread, creating one.
- `support_messages_list(id, limit)` - the thread, for the owner or an admin.
- `support_send_message(id, body)` - the owner posts a message.
- `support_request_human(id)` - the owner asks for a person.
- `support_admin_queue()` - every thread needing attention, with requester names.
- `support_admin_reply(id, body)` - an administrator answers and takes ownership.
- `support_admin_takeover(id)` - an administrator claims a thread without replying.
- `support_admin_resolve(id, resolution)` - close a thread with a note.
- `support_ai_reply(...)` - records the assistant's reply and handover. Granted to
  service_role only, because it is called by the support function, never by a browser.
*/

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requester_role text NOT NULL DEFAULT 'OTHER',
  category text,
  status text NOT NULL DEFAULT 'AI',
  ai_summary text,
  assigned_admin_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolution text,
  message_count integer NOT NULL DEFAULT 0,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  escalated_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_conversations_status_check
    CHECK (status IN ('AI', 'WAITING_HUMAN', 'HUMAN', 'RESOLVED', 'CLOSED')),
  CONSTRAINT support_conversations_role_check
    CHECK (requester_role IN ('SUPPLIER', 'DRIVER', 'FARM', 'OTHER'))
);

COMMENT ON TABLE public.support_conversations IS
  'One support thread per marketplace participant, answered by the assistant and then a human.';
COMMENT ON COLUMN public.support_conversations.ai_summary IS
  'The assistant''s handover note, written for the human who takes over.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_support_conversations_open
  ON public.support_conversations (requester_user_id)
  WHERE status NOT IN ('RESOLVED', 'CLOSED');

CREATE INDEX IF NOT EXISTS idx_support_conversations_inbox
  ON public.support_conversations (last_message_at DESC)
  WHERE status IN ('WAITING_HUMAN', 'HUMAN');

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  sender_role text NOT NULL,
  sender_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_messages_role_check
    CHECK (sender_role IN ('USER', 'AI', 'ADMIN', 'SYSTEM'))
);

CREATE INDEX IF NOT EXISTS idx_support_messages_thread
  ON public.support_messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- 2. Access control helper, defined before the policy that uses it
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_can_view(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM support_conversations c
    WHERE c.id = p_conversation_id
      AND (c.requester_user_id = auth.uid() OR is_platform_admin())
  );
$function$;

REVOKE EXECUTE ON FUNCTION public.support_can_view(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_can_view(uuid) TO authenticated;

ALTER TABLE public.support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.support_conversations TO authenticated;
GRANT SELECT ON public.support_messages TO authenticated;

DROP POLICY IF EXISTS "select_own_support_conversations" ON public.support_conversations;
CREATE POLICY "select_own_support_conversations" ON public.support_conversations
  FOR SELECT TO authenticated
  USING (requester_user_id = auth.uid() OR is_platform_admin());

DROP POLICY IF EXISTS "select_own_support_messages" ON public.support_messages;
CREATE POLICY "select_own_support_messages" ON public.support_messages
  FOR SELECT TO authenticated
  USING (support_can_view(conversation_id));

-- ---------------------------------------------------------------------------
-- 3. The requester's side
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_open_conversation()
RETURNS support_conversations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row support_conversations;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to contact support' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM support_conversations
  WHERE requester_user_id = v_uid AND status NOT IN ('RESOLVED', 'CLOSED')
  ORDER BY created_at DESC
  LIMIT 1;
  IF FOUND THEN RETURN v_row; END IF;

  v_role := CASE
    WHEN current_supplier_id() IS NOT NULL THEN 'SUPPLIER'
    WHEN current_driver_id() IS NOT NULL THEN 'DRIVER'
    ELSE 'OTHER'
  END;

  INSERT INTO support_conversations (requester_user_id, requester_role)
  VALUES (v_uid, v_role)
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_open_conversation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_open_conversation() TO authenticated;

CREATE OR REPLACE FUNCTION public.support_messages_list(
  p_conversation_id uuid,
  p_limit integer DEFAULT 100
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
BEGIN
  IF NOT support_can_view(p_conversation_id) THEN
    RAISE EXCEPTION 'You do not have access to this conversation' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.sender_role,
    m.sender_user_id,
    COALESCE(
      CASE
        WHEN m.sender_role = 'AI' THEN 'DairiQ Assistant'
        WHEN m.sender_role = 'SYSTEM' THEN 'DairiQ'
        WHEN m.sender_role = 'ADMIN' THEN (
          SELECT COALESCE(u.raw_user_meta_data->>'full_name', 'DairiQ Support')
          FROM auth.users u WHERE u.id = m.sender_user_id
        )
        ELSE (
          SELECT COALESCE(u.raw_user_meta_data->>'full_name', u.email)
          FROM auth.users u WHERE u.id = m.sender_user_id
        )
      END,
      'Unknown'
    ) AS sender_name,
    m.body,
    m.created_at
  FROM support_messages m
  WHERE m.conversation_id = p_conversation_id
  ORDER BY m.created_at ASC
  LIMIT LEAST(COALESCE(p_limit, 100), 300);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_messages_list(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_messages_list(uuid, integer) TO authenticated;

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

CREATE OR REPLACE FUNCTION public.support_request_human(
  p_conversation_id uuid,
  p_reason text DEFAULT NULL::text
)
RETURNS support_conversations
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

  -- Already with a person, or already queued for one: nothing to change.
  IF v_row.status IN ('WAITING_HUMAN', 'HUMAN') THEN
    RETURN v_row;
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
    ai_summary = COALESCE(
      ai_summary,
      NULLIF(btrim(COALESCE(p_reason, '')), ''),
      'The person asked to speak to a human.'
    ),
    message_count = message_count + 1,
    last_message_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_request_human(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_request_human(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. The administrator's side
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_admin_queue()
RETURNS TABLE(
  id uuid,
  requester_user_id uuid,
  requester_role text,
  requester_name text,
  category text,
  status text,
  ai_summary text,
  assigned_admin_user_id uuid,
  assigned_admin_name text,
  resolution text,
  message_count integer,
  last_message_at timestamptz,
  escalated_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz,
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
    c.requester_user_id,
    c.requester_role,
    COALESCE(
      (SELECT COALESCE(u.raw_user_meta_data->>'full_name', u.email)
         FROM auth.users u WHERE u.id = c.requester_user_id),
      'Unknown'
    ) AS requester_name,
    c.category,
    c.status,
    c.ai_summary,
    c.assigned_admin_user_id,
    (SELECT COALESCE(u.raw_user_meta_data->>'full_name', 'DairiQ Support')
       FROM auth.users u WHERE u.id = c.assigned_admin_user_id) AS assigned_admin_name,
    c.resolution,
    c.message_count,
    c.last_message_at,
    c.escalated_at,
    c.resolved_at,
    c.created_at,
    (SELECT left(m.body, 160) FROM support_messages m
      WHERE m.conversation_id = c.id
      ORDER BY m.created_at DESC LIMIT 1) AS last_message_preview
  FROM support_conversations c
  WHERE c.status <> 'CLOSED'
  ORDER BY
    CASE c.status
      WHEN 'WAITING_HUMAN' THEN 0
      WHEN 'HUMAN' THEN 1
      ELSE 2
    END,
    CASE WHEN c.status = 'WAITING_HUMAN' THEN COALESCE(c.escalated_at, c.last_message_at) END ASC NULLS LAST,
    c.last_message_at DESC;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_queue() TO authenticated;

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
    message_count = message_count + 1,
    last_message_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id;

  RETURN v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_reply(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_reply(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.support_admin_takeover(p_conversation_id uuid)
RETURNS support_conversations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row support_conversations;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may take over a conversation'
      USING ERRCODE = '42501';
  END IF;

  UPDATE support_conversations SET
    status = 'HUMAN',
    assigned_admin_user_id = v_uid,
    escalated_at = COALESCE(escalated_at, now()),
    updated_at = now()
  WHERE id = p_conversation_id AND status <> 'CLOSED'
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found or already closed' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_row;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_takeover(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_takeover(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.support_admin_resolve(
  p_conversation_id uuid,
  p_resolution text DEFAULT NULL::text
)
RETURNS support_conversations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_row support_conversations;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may resolve a conversation'
      USING ERRCODE = '42501';
  END IF;

  UPDATE support_conversations SET
    status = 'RESOLVED',
    resolution = COALESCE(NULLIF(btrim(COALESCE(p_resolution, '')), ''), 'Resolved'),
    resolved_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id AND status <> 'CLOSED'
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found or already closed' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_row;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_admin_resolve(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_admin_resolve(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. The assistant's side. Called by the support function with the service key,
--    never from a browser, so it is granted to service_role only.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_ai_reply(
  p_conversation_id uuid,
  p_body text,
  p_escalate boolean DEFAULT false,
  p_summary text DEFAULT NULL::text,
  p_category text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_row support_conversations;
BEGIN
  SELECT * INTO v_row FROM support_conversations WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  -- Once a person owns the thread the assistant stays out of it.
  IF v_row.status IN ('HUMAN', 'RESOLVED', 'CLOSED') THEN
    RETURN;
  END IF;

  IF p_body IS NOT NULL AND length(btrim(p_body)) > 0 THEN
    INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
    VALUES (p_conversation_id, 'AI', NULL, left(btrim(p_body), 4000));
  END IF;

  IF COALESCE(p_escalate, false) THEN
    INSERT INTO support_messages (conversation_id, sender_role, sender_user_id, body)
    VALUES (
      p_conversation_id, 'SYSTEM', NULL,
      'A DairiQ team member has been asked to join this conversation.'
    );
  END IF;

  UPDATE support_conversations SET
    status = CASE WHEN COALESCE(p_escalate, false) THEN 'WAITING_HUMAN' ELSE status END,
    escalated_at = CASE WHEN COALESCE(p_escalate, false) THEN COALESCE(escalated_at, now()) ELSE escalated_at END,
    ai_summary = COALESCE(NULLIF(btrim(COALESCE(p_summary, '')), ''), ai_summary),
    category = COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), category),
    message_count = message_count
      + CASE WHEN p_body IS NOT NULL AND length(btrim(p_body)) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(p_escalate, false) THEN 1 ELSE 0 END,
    last_message_at = now(),
    updated_at = now()
  WHERE id = p_conversation_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_ai_reply(uuid, text, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_ai_reply(uuid, text, boolean, text, text) TO service_role;
