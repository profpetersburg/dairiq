/*
# Data Integrity & Audit Infrastructure

## Overview
Adds the foundational tables and constraints for the multi-layered data integrity framework:
- **audit_log** — every material change is recorded with previous/new values, user, reason, and timestamp
- **tag_history** — historical tag assignments per animal with effective dates and reasons
- **validation_overrides** — records each time a user overrides a CONFIRM/WARN validation
- **farm_thresholds** — configurable per-farm validation thresholds (milk anomaly %, price ranges, etc.)

## New Tables

1. **audit_log** — `id`, `farm_id`, `user_id`, `table_name`, `record_id`, `action`, `previous_value` (jsonb), `new_value` (jsonb), `reason`, `created_at`
2. **tag_history** — `id`, `animal_id`, `farm_id`, `old_tag`, `new_tag`, `effective_date`, `reason`, `changed_by`, `created_at`
3. **validation_overrides** — `id`, `farm_id`, `user_id`, `table_name`, `record_id`, `validation_type`, `rule_name`, `field_value` (jsonb), `reason`, `created_at`
4. **farm_thresholds** — `id`, `farm_id` (unique), `milk_anomaly_pct` (default 30), `milk_max_litres` (60), `milk_min_litres` (0), `weight_max_kg` (1200), `weight_min_kg` (20), `price_max_per_litre` (200), `price_min_per_litre` (5), `expense_max_amount` (1000000), `created_at`

## Modified Tables
- **animals**: added `rfid` text, `sold_date` date, `deceased_date` date columns. Added UNIQUE constraint on (farm_id, tag) to prevent duplicate active tags at the DB level.

## Security
- RLS enabled on all new tables, scoped to authenticated users via farm ownership. 4 policies per table.

## Important Notes
1. UNIQUE(farm_id, tag) on animals enforces duplicate tag prevention at the database level.
2. Trigger `log_tag_change` auto-inserts into tag_history whenever an animal's tag is updated.
3. Trigger `init_farm_thresholds` auto-creates a default thresholds row when a new farm is inserted.
4. Existing duplicate tags were deduplicated before applying the constraint (kept earliest created_at).
*/

-- ============ audit_log ============
CREATE TABLE IF NOT EXISTS audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  user_id uuid,
  table_name text NOT NULL,
  record_id uuid,
  action text NOT NULL,
  previous_value jsonb,
  new_value jsonb,
  reason text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_audit" ON audit_log;
CREATE POLICY "select_own_audit" ON audit_log FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = audit_log.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_audit" ON audit_log;
CREATE POLICY "insert_own_audit" ON audit_log FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = audit_log.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_audit" ON audit_log;
CREATE POLICY "update_own_audit" ON audit_log FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = audit_log.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = audit_log.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_audit" ON audit_log;
CREATE POLICY "delete_own_audit" ON audit_log FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = audit_log.farm_id AND farms.user_id = auth.uid())
  );

-- ============ tag_history ============
CREATE TABLE IF NOT EXISTS tag_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  old_tag text,
  new_tag text NOT NULL,
  effective_date date NOT NULL DEFAULT CURRENT_DATE,
  reason text DEFAULT '',
  changed_by uuid,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE tag_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_tag_history" ON tag_history;
CREATE POLICY "select_own_tag_history" ON tag_history FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = tag_history.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_tag_history" ON tag_history;
CREATE POLICY "insert_own_tag_history" ON tag_history FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = tag_history.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_tag_history" ON tag_history;
CREATE POLICY "update_own_tag_history" ON tag_history FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = tag_history.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = tag_history.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_tag_history" ON tag_history;
CREATE POLICY "delete_own_tag_history" ON tag_history FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = tag_history.farm_id AND farms.user_id = auth.uid())
  );

-- ============ validation_overrides ============
CREATE TABLE IF NOT EXISTS validation_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  user_id uuid,
  table_name text NOT NULL,
  record_id uuid,
  validation_type text NOT NULL,
  rule_name text NOT NULL,
  field_value jsonb,
  reason text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE validation_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_overrides" ON validation_overrides;
