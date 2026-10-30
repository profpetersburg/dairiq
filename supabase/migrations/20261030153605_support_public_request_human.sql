/*
# A landing-page visitor can ask for a person too

Mirrors `support_request_human`, which authorises on `auth.uid()` and therefore
cannot serve someone who has no account. This one authorises on the visitor token
and refuses any conversation that belongs to a signed-in person, so the public
path can never move somebody else's ticket into the human queue.
*/

CREATE OR REPLACE FUNCTION public.support_public_request_human(
  p_conversation_id uuid,
  p_token_hash text,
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
  v_row support_conversations;
BEGIN
  IF v_hash IS NULL OR length(v_hash) < 32 THEN
    RAISE EXCEPTION 'A visitor token is required' USING ERRCODE = '22023';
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

  IF v_row.status NOT IN ('WAITING_HUMAN', 'HUMAN') THEN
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
    VALUES (p_conversation_id, NULL, 'USER', 'REQUESTED_HUMAN', p_reason);
  END IF;

  RETURN QUERY
  SELECT c.id, c.ticket_number, c.requester_role, c.category, c.status, c.priority,
         c.message_count, c.last_message_at, c.escalated_at, c.resolved_at,
         c.resolution, c.created_at,
         c.visitor_name, c.visitor_email, c.visitor_phone
  FROM support_conversations c WHERE c.id = p_conversation_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_public_request_human(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_public_request_human(uuid, text, text) TO anon, authenticated;
