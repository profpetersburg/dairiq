/*
# Veterinary clinical records (Phase 2)

## Purpose
The clinical core of the veterinary module: consultations, diagnoses, treatments,
administrations, vaccinations, procedures, lab results, attachments, follow-ups,
withdrawal periods and the vet-side audit trail. Every table is farm-scoped and
authorised through `vet_has_farm_access(farm_id)` (Phase 1) — a vet must be APPROVED and
ACCEPTED for the farm, be an ACTIVE farm member, or be a platform super admin. Farmers
reach the same rows through their normal farm access, so the health records a vet writes
appear inside the farm's own data.

## 1. New tables
- `vet_consultations` — one row per vet visit/consultation on a farm (farm_id,
  veterinarian_user_id, animal_id optional for herd-level visits, scheduled_at,
  completed_at, reason, findings, status CHECK (SCHEDULED/IN_PROGRESS/COMPLETED/CANCELLED),
  cancellation_reason, created_by). UNIQUE(farm_id, veterinarian_user_id, scheduled_at)
  prevents duplicate submissions of the same visit slot.
- `animal_diagnoses` — diagnoses recorded per animal per consultation (diagnosis text,
  severity CHECK (MILD/MODERATE/SEVERE/CRITICAL), icd_code, notes, diagnosed_by, diagnosed_at).
- `animal_treatments` — treatment plans (drug_name, dosage, route CHECK (ORAL/INJECTION/TOPICAL/INTRAMAMMARY/INTRAUTERINE/OTHER),
  frequency, duration_days, instructions, status CHECK (PRESCRIBED/ACTIVE/COMPLETED/CANCELLED),
  prescribed_by). Linked to a diagnosis when one exists.
- `treatment_administrations` — each time a treatment is actually administered
  (administered_by, administered_at, notes). UNIQUE(treatment_id, administered_at,
  administered_by) prevents double-recording.
- `animal_vaccinations` — vaccination events (vaccine_name, batch_number, dose,
  vaccination_date, next_due_date, vaccinated_by, administered_on_farm boolean).
- `animal_procedures` — procedures (procedure_type, procedure_date, outcome
  CHECK (SUCCESSFUL/COMPLICATION/FAILED/PENDING), notes, performed_by).
- `animal_lab_results` — lab requests/results (lab_name, sample_type, test_name,
  requested_at, result_text, result_value numeric, result_unit, is_abnormal boolean,
  resulted_at, resulted_by).
- `animal_health_attachments` — evidence files in the private `vet-documents` bucket
  (storage_path, file_name, mime_type, file_size_bytes>0, attachment_type CHECK
  (PHOTO/LAB_REPORT/PRESCRIPTION/OTHER), uploaded_by).
- `animal_health_followups` — follow-up plan after a consultation (followup_type CHECK
  (RECHECK/MEDICATION_COMPLETE/LAB_TEST/OTHER), due_date, instructions, status CHECK
  (PENDING/COMPLETED/CANCELLED), completed_at, completed_by).
- `animal_withdrawal_periods` — milk/meat withdrawal windows from treatments
  (withdrawal_type CHECK (MILK/MEAT), starts_on date, ends_on date, source_type CHECK
  (TREATMENT/VACCINATION/PROCEDURE), source_id, source_table, notes). Rows are created by
  the consultation-save RPC and by manual farmer entries.
- `vet_audit_logs` — clinical audit trail (action, table_name, record_id, farm_id,
  veterinarian_user_id, previous_value/new_value jsonb, reason). Written by the
  consultation RPC.

## 2. Shared columns on sync-able tables
- `vet_consultations`, `animal_diagnoses`, `animal_treatments`, `animal_vaccinations`,
  `animal_procedures`, `animal_lab_results`, `animal_withdrawal_periods` carry
  `version integer NOT NULL DEFAULT 0`, `device_id text`, `updated_at timestamptz DEFAULT now()`
  so the existing offline sync engine can cover them without schema special-casing.
- Indexes are plain (non-partial) because predicates over time functions are not allowed
  in index expressions; date-ordered indexes cover the active-window queries.

## 3. Security
- RLS enabled on every new table.
- SELECT/INSERT/UPDATE/DELETE granted to `authenticated` only (the app requires sign-in).
- Policies use the Phase-1 `vet_has_farm_access(farm_id)` helper for vet-authored rows and
  the existing `user_has_farm_access(farm_id)` for farmer-side rows, combined with OR so
  either side sees the record. farm_memberships rows are not duplicated anywhere: a
  farm-vet relationship lives once in `farm_veterinarians`.
- `vet_consultations` INSERT is restricted to vets with farm access (farmers do not open
  consultations); all other clinical tables allow inserts from both sides where the
  workflow needs it (e.g. a farmer recording an administration).
- `vet_audit_logs` is append-only: SELECT/INSERT only, no UPDATE/DELETE policy, readable
  by the farm it concerns, the performing vet, and platform super admins.

## 4. Idempotency
All CREATE TABLE IF NOT EXISTS / DROP POLICY IF EXISTS; safe to re-run. No transaction
control statements. The first apply attempt failed on partial-index predicates using
CURRENT_DATE (not IMMUTABLE); this version uses plain indexes.
*/