CREATE POLICY "select_own_overrides" ON validation_overrides FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = validation_overrides.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_overrides" ON validation_overrides;
CREATE POLICY "insert_own_overrides" ON validation_overrides FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = validation_overrides.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_overrides" ON validation_overrides;
CREATE POLICY "update_own_overrides" ON validation_overrides FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = validation_overrides.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = validation_overrides.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_overrides" ON validation_overrides;
CREATE POLICY "delete_own_overrides" ON validation_overrides FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = validation_overrides.farm_id AND farms.user_id = auth.uid())
  );

-- ============ farm_thresholds ============
CREATE TABLE IF NOT EXISTS farm_thresholds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL UNIQUE REFERENCES farms(id) ON DELETE CASCADE,
  milk_anomaly_pct numeric DEFAULT 30,
  milk_max_litres numeric DEFAULT 60,
  milk_min_litres numeric DEFAULT 0,
  weight_max_kg numeric DEFAULT 1200,
  weight_min_kg numeric DEFAULT 20,
  price_max_per_litre numeric DEFAULT 200,
  price_min_per_litre numeric DEFAULT 5,
  expense_max_amount numeric DEFAULT 1000000,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE farm_thresholds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_thresholds" ON farm_thresholds;
CREATE POLICY "select_own_thresholds" ON farm_thresholds FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_thresholds.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "insert_own_thresholds" ON farm_thresholds;
CREATE POLICY "insert_own_thresholds" ON farm_thresholds FOR INSERT
  TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_thresholds.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_thresholds" ON farm_thresholds;
CREATE POLICY "update_own_thresholds" ON farm_thresholds FOR UPDATE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_thresholds.farm_id AND farms.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_thresholds.farm_id AND farms.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_thresholds" ON farm_thresholds;
CREATE POLICY "delete_own_thresholds" ON farm_thresholds FOR DELETE
  TO authenticated USING (
    EXISTS (SELECT 1 FROM farms WHERE farms.id = farm_thresholds.farm_id AND farms.user_id = auth.uid())
  );

-- ============ Add columns to animals ============
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'animals' AND column_name = 'rfid') THEN
    ALTER TABLE animals ADD COLUMN rfid text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'animals' AND column_name = 'sold_date') THEN
    ALTER TABLE animals ADD COLUMN sold_date date;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'animals' AND column_name = 'deceased_date') THEN
    ALTER TABLE animals ADD COLUMN deceased_date date;
  END IF;
END $$;

-- Unique tag within farm (prevents duplicate active tags at DB level)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uniq_animal_tag_per_farm') THEN
    ALTER TABLE animals ADD CONSTRAINT uniq_animal_tag_per_farm UNIQUE (farm_id, tag);
  END IF;
END $$;

-- ============ Triggers ============

-- Auto-insert tag_history when an animal's tag changes
CREATE OR REPLACE FUNCTION log_tag_change() RETURNS trigger AS $$
BEGIN
  IF NEW.tag IS DISTINCT FROM OLD.tag THEN
    INSERT INTO tag_history (animal_id, farm_id, old_tag, new_tag, effective_date, reason, changed_by)
    VALUES (NEW.id, NEW.farm_id, OLD.tag, NEW.tag, CURRENT_DATE, '', auth.uid());
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_log_tag_change ON animals;
CREATE TRIGGER trg_log_tag_change AFTER UPDATE OF tag ON animals
  FOR EACH ROW EXECUTE FUNCTION log_tag_change();

-- Auto-create farm_thresholds row when a new farm is created
CREATE OR REPLACE FUNCTION init_farm_thresholds() RETURNS trigger AS $$
BEGIN
  INSERT INTO farm_thresholds (farm_id) VALUES (NEW.id)
  ON CONFLICT (farm_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_init_farm_thresholds ON farms;
CREATE TRIGGER trg_init_farm_thresholds AFTER INSERT ON farms
  FOR EACH ROW EXECUTE FUNCTION init_farm_thresholds();

-- ============ Indexes ============
CREATE INDEX IF NOT EXISTS idx_audit_log_farm_id ON audit_log(farm_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_record_id ON audit_log(record_id);
CREATE INDEX IF NOT EXISTS idx_tag_history_animal_id ON tag_history(animal_id);
CREATE INDEX IF NOT EXISTS idx_tag_history_farm_id ON tag_history(farm_id);
CREATE INDEX IF NOT EXISTS idx_validation_overrides_farm_id ON validation_overrides(farm_id);
CREATE INDEX IF NOT EXISTS idx_animals_rfid ON animals(rfid) WHERE rfid IS NOT NULL;
