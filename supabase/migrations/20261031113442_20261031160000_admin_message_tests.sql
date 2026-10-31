/*
# Admin message test log

## Purpose
Platform admins need to prove the SMS and email paths actually work — before a real
customer hits a broken provider, a wrong sender address, or a phone number that gets
mangled on the way out. A test must be runnable on demand, and its outcome must survive
a page refresh, so every test result is recorded here rather than only shown in a toast.

## Shape
`admin_message_tests` is an append-only log. One row = one test message attempted by one
platform admin.

- `channel` is SMS or EMAIL.
- `recipient_address` is the number or address as handed to the provider, after
  normalisation, so a support person can see exactly what was dialled.
- `status` is SENT | FAILED | SKIPPED. `SKIPPED` means the provider is not configured —
  not an error by itself, and not something to retry forever.
- `provider` names the upstream service (twilio / resend); `provider_ref` holds the
  upstream id when the provider returned one.
- `error` holds the provider's own message, which is what makes a failure actionable.

## Access
Readable only by platform admins. No client role can insert, update or delete: rows are
written by the `admin-test-message` edge function running as `service_role`, which is the
only role granted INSERT. This keeps the log trustworthy — an admin cannot edit their own
test history from the browser.

## Retention
Nothing prunes this table. It is a low-volume record of explicit human actions, unlike
`marketplace_notifications` which carries every automated send.
*/

CREATE TABLE IF NOT EXISTS public.admin_message_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL,
  recipient_address text NOT NULL,
  body text NOT NULL,
  subject text,
  provider text,
  provider_ref text,
  status text NOT NULL DEFAULT 'FAILED',
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_message_tests_channel_check CHECK (channel IN ('SMS', 'EMAIL')),
  CONSTRAINT admin_message_tests_status_check CHECK (status IN ('SENT', 'FAILED', 'SKIPPED'))
);

CREATE INDEX IF NOT EXISTS idx_admin_message_tests_recent
  ON public.admin_message_tests (created_at DESC);

ALTER TABLE public.admin_message_tests ENABLE ROW LEVEL SECURITY;

-- Platform admins may review the history. Nothing else is permitted: the write path is
-- the edge function on the service-role key, so no client policy grants INSERT.
DROP POLICY IF EXISTS "admin_message_tests_select" ON public.admin_message_tests;
CREATE POLICY "admin_message_tests_select" ON public.admin_message_tests FOR SELECT
  TO authenticated
  USING (is_platform_admin());

DROP POLICY IF EXISTS "admin_message_tests_insert" ON public.admin_message_tests;
CREATE POLICY "admin_message_tests_insert" ON public.admin_message_tests FOR INSERT
  TO authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS "admin_message_tests_update" ON public.admin_message_tests;
CREATE POLICY "admin_message_tests_update" ON public.admin_message_tests FOR UPDATE
  TO authenticated
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS "admin_message_tests_delete" ON public.admin_message_tests;
CREATE POLICY "admin_message_tests_delete" ON public.admin_message_tests FOR DELETE
  TO authenticated
  USING (false);

GRANT SELECT ON public.admin_message_tests TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.admin_message_tests FROM authenticated;
REVOKE ALL ON public.admin_message_tests FROM anon;

-- The edge function writes rows with the service-role key, which bypasses row level
-- security but still needs the table privilege.
GRANT SELECT, INSERT ON public.admin_message_tests TO service_role;

-- ---------------------------------------------------------------------------
-- Recent test history for the admin console.
-- Reads through the edge function's service-role key, then filters by caller in the
-- function itself; this helper exists so the console does not need a privileged key.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_message_test_log(p_limit integer DEFAULT 20)
RETURNS TABLE (
  id uuid,
  channel text,
  recipient_address text,
  status text,
  provider text,
  provider_ref text,
  error text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_limit integer;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin access required'
      USING ERRCODE = '42501';
  END IF;

  v_limit := least(greatest(coalesce(p_limit, 20), 1), 100);

  RETURN QUERY
  SELECT t.id, t.channel, t.recipient_address, t.status,
         t.provider, t.provider_ref, t.error, t.created_at
  FROM admin_message_tests t
  ORDER BY t.created_at DESC
  LIMIT v_limit;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_message_test_log(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_message_test_log(integer) TO authenticated;
