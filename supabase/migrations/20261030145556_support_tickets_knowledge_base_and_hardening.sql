/*
# Support tickets, knowledge base, personalisation and hardening

## Why

The support chat already exists: one thread per person, an assistant that answers
first, and a platform inbox a human can take over from. What it lacks is the
machinery the DairiQ support process needs:

1. A real ticket - a number, a priority, the reason it was escalated, and what was
   already tried - so a colleague picks it up with context instead of re-reading.
2. An editable knowledge base, so approved answers live in the database and the
   assistant is not relying on prompt text alone.
3. Internal notes and an audit log, so what the team did is recorded and never
   visible to the person who asked.
4. Personalisation - the assistant is told who it is speaking to (role, business,
   verification state) so it stops asking for facts DairiQ already holds.
5. Abuse protection - a per-person rate limit on messages.

## Access control change

Support is now read ONLY through functions. `SELECT` on `support_conversations`
and `support_messages` is revoked from `authenticated` and the two table policies
are dropped, because the tables now carry internal columns (`internal_notes`,
`troubleshooting_log`) that the person who opened the ticket must never receive.
Row level security stays enabled, so with no policy and no grant the tables are
closed to the browser, and every read goes through a function that returns an
explicit, safe column list.

## New tables

- `support_knowledge_articles` - the editable knowledge base. Administrators write
  it; the assistant reads approved articles matching the asker's role.
- `support_audit_log` - every AI reply, escalation, takeover, assignment, status
  change and note, for the "log AI responses, escalations and human interventions"
  requirement. Administrators read it through a function.

## New columns on support_conversations

All added with defaults, so existing rows are valid and nothing is dropped or
retyped.

- `ticket_number` - human-quotable reference, e.g. DQ-000042.
- `priority` - CRITICAL, HIGH, MEDIUM, LOW.
- `escalated_reason` - why the assistant handed over.
- `troubleshooting_log` - the steps already attempted, so nobody repeats them.
- `internal_notes` - staff-only notes.
- `first_response_at`, `resolved_by` - for ageing and accountability.
*/

-- ---------------------------------------------------------------------------
-- 1. Ticket columns
-- ---------------------------------------------------------------------------

ALTER TABLE public.support_conversations
  ADD COLUMN IF NOT EXISTS ticket_number text,
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'MEDIUM',
  ADD COLUMN IF NOT EXISTS escalated_reason text,
  ADD COLUMN IF NOT EXISTS troubleshooting_log text,
  ADD COLUMN IF NOT EXISTS internal_notes text,
  ADD COLUMN IF NOT EXISTS first_response_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- A monotonic sequence, so a ticket number is unique without a race.
CREATE SEQUENCE IF NOT EXISTS public.support_ticket_seq START 1001;

CREATE OR REPLACE FUNCTION public.support_next_ticket_number()
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path TO 'public'
AS $function$
  SELECT 'DQ-' || lpad(nextval('public.support_ticket_seq')::text, 6, '0');
$function$;

REVOKE EXECUTE ON FUNCTION public.support_next_ticket_number() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_next_ticket_number() TO service_role;

-- Number the threads that already exist, in the order they were opened.
DO $$
DECLARE
  v_row record;
BEGIN
  FOR v_row IN
    SELECT id FROM public.support_conversations
    WHERE ticket_number IS NULL
    ORDER BY created_at ASC
  LOOP
    UPDATE public.support_conversations
    SET ticket_number = public.support_next_ticket_number()
    WHERE id = v_row.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_support_conversations_ticket_number
  ON public.support_conversations (ticket_number)
  WHERE ticket_number IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'support_conversations_priority_check'
  ) THEN
    ALTER TABLE public.support_conversations
      ADD CONSTRAINT support_conversations_priority_check
      CHECK (priority IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW'));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Knowledge base
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.support_knowledge_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  summary text,
  body text NOT NULL,
  category text NOT NULL DEFAULT 'OTHER',
  audience text NOT NULL DEFAULT 'ALL',
  keywords text[] NOT NULL DEFAULT '{}',
  is_published boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_knowledge_audience_check
    CHECK (audience IN ('ALL', 'FARM', 'SUPPLIER', 'DRIVER', 'ADMIN')),
  CONSTRAINT support_knowledge_category_check
    CHECK (category IN (
      'ACCOUNT', 'FARM', 'MARKETPLACE', 'ORDERS', 'PAYMENTS',
      'PAYOUTS', 'SUBSCRIPTIONS', 'TECHNICAL', 'DATA', 'OTHER'
    ))
);

COMMENT ON TABLE public.support_knowledge_articles IS
  'Approved support answers, maintained by administrators and read by the assistant.';
COMMENT ON COLUMN public.support_knowledge_articles.audience IS
  'Which kind of user the article is written for. ALL means everyone.';

CREATE INDEX IF NOT EXISTS idx_support_knowledge_lookup
  ON public.support_knowledge_articles (is_published, audience, sort_order);

ALTER TABLE public.support_knowledge_articles ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. Audit log
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.support_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_audit_actor_role_check
    CHECK (actor_role IN ('USER', 'AI', 'ADMIN', 'SYSTEM'))
);

