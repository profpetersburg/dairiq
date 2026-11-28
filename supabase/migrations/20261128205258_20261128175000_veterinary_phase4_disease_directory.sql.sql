/*
# Veterinary Phase 4: disease incidents + vet directory view

1. New Table
- `animal_disease_incidents` — outbreak / notifiable-disease tracking per farm.
  - `id`, `farm_id`, `disease_name`, `reported_at`, `first_detected_on` (date),
    `severity` (WATCH/OUTBREAK/RESOLVED), `status` (OPEN/UNDER_CONTROL/RESOLVED),
    `affected_count`, `animal_ids` (uuid[] of affected animals), `symptoms`,
    `reporting_veterinarian_user_id` (nullable; vet who confirmed), `notified_authorities` (bool),
    `notes`, timestamps, offline sync columns (version/device_id/updated_at).
  - CHECK on severity/status.

2. New View
- `veterinarian_directory` — public, minimal directory of APPROVED vets for farmers to
  discover and connect with. Exposes ONLY: user_id, full_name, county, sub_county, town,
  specialisation, years_experience, areas_of_practice, services_offered,
  emergency_available, consultation_fee, photo_path. Explicitly excludes phone,
  registration number, bio and review internals. security_invoker = off so that
  farmers (any authenticated role) can read approved vets' directory info without RLS
  access to the underlying profile rows.

3. Indexes
- farm_id, status, reported_at on animal_disease_incidents.

4. Security
- RLS enabled on animal_disease_incidents. SELECT/INSERT/UPDATE for farm-side access
  (user_has_farm_access) OR vets with farm access (vet_has_farm_access); INSERT also
  allowed for the reporting vet. DELETE not granted (incidents are resolved, not erased).
- Grants to authenticated. Directory view granted to authenticated (and anon so the
  public join page can show approved vets; the view exposes directory-only columns).
*/

CREATE TABLE IF NOT EXISTS animal_disease_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  disease_name text NOT NULL,
  reported_at timestamptz NOT NULL DEFAULT now(),
  first_detected_on date,
  severity text NOT NULL DEFAULT 'WATCH' CHECK (severity IN ('WATCH','OUTBREAK','RESOLVED')),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','UNDER_CONTROL','RESOLVED')),
  affected_count integer NOT NULL DEFAULT 0,
  animal_ids uuid[],
  symptoms text,
  reporting_veterinarian_user_id uuid REFERENCES auth.users(id),
  notified_authorities boolean NOT NULL DEFAULT false,
  notes text,
  version integer NOT NULL DEFAULT 1,
  device_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_adi_farm ON animal_disease_incidents(farm_id);
CREATE INDEX IF NOT EXISTS idx_adi_status ON animal_disease_incidents(status);
CREATE INDEX IF NOT EXISTS idx_adi_reported ON animal_disease_incidents(reported_at);

ALTER TABLE animal_disease_incidents ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON animal_disease_incidents TO authenticated;

DROP POLICY IF EXISTS "adi_select_farm_or_vet" ON animal_disease_incidents;
CREATE POLICY "adi_select_farm_or_vet" ON animal_disease_incidents
FOR SELECT TO authenticated
USING (
  user_has_farm_access(farm_id)
  OR vet_has_farm_access(farm_id, auth.uid())
);

DROP POLICY IF EXISTS "adi_insert_farm_or_vet" ON animal_disease_incidents;
CREATE POLICY "adi_insert_farm_or_vet" ON animal_disease_incidents
FOR INSERT TO authenticated
WITH CHECK (
  user_has_farm_access(farm_id)
  OR vet_has_farm_access(farm_id, auth.uid())
);

DROP POLICY IF EXISTS "adi_update_farm_or_vet" ON animal_disease_incidents;
CREATE POLICY "adi_update_farm_or_vet" ON animal_disease_incidents
FOR UPDATE TO authenticated
USING (
  user_has_farm_access(farm_id)
  OR vet_has_farm_access(farm_id, auth.uid())
)
WITH CHECK (
  user_has_farm_access(farm_id)
  OR vet_has_farm_access(farm_id, auth.uid())
);

-- ── Veterinarian directory (approved vets only, minimal columns) ─────────────

DROP VIEW IF EXISTS veterinarian_directory;
CREATE VIEW veterinarian_directory AS
SELECT
  vp.user_id,
  vp.full_name,
  vp.county,
  vp.sub_county,
  vp.town,
  vp.specialisation,
  vp.years_experience,
  vp.areas_of_practice,
  vp.services_offered,
  vp.emergency_available,
  vp.consultation_fee,
  vp.photo_path
FROM veterinarian_profiles vp
WHERE vp.verification_status = 'APPROVED';

GRANT SELECT ON veterinarian_directory TO authenticated, anon;