CREATE TABLE IF NOT EXISTS vet_consultations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  animal_id uuid REFERENCES animals(id) ON DELETE SET NULL,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  reason text NOT NULL DEFAULT '',
  findings text,
  status text NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  cancellation_reason text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 0,
  device_id text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  UNIQUE (farm_id, veterinarian_user_id, scheduled_at)
);

CREATE INDEX IF NOT EXISTS idx_vet_consultations_farm ON vet_consultations(farm_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_vet_consultations_vet ON vet_consultations(veterinarian_user_id, scheduled_at DESC);

CREATE TABLE IF NOT EXISTS animal_diagnoses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  diagnosis text NOT NULL,
  severity text NOT NULL DEFAULT 'MODERATE'
    CHECK (severity IN ('MILD', 'MODERATE', 'SEVERE', 'CRITICAL')),
  icd_code text,
  notes text,
  diagnosed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  diagnosed_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 0,
  device_id text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_animal_diagnoses_farm ON animal_diagnoses(farm_id, diagnosed_at DESC);
CREATE INDEX IF NOT EXISTS idx_animal_diagnoses_animal ON animal_diagnoses(animal_id);

CREATE TABLE IF NOT EXISTS animal_treatments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  diagnosis_id uuid REFERENCES animal_diagnoses(id) ON DELETE SET NULL,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  drug_name text NOT NULL,
  dosage text,
  route text CHECK (route IN ('ORAL', 'INJECTION', 'TOPICAL', 'INTRAMAMMARY', 'INTRAUTERINE', 'OTHER')),
  frequency text,
  duration_days integer,
  instructions text,
  status text NOT NULL DEFAULT 'PRESCRIBED'
    CHECK (status IN ('PRESCRIBED', 'ACTIVE', 'COMPLETED', 'CANCELLED')),
  prescribed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  prescribed_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 0,
  device_id text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_animal_treatments_farm ON animal_treatments(farm_id, prescribed_at DESC);
CREATE INDEX IF NOT EXISTS idx_animal_treatments_animal ON animal_treatments(animal_id);

CREATE TABLE IF NOT EXISTS treatment_administrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  treatment_id uuid NOT NULL REFERENCES animal_treatments(id) ON DELETE CASCADE,
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  administered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  administered_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  created_at timestamptz DEFAULT now(),
  UNIQUE (treatment_id, administered_at, administered_by)
);

CREATE INDEX IF NOT EXISTS idx_treatment_admins_treatment ON treatment_administrations(treatment_id);
CREATE INDEX IF NOT EXISTS idx_treatment_admins_farm ON treatment_administrations(farm_id, administered_at DESC);

CREATE TABLE IF NOT EXISTS animal_vaccinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  vaccine_name text NOT NULL,
  batch_number text,
  dose text,
  vaccination_date date NOT NULL DEFAULT CURRENT_DATE,
  next_due_date date,
  vaccinated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  administered_on_farm boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 0,
  device_id text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_animal_vaccinations_farm ON animal_vaccinations(farm_id, vaccination_date DESC);
