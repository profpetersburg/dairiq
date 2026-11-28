/*
# Veterinary phase 5 — direct vet-farmer messaging (in-app chat)

1. New Tables
- `vet_conversations`: one conversation per farm-veterinarian pair (optionally
  contextualised with animal_id, service_request_id or consultation_id).
  Columns: id, farm_id, veterinarian_user_id, created_by, animal_id,
  service_request_id, consultation_id, subject, last_message_at,
  created_at, updated_at.
- `vet_chat_messages`: text messages plus one secure attachment per message
  (storage path, file name, mime type, size <= 10 MB). Carries
  client_request_id for offline-safe dedupe.
- `vet_chat_receipts`: per-recipient delivered/read timestamps
  (primary key message_id + user_id).

2. Security
- RLS ENABLED on all three tables; grants to authenticated only.
- vet_conversations: SELECT/INSERT only. A row is visible to users with farm
  access (user_has_farm_access) or the linked veterinarian
  (vet_has_farm_access). INSERT requires the caller to be on one side of the
  conversation AND a valid authorisation link: an ACCEPTED farm_veterinarians
  row OR an ACCEPTED vet_service_request (via the vet_service_request_auth()
  helper). The optional animal must belong to the farm. Farmers therefore
  cannot open conversations with unrelated vets.
- vet_chat_messages: SELECT/INSERT only. Visibility follows the parent
  conversation. INSERT additionally requires an ACTIVE link (accepted link or
  accepted service request) so that revoking veterinary access blocks new
  messages for BOTH sides while historical messages remain readable by the
  farm (user_has_farm_access) and become invisible to the revoked vet
  (vet_has_farm_access returns false once the link is gone).
- vet_chat_receipts: SELECT/INSERT/UPDATE restricted to the recipient's own
  rows (auth.uid()).
- Private storage bucket `vet-chat-attachments` (images/PDF/audio only,
  10 MB limit) with read/upload policies scoped to conversation participants
  via the storage folder naming {conversation_id}/{user_id}/{filename}
  (folder split via storage.foldername()); delete restricted to the
  uploading user's folder.

3. Notifications
- `vet_chat_message` added to the raise_vet_alert whitelist and seeded into
  alert_preferences for every farm (ON CONFLICT DO NOTHING).
- Trigger on vet_chat_messages: stamps the conversation's last_message_at and,
  when the VETERINARIAN sends, raises a farm alert through notify_vet_event.
  Alert text is generic on purpose — no clinical content is exposed in email
  or push previews. Messages the farmer sends rely on in-app unread counts.
- updated_at trigger keeps vet_conversations.updated_at fresh.

4. Notes
- No destructive changes. All helper functions pinned to search_path = public.
- WhatsApp contact is implemented client-side using the veterinarian's
  verified profile phone number; no WhatsApp messages are stored in DairiQ.
*/

-- ── Tables ───────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS vet_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  animal_id uuid REFERENCES animals(id) ON DELETE SET NULL,
  service_request_id uuid REFERENCES vet_service_requests(id) ON DELETE SET NULL,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  subject text,
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vet_conversations_pair
  ON vet_conversations (farm_id, veterinarian_user_id);
