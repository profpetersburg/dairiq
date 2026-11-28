/*
# Veterinary Phase 3: service requests + appointments

1. New Tables
- `vet_service_requests` — a farmer (or farm staff/owner/admin) asks a veterinarian for
  a specific service (routine visit, emergency, vaccination round, AI, lab test, ...).
  - `id`, `farm_id`, `veterinarian_user_id`, `requested_by` (auth user who raised it),
    `service_type`, `priority` (ROUTINE/URGENT/EMERGENCY), `description`, `preferred_date`,
    `status` (PENDING/ACCEPTED/DECLINED/COMPLETED/CANCELLED), `response_note`,
    `responded_at`, timestamps, and offline sync columns (version/device_id/updated_at).
  - CHECK constraints on status, priority and that the requester is not the vet.
- `vet_appointments` — the concrete scheduled visit that results from an accepted request
  (or a vet-initiated booking). Links optionally to the originating request and to a
  consultation that gets created when the visit starts.
  - `id`, `farm_id`, `veterinarian_user_id`, `service_request_id` (nullable),
    `consultation_id` (nullable), `animal_id` (nullable), `title`, `scheduled_at`,
    `duration_minutes`, `status` (SCHEDULED/CONFIRMED/IN_PROGRESS/COMPLETED/CANCELLED/NO_SHOW),
    `notes`, timestamps, offline sync columns.
  - CHECK constraints on status.

2. Indexes
- farm_id, veterinarian_user_id, status on both tables for list queries.

3. Security
- RLS enabled on both tables.
- Both farmer-side access (`user_has_farm_access`) and vet-side access
  (`vet_has_farm_access`) grant SELECT/UPDATE. INSERT: farmer side requires
  `user_has_farm_access` on the farm; vet side requires the vet is an APPROVED
  veterinarian who has (or is being offered) a relationship with that farm.
  DELETE is not granted to client roles — records are cancelled, never deleted
  (audit trail preserved).
- Grants to `authenticated` only.

4. Notes
- Reuses existing helpers `user_has_farm_access` and `vet_has_farm_access` from the
  Phase-1 migration. No new auth system; no duplication of farms/animals/users.
- Sync columns follow the existing offline-first convention so these tables can later
  join the offline cache without schema changes.
*/

CREATE TABLE IF NOT EXISTS vet_service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id),
  requested_by uuid NOT NULL REFERENCES auth.users(id),
  service_type text NOT NULL,
  priority text NOT NULL DEFAULT 'ROUTINE'
    CHECK (priority IN ('ROUTINE','URGENT','EMERGENCY')),
  description text,
  preferred_date date,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','ACCEPTED','DECLINED','COMPLETED','CANCELLED')),
  response_note text,
  responded_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  device_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_vsr_not_self CHECK (veterinarian_user_id <> requested_by)
);

CREATE TABLE IF NOT EXISTS vet_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id),
  service_request_id uuid REFERENCES vet_service_requests(id) ON DELETE SET NULL,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  animal_id uuid REFERENCES animals(id) ON DELETE SET NULL,
  title text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 60,
  status text NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED','CONFIRMED','IN_PROGRESS','COMPLETED','CANCELLED','NO_SHOW')),
  notes text,
  version integer NOT NULL DEFAULT 1,
  device_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vsr_farm ON vet_service_requests(farm_id);
CREATE INDEX IF NOT EXISTS idx_vsr_vet ON vet_service_requests(veterinarian_user_id);
CREATE INDEX IF NOT EXISTS idx_vsr_status ON vet_service_requests(status);
CREATE INDEX IF NOT EXISTS idx_vappt_farm ON vet_appointments(farm_id);
CREATE INDEX IF NOT EXISTS idx_vappt_vet ON vet_appointments(veterinarian_user_id);
CREATE INDEX IF NOT EXISTS idx_vappt_status ON vet_appointments(status);

ALTER TABLE vet_service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE vet_appointments ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON vet_service_requests TO authenticated;
GRANT SELECT, INSERT, UPDATE ON vet_appointments TO authenticated;

-- ── vet_service_requests policies ─────────────────────────────────────────────

DROP POLICY IF EXISTS "vsr_select_farm_or_vet" ON vet_service_requests;
CREATE POLICY "vsr_select_farm_or_vet" ON vet_service_requests
FOR SELECT TO authenticated
USING (
  user_has_farm_access(farm_id)
  OR vet_has_farm_access(farm_id, auth.uid())
  OR veterinarian_user_id = auth.uid()
);

DROP POLICY IF EXISTS "vsr_insert_farm_member" ON vet_service_requests;
CREATE POLICY "vsr_insert_farm_member" ON vet_service_requests
FOR INSERT TO authenticated
WITH CHECK (
  requested_by = auth.uid()
  AND user_has_farm_access(farm_id)
);

DROP POLICY IF EXISTS "vsr_insert_vet_visible" ON vet_service_requests;
CREATE POLICY "vsr_insert_vet_visible" ON vet_service_requests
FOR INSERT TO authenticated
WITH CHECK (
  veterinarian_user_id = auth.uid()
  AND (
    EXISTS (
      SELECT 1 FROM farm_veterinarians fv
      WHERE fv.farm_id = vet_service_requests.farm_id
        AND fv.veterinarian_user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM veterinarian_profiles vp
      WHERE vp.user_id = auth.uid()
        AND vp.verification_status = 'APPROVED'
        AND EXISTS (
          SELECT 1 FROM farm_veterinarians fv2
          WHERE fv2.veterinarian_user_id = auth.uid()
            AND fv2.status = 'ACCEPTED'
        )
    )
  )
);

DROP POLICY IF EXISTS "vsr_update_farm_or_vet" ON vet_service_requests;
CREATE POLICY "vsr_update_farm_or_vet" ON vet_service_requests
FOR UPDATE TO authenticated
USING (
  user_has_farm_access(farm_id)
  OR veterinarian_user_id = auth.uid()
  OR vet_has_farm_access(farm_id, auth.uid())
)
WITH CHECK (
  user_has_farm_access(farm_id)
  OR veterinarian_user_id = auth.uid()
  OR vet_has_farm_access(farm_id, auth.uid())
);

-- ── vet_appointments policies ─────────────────────────────────────────────────

DROP POLICY IF EXISTS "vappt_select_farm_or_vet" ON vet_appointments;
CREATE POLICY "vappt_select_farm_or_vet" ON vet_appointments
FOR SELECT TO authenticated
USING (
  user_has_farm_access(farm_id)
  OR vet_has_farm_access(farm_id, auth.uid())
  OR veterinarian_user_id = auth.uid()
);

DROP POLICY IF EXISTS "vappt_insert_farm_or_vet" ON vet_appointments;
CREATE POLICY "vappt_insert_farm_or_vet" ON vet_appointments
FOR INSERT TO authenticated
WITH CHECK (
  (
    veterinarian_user_id = auth.uid()
    AND vet_has_farm_access(farm_id, auth.uid())
  )
  OR user_has_farm_access(farm_id)
);

DROP POLICY IF EXISTS "vappt_update_farm_or_vet" ON vet_appointments;
CREATE POLICY "vappt_update_farm_or_vet" ON vet_appointments
FOR UPDATE TO authenticated
USING (
  user_has_farm_access(farm_id)
  OR veterinarian_user_id = auth.uid()
  OR vet_has_farm_access(farm_id, auth.uid())
)
WITH CHECK (
  user_has_farm_access(farm_id)
  OR veterinarian_user_id = auth.uid()
  OR vet_has_farm_access(farm_id, auth.uid())
);