CREATE INDEX IF NOT EXISTS idx_support_audit_thread
  ON public.support_audit_log (conversation_id, created_at DESC);

ALTER TABLE public.support_audit_log ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 4. Close the tables to the browser; everything is read through a function
-- ---------------------------------------------------------------------------

REVOKE SELECT ON public.support_conversations FROM authenticated;
REVOKE SELECT ON public.support_messages FROM authenticated;
REVOKE ALL ON public.support_knowledge_articles FROM anon, authenticated;
REVOKE ALL ON public.support_audit_log FROM anon, authenticated;

DROP POLICY IF EXISTS "select_own_support_conversations" ON public.support_conversations;
DROP POLICY IF EXISTS "select_own_support_messages" ON public.support_messages;

-- ---------------------------------------------------------------------------
-- 5. Personalisation: who is asking, and what DairiQ already knows about them
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_profile(p_context text DEFAULT NULL::text)
RETURNS TABLE(
  user_id uuid,
  full_name text,
  email text,
  phone text,
  role text,
  business_name text,
  town text,
  county text,
  status text,
  member_since timestamptz,
  context text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_supplier_id uuid;
  v_name text;
  v_email text;
  v_phone text;
  v_created timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in' USING ERRCODE = '42501';
  END IF;

  SELECT
    u.raw_user_meta_data->>'full_name',
    u.email,
    COALESCE(u.raw_user_meta_data->>'phone', u.phone),
    u.created_at
  INTO v_name, v_email, v_phone, v_created
  FROM auth.users u WHERE u.id = v_uid;

  -- A supplier account is the strongest signal, so it is tested first.
  v_supplier_id := current_supplier_id();

  IF v_supplier_id IS NOT NULL THEN
    RETURN QUERY
    SELECT
      v_uid,
      COALESCE(NULLIF(btrim(COALESCE(s.contact_person, '')), ''), v_name),
      COALESCE(NULLIF(btrim(COALESCE(s.contact_email, '')), ''), v_email),
      COALESCE(NULLIF(btrim(COALESCE(s.contact_phone, '')), ''), v_phone),
      'SUPPLIER'::text,
      COALESCE(s.trading_name, s.legal_name),
      s.town,
      s.county,
      s.status,
      v_created,
      p_context
    FROM suppliers s WHERE s.id = v_supplier_id;
    RETURN;
  END IF;

  IF current_driver_id() IS NOT NULL THEN
    RETURN QUERY
    SELECT
      v_uid,
      COALESCE(d.full_name, v_name),
      COALESCE(d.email, v_email),
      COALESCE(d.phone, v_phone),
      'DRIVER'::text,
      d.full_name,
      d.base_town,
      d.base_county,
      d.verification_status,
      v_created,
      p_context
    FROM delivery_drivers d WHERE d.user_id = v_uid;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.user_id = v_uid AND fm.status = 'ACTIVE'
  ) THEN
    RETURN QUERY
    SELECT
      v_uid,
      v_name,
      v_email,
      v_phone,
      'FARM'::text,
      f.name,
      f.location,
      NULL::text,
      fm.status,
      v_created,
      p_context
    FROM farm_memberships fm
    JOIN farms f ON f.id = fm.farm_id
    WHERE fm.user_id = v_uid AND fm.status = 'ACTIVE'
    ORDER BY fm.created_at ASC
    LIMIT 1;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    v_uid, v_name, v_email, v_phone, 'OTHER'::text,
    NULL::text, NULL::text, NULL::text, NULL::text, v_created, p_context;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_profile(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_profile(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. The knowledge base, as the assistant sees it: approved and role-matched
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_kb_for_role(p_audience text)
RETURNS TABLE(
  slug text,
  title text,
  summary text,
  body text,
  category text,
  audience text,
  keywords text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    a.slug, a.title, a.summary, a.body, a.category, a.audience, a.keywords
  FROM support_knowledge_articles a
  WHERE a.is_published
    AND a.audience IN ('ALL', COALESCE(p_audience, 'ALL'))
  ORDER BY a.sort_order ASC, a.title ASC
  LIMIT 40;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_kb_for_role(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_kb_for_role(text) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Rate limiting on the person's own messages
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_rate_limit_ok(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_recent integer;
  v_daily integer;
BEGIN
  SELECT count(*) INTO v_recent
  FROM support_messages m
  WHERE m.sender_user_id = v_uid
    AND m.sender_role = 'USER'
    AND m.created_at > now() - interval '1 minute';

  IF v_recent >= 15 THEN
    RAISE EXCEPTION 'You are sending messages too quickly. Please wait a moment.'
      USING ERRCODE = '54000';
  END IF;

  SELECT count(*) INTO v_daily
  FROM support_messages m
  WHERE m.sender_user_id = v_uid
    AND m.sender_role = 'USER'
    AND m.created_at > now() - interval '24 hours';

  IF v_daily >= 300 THEN
    RAISE EXCEPTION 'You have reached the daily limit for support messages. Please try again tomorrow.'
      USING ERRCODE = '54000';
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_rate_limit_ok(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_rate_limit_ok(uuid) TO authenticated;