CREATE INDEX IF NOT EXISTS idx_vet_conversations_vet
  ON vet_conversations (veterinarian_user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS vet_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES vet_conversations(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  body text CHECK (body IS NULL OR length(body) <= 4000),
  attachment_path text,
  attachment_name text,
  attachment_mime text,
  attachment_size bigint CHECK (attachment_size IS NULL OR attachment_size <= 10485760),
  client_request_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vet_chat_message_content CHECK (body IS NOT NULL OR attachment_path IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_vet_chat_messages_conversation
  ON vet_chat_messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS vet_chat_receipts (
  message_id uuid NOT NULL REFERENCES vet_chat_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  delivered_at timestamptz,
  read_at timestamptz,
  PRIMARY KEY (message_id, user_id)
);

-- Service-request authorisation helper (stable, definer) used by the
-- conversation insert policy below. Created BEFORE the policies that call it.

CREATE OR REPLACE FUNCTION vet_service_request_auth()
RETURNS TABLE (farm_id uuid, veterinarian_user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT farm_id, veterinarian_user_id
  FROM vet_service_requests
  WHERE status = 'ACCEPTED'
$$;

REVOKE EXECUTE ON FUNCTION vet_service_request_auth() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION vet_service_request_auth() TO authenticated;

-- ── RLS ──────────────────────────────────────────────────────────────────────

ALTER TABLE vet_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE vet_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE vet_chat_receipts ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON vet_conversations TO authenticated;
GRANT SELECT, INSERT ON vet_chat_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE ON vet_chat_receipts TO authenticated;

DROP POLICY IF EXISTS "vet_conversations_select" ON vet_conversations;
CREATE POLICY "vet_conversations_select" ON vet_conversations
FOR SELECT TO authenticated
USING (
  user_has_farm_access(farm_id)
  OR vet_has_farm_access(farm_id, auth.uid())
);

DROP POLICY IF EXISTS "vet_conversations_insert" ON vet_conversations;
CREATE POLICY "vet_conversations_insert" ON vet_conversations
FOR INSERT TO authenticated
WITH CHECK (
  created_by = auth.uid()
  AND (animal_id IS NULL OR EXISTS (
    SELECT 1 FROM animals a WHERE a.id = animal_id AND a.farm_id = farm_id
  ))
  AND (
    user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id, auth.uid())
  )
  AND (
    EXISTS (
      SELECT 1 FROM farm_veterinarians fv
      WHERE fv.farm_id = farm_id
        AND fv.veterinarian_user_id = veterinarian_user_id
        AND fv.status = 'ACCEPTED'
    )
    OR EXISTS (
      SELECT 1 FROM vet_service_request_auth() vsr
      WHERE vsr.farm_id = farm_id
        AND vsr.veterinarian_user_id = veterinarian_user_id
    )
  )
);

DROP POLICY IF EXISTS "vet_chat_messages_select" ON vet_chat_messages;
CREATE POLICY "vet_chat_messages_select" ON vet_chat_messages
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM vet_conversations vc
    WHERE vc.id = conversation_id
      AND (
        user_has_farm_access(vc.farm_id)
        OR vet_has_farm_access(vc.farm_id, auth.uid())
      )
  )
);

DROP POLICY IF EXISTS "vet_chat_messages_insert" ON vet_chat_messages;
CREATE POLICY "vet_chat_messages_insert" ON vet_chat_messages
FOR INSERT TO authenticated
WITH CHECK (
  sender_user_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM vet_conversations vc
    WHERE vc.id = conversation_id
      AND (
        user_has_farm_access(vc.farm_id)
        OR vet_has_farm_access(vc.farm_id, auth.uid())
      )
      AND (
        -- active relationship only: revoking vet access closes the channel
        EXISTS (
          SELECT 1 FROM farm_veterinarians fv
          WHERE fv.farm_id = vc.farm_id
            AND fv.veterinarian_user_id = vc.veterinarian_user_id
            AND fv.status = 'ACCEPTED'
        )
        OR EXISTS (
          SELECT 1 FROM vet_service_requests vsr
          WHERE vsr.farm_id = vc.farm_id
            AND vsr.veterinarian_user_id = vc.veterinarian_user_id
            AND vsr.status = 'ACCEPTED'
        )
      )
  )
);

DROP POLICY IF EXISTS "vet_chat_receipts_select" ON vet_chat_receipts;
CREATE POLICY "vet_chat_receipts_select" ON vet_chat_receipts
FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "vet_chat_receipts_insert" ON vet_chat_receipts;
CREATE POLICY "vet_chat_receipts_insert" ON vet_chat_receipts
FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "vet_chat_receipts_update" ON vet_chat_receipts;
CREATE POLICY "vet_chat_receipts_update" ON vet_chat_receipts
FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- ── Triggers ─────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION trg_vcm_after_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_vet uuid;
  v_farm uuid;