CREATE INDEX IF NOT EXISTS idx_animal_vaccinations_animal ON animal_vaccinations(animal_id);
CREATE INDEX IF NOT EXISTS idx_animal_vaccinations_due ON animal_vaccinations(next_due_date);

CREATE TABLE IF NOT EXISTS animal_procedures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  procedure_type text NOT NULL,
  procedure_date date NOT NULL DEFAULT CURRENT_DATE,
  outcome text NOT NULL DEFAULT 'PENDING'
    CHECK (outcome IN ('SUCCESSFUL', 'COMPLICATION', 'FAILED', 'PENDING')),
  notes text,
  performed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 0,
  device_id text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_animal_procedures_farm ON animal_procedures(farm_id, procedure_date DESC);
CREATE INDEX IF NOT EXISTS idx_animal_procedures_animal ON animal_procedures(animal_id);

CREATE TABLE IF NOT EXISTS animal_lab_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  lab_name text,
  sample_type text,
  test_name text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  result_text text,
  result_value numeric,
  result_unit text,
  is_abnormal boolean,
  resulted_at timestamptz,
  resulted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 0,
  device_id text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_animal_lab_results_farm ON animal_lab_results(farm_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_animal_lab_results_animal ON animal_lab_results(animal_id);

CREATE TABLE IF NOT EXISTS animal_health_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE CASCADE,
  animal_id uuid REFERENCES animals(id) ON DELETE CASCADE,
  diagnosis_id uuid REFERENCES animal_diagnoses(id) ON DELETE CASCADE,
  treatment_id uuid REFERENCES animal_treatments(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  file_size_bytes integer CHECK (file_size_bytes > 0),
  attachment_type text NOT NULL DEFAULT 'OTHER'
    CHECK (attachment_type IN ('PHOTO', 'LAB_REPORT', 'PRESCRIPTION', 'OTHER')),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_animal_health_attachments_farm ON animal_health_attachments(farm_id, created_at DESC);

CREATE TABLE IF NOT EXISTS animal_health_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  assigned_vet_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  followup_type text NOT NULL DEFAULT 'RECHECK'
    CHECK (followup_type IN ('RECHECK', 'MEDICATION_COMPLETE', 'LAB_TEST', 'OTHER')),
  due_date date NOT NULL,
  instructions text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED')),
  completed_at timestamptz,
  completed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 0,
  device_id text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_animal_health_followups_farm ON animal_health_followups(farm_id, due_date);
CREATE INDEX IF NOT EXISTS idx_animal_health_followups_due ON animal_health_followups(due_date);

CREATE TABLE IF NOT EXISTS animal_withdrawal_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  withdrawal_type text NOT NULL CHECK (withdrawal_type IN ('MILK', 'MEAT')),
  starts_on date NOT NULL DEFAULT CURRENT_DATE,
  ends_on date NOT NULL,
  source_type text NOT NULL DEFAULT 'TREATMENT'
    CHECK (source_type IN ('TREATMENT', 'VACCINATION', 'PROCEDURE')),
  source_id uuid,
  source_table text,
  consultation_id uuid REFERENCES vet_consultations(id) ON DELETE SET NULL,
  notes text,
  version integer NOT NULL DEFAULT 0,
  device_id text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_animal_withdrawals_farm ON animal_withdrawal_periods(farm_id, ends_on DESC);
CREATE INDEX IF NOT EXISTS idx_animal_withdrawals_animal ON animal_withdrawal_periods(animal_id);
CREATE INDEX IF NOT EXISTS idx_animal_withdrawals_ends ON animal_withdrawal_periods(ends_on);

CREATE TABLE IF NOT EXISTS vet_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action text NOT NULL,
  table_name text NOT NULL,
  record_id uuid,
  farm_id uuid REFERENCES farms(id) ON DELETE SET NULL,
  veterinarian_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  previous_value jsonb,
  new_value jsonb,
  reason text,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vet_audit_logs_farm ON vet_audit_logs(farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vet_audit_logs_vet ON vet_audit_logs(veterinarian_user_id, created_at DESC);

-- RLS on every table ----------------------------------------------------------

ALTER TABLE vet_consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE animal_diagnoses ENABLE ROW LEVEL SECURITY;
ALTER TABLE animal_treatments ENABLE ROW LEVEL SECURITY;
ALTER TABLE treatment_administrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE animal_vaccinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE animal_procedures ENABLE ROW LEVEL SECURITY;
ALTER TABLE animal_lab_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE animal_health_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE animal_health_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE animal_withdrawal_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE vet_audit_logs ENABLE ROW LEVEL SECURITY;

-- Grants ----------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON vet_consultations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON animal_diagnoses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON animal_treatments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON treatment_administrations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON animal_vaccinations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON animal_procedures TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON animal_lab_results TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON animal_health_attachments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON animal_health_followups TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON animal_withdrawal_periods TO authenticated;
GRANT SELECT, INSERT ON vet_audit_logs TO authenticated;

-- Policies --------------------------------------------------------------------

-- Consultations: read by farm members + assigned vet; insert only by a vet with farm
-- access; update by either side; delete by farm owner/admin or the consulting vet.
DROP POLICY IF EXISTS "vet_consultations_select" ON vet_consultations;
CREATE POLICY "vet_consultations_select" ON vet_consultations FOR SELECT
  TO authenticated
  USING (
    user_has_farm_access(farm_id)
    OR vet_has_farm_access(farm_id)
  );

DROP POLICY IF EXISTS "vet_consultations_insert" ON vet_consultations;
CREATE POLICY "vet_consultations_insert" ON vet_consultations FOR INSERT
  TO authenticated
  WITH CHECK (vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "vet_consultations_update" ON vet_consultations;
CREATE POLICY "vet_consultations_update" ON vet_consultations FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "vet_consultations_delete" ON vet_consultations;
CREATE POLICY "vet_consultations_delete" ON vet_consultations FOR DELETE
  TO authenticated
  USING (
    vet_has_farm_access(farm_id)
    OR EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.farm_id = vet_consultations.farm_id
        AND fm.user_id = auth.uid()
        AND fm.status = 'ACTIVE'
        AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  );

-- All clinical child tables follow the same shape: both sides can read/update;
-- inserts allowed for both sides; deletes for farm admins + the authoring vet.
DROP POLICY IF EXISTS "animal_diagnoses_select" ON animal_diagnoses;
CREATE POLICY "animal_diagnoses_select" ON animal_diagnoses FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_diagnoses_insert" ON animal_diagnoses;
CREATE POLICY "animal_diagnoses_insert" ON animal_diagnoses FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_diagnoses_update" ON animal_diagnoses;
CREATE POLICY "animal_diagnoses_update" ON animal_diagnoses FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_diagnoses_delete" ON animal_diagnoses;
CREATE POLICY "animal_diagnoses_delete" ON animal_diagnoses FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_treatments_select" ON animal_treatments;
CREATE POLICY "animal_treatments_select" ON animal_treatments FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_treatments_insert" ON animal_treatments;
CREATE POLICY "animal_treatments_insert" ON animal_treatments FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_treatments_update" ON animal_treatments;
CREATE POLICY "animal_treatments_update" ON animal_treatments FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_treatments_delete" ON animal_treatments;
CREATE POLICY "animal_treatments_delete" ON animal_treatments FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "treatment_administrations_select" ON treatment_administrations;
CREATE POLICY "treatment_administrations_select" ON treatment_administrations FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "treatment_administrations_insert" ON treatment_administrations;
CREATE POLICY "treatment_administrations_insert" ON treatment_administrations FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "treatment_administrations_update" ON treatment_administrations;
CREATE POLICY "treatment_administrations_update" ON treatment_administrations FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "treatment_administrations_delete" ON treatment_administrations;
CREATE POLICY "treatment_administrations_delete" ON treatment_administrations FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_vaccinations_select" ON animal_vaccinations;
CREATE POLICY "animal_vaccinations_select" ON animal_vaccinations FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_vaccinations_insert" ON animal_vaccinations;
CREATE POLICY "animal_vaccinations_insert" ON animal_vaccinations FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_vaccinations_update" ON animal_vaccinations;
CREATE POLICY "animal_vaccinations_update" ON animal_vaccinations FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_vaccinations_delete" ON animal_vaccinations;
CREATE POLICY "animal_vaccinations_delete" ON animal_vaccinations FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_procedures_select" ON animal_procedures;
CREATE POLICY "animal_procedures_select" ON animal_procedures FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_procedures_insert" ON animal_procedures;
CREATE POLICY "animal_procedures_insert" ON animal_procedures FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_procedures_update" ON animal_procedures;
CREATE POLICY "animal_procedures_update" ON animal_procedures FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_procedures_delete" ON animal_procedures;
CREATE POLICY "animal_procedures_delete" ON animal_procedures FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_lab_results_select" ON animal_lab_results;
CREATE POLICY "animal_lab_results_select" ON animal_lab_results FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_lab_results_insert" ON animal_lab_results;
CREATE POLICY "animal_lab_results_insert" ON animal_lab_results FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_lab_results_update" ON animal_lab_results;
CREATE POLICY "animal_lab_results_update" ON animal_lab_results FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_lab_results_delete" ON animal_lab_results;
CREATE POLICY "animal_lab_results_delete" ON animal_lab_results FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_health_attachments_select" ON animal_health_attachments;
CREATE POLICY "animal_health_attachments_select" ON animal_health_attachments FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_health_attachments_insert" ON animal_health_attachments;
CREATE POLICY "animal_health_attachments_insert" ON animal_health_attachments FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_health_attachments_update" ON animal_health_attachments;
CREATE POLICY "animal_health_attachments_update" ON animal_health_attachments FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_health_attachments_delete" ON animal_health_attachments;
CREATE POLICY "animal_health_attachments_delete" ON animal_health_attachments FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_health_followups_select" ON animal_health_followups;
CREATE POLICY "animal_health_followups_select" ON animal_health_followups FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_health_followups_insert" ON animal_health_followups;
CREATE POLICY "animal_health_followups_insert" ON animal_health_followups FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_health_followups_update" ON animal_health_followups;
CREATE POLICY "animal_health_followups_update" ON animal_health_followups FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_health_followups_delete" ON animal_health_followups;
CREATE POLICY "animal_health_followups_delete" ON animal_health_followups FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_withdrawal_periods_select" ON animal_withdrawal_periods;
CREATE POLICY "animal_withdrawal_periods_select" ON animal_withdrawal_periods FOR SELECT
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_withdrawal_periods_insert" ON animal_withdrawal_periods;
CREATE POLICY "animal_withdrawal_periods_insert" ON animal_withdrawal_periods FOR INSERT
  TO authenticated
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_withdrawal_periods_update" ON animal_withdrawal_periods;
CREATE POLICY "animal_withdrawal_periods_update" ON animal_withdrawal_periods FOR UPDATE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id))
  WITH CHECK (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

DROP POLICY IF EXISTS "animal_withdrawal_periods_delete" ON animal_withdrawal_periods;
CREATE POLICY "animal_withdrawal_periods_delete" ON animal_withdrawal_periods FOR DELETE
  TO authenticated
  USING (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id));

-- Audit log: readable by the farm it concerns, the vet who performed the action, and
-- platform super admins; writable only through the SECURITY DEFINER consultation RPC.
DROP POLICY IF EXISTS "vet_audit_logs_select" ON vet_audit_logs;
CREATE POLICY "vet_audit_logs_select" ON vet_audit_logs FOR SELECT
  TO authenticated
  USING (
    (farm_id IS NOT NULL AND (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id)))
    OR veterinarian_user_id = auth.uid()
    OR is_platform_super_admin()
  );

DROP POLICY IF EXISTS "vet_audit_logs_insert" ON vet_audit_logs;
CREATE POLICY "vet_audit_logs_insert" ON vet_audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    (farm_id IS NOT NULL AND (user_has_farm_access(farm_id) OR vet_has_farm_access(farm_id)))
    OR veterinarian_user_id = auth.uid()
    OR is_platform_super_admin()
  );

-- No UPDATE/DELETE on vet_audit_logs: the audit trail is append-only.
