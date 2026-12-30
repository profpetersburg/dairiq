/*
# Scope offline sync records to their owner and make the farm audit trail append-only

1. Security — `sync_idempotency`
- All four policies were `USING (true)` / `WITH CHECK (true)` and both client roles held
  full CRUD, so any signed-in user could read every other user's cached write responses
  or delete their keys so a queued offline operation replays twice.
- Adds an owner column defaulting to the authenticated user and scopes read and insert to
  that owner. Update and delete are revoked: the sync engine only reads and inserts.

2. New column
- `sync_idempotency.user_id` (uuid, defaults to `auth.uid()`): the account that recorded
  the idempotency key.

3. Security — `audit_log`
- The UPDATE and DELETE policies allowed any subscribed farm member to rewrite or erase
  the farm's change history. The application only inserts and reads, so those policies are
  dropped and the privileges revoked, leaving the audit trail append-only.
*/

ALTER TABLE public.sync_idempotency
  ADD COLUMN IF NOT EXISTS user_id uuid DEFAULT auth.uid();

CREATE INDEX IF NOT EXISTS sync_idempotency_user_id_idx ON public.sync_idempotency (user_id);

REVOKE ALL ON public.sync_idempotency FROM anon;
REVOKE UPDATE, DELETE ON public.sync_idempotency FROM authenticated;
GRANT SELECT, INSERT ON public.sync_idempotency TO authenticated;

DROP POLICY IF EXISTS "sync_idempotency_select" ON public.sync_idempotency;
DROP POLICY IF EXISTS "sync_idempotency_insert" ON public.sync_idempotency;
DROP POLICY IF EXISTS "sync_idempotency_update" ON public.sync_idempotency;
DROP POLICY IF EXISTS "sync_idempotency_delete" ON public.sync_idempotency;

CREATE POLICY "sync_idempotency_select" ON public.sync_idempotency
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "sync_idempotency_insert" ON public.sync_idempotency
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "audit_log_update" ON public.audit_log;
DROP POLICY IF EXISTS "audit_log_delete" ON public.audit_log;
DROP POLICY IF EXISTS "update_farm_audit_log" ON public.audit_log;
DROP POLICY IF EXISTS "delete_farm_audit_log" ON public.audit_log;

REVOKE UPDATE, DELETE ON public.audit_log FROM anon, authenticated;
GRANT SELECT, INSERT ON public.audit_log TO authenticated;