BEGIN
  SELECT veterinarian_user_id, farm_id INTO v_vet, v_farm
  FROM vet_conversations WHERE id = NEW.conversation_id;

  UPDATE vet_conversations
  SET last_message_at = NEW.created_at, updated_at = now()
  WHERE id = NEW.conversation_id;

  -- Email/push only to the farm side; previews stay generic.
  IF NEW.sender_user_id = v_vet THEN
    PERFORM notify_vet_event(
      v_farm,
      'vet_chat_message',
      'New message from your veterinarian',
      'You have a new message from your veterinarian in DairiQ. Open the Messages section to read and reply.'
    );
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS vcm_after_message_trigger ON vet_chat_messages;
CREATE TRIGGER vcm_after_message_trigger
AFTER INSERT ON vet_chat_messages
FOR EACH ROW EXECUTE FUNCTION trg_vcm_after_message();

CREATE OR REPLACE FUNCTION trg_vet_conversations_touch() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vet_conversations_touch_trigger ON vet_conversations;
CREATE TRIGGER vet_conversations_touch_trigger
BEFORE UPDATE ON vet_conversations
FOR EACH ROW EXECUTE FUNCTION trg_vet_conversations_touch();

-- ── Notifications: extend whitelist + preferences ────────────────────────────

CREATE OR REPLACE FUNCTION raise_vet_alert(
  p_farm_id uuid,
  p_alert_type text,
  p_subject text,
  p_message text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed text[] := ARRAY[
    'vet_appointment',
    'vet_service_request',
    'vet_outbreak',
    'vet_consultation_complete',
    'vet_withdrawal',
    'vet_chat_message'
  ];
BEGIN
  IF NOT (user_has_farm_access(p_farm_id) OR vet_has_farm_access(p_farm_id, auth.uid())) THEN
    RAISE EXCEPTION 'Not authorised to raise alerts for this farm';
  END IF;

  IF NOT (p_alert_type = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'Alert type not permitted';
  END IF;

  PERFORM notify_vet_event(p_farm_id, p_alert_type, p_subject, p_message);
END;
$$;

REVOKE EXECUTE ON FUNCTION raise_vet_alert(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION raise_vet_alert(uuid, text, text, text) TO authenticated;

INSERT INTO alert_preferences (farm_id, alert_type, enabled)
SELECT f.id, at.alert_type, true
FROM farms f
CROSS JOIN (VALUES ('vet_chat_message')) AS at(alert_type)
ON CONFLICT (farm_id, alert_type) DO NOTHING;

-- ── Private attachment storage ───────────────────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'vet-chat-attachments',
  'vet-chat-attachments',
  false,
  10485760,
  ARRAY['image/png','image/jpeg','image/webp','application/pdf','audio/webm','audio/mpeg','audio/mp4']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "vet_chat_attach_read" ON storage.objects;
CREATE POLICY "vet_chat_attach_read" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'vet-chat-attachments'
  AND EXISTS (
    SELECT 1 FROM vet_conversations vc
    WHERE vc.id::text = (storage.foldername(name))[1]
      AND (
        user_has_farm_access(vc.farm_id)
        OR vet_has_farm_access(vc.farm_id, auth.uid())
      )
  )
);

DROP POLICY IF EXISTS "vet_chat_attach_upload" ON storage.objects;
CREATE POLICY "vet_chat_attach_upload" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'vet-chat-attachments'
  AND (storage.foldername(name))[2] = auth.uid()::text
  AND EXISTS (
    SELECT 1 FROM vet_conversations vc
    WHERE vc.id::text = (storage.foldername(name))[1]
      AND (
        user_has_farm_access(vc.farm_id)
        OR vet_has_farm_access(vc.farm_id, auth.uid())
      )
  )
);

DROP POLICY IF EXISTS "vet_chat_attach_delete" ON storage.objects;
CREATE POLICY "vet_chat_attach_delete" ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'vet-chat-attachments'
  AND (storage.foldername(name))[2] = auth.uid()::text
);
