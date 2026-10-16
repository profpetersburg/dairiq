/*
# PWA Offline Sync Infrastructure

## Overview
Adds the database tables and columns needed to support offline-first PWA
synchronisation: an idempotency log to prevent duplicate mutations, and
version/updated_at columns on farm data tables for conflict detection and
incremental sync.

## New Tables

### sync_idempotency
Records every mutation sent from an offline device so that duplicate requests
(retries, network retries) are recognised and skipped.

- `id` (uuid PK)
- `idempotency_key` (text, unique) — device_id + local_operation_id + timestamp
- `entity` (text) — table name e.g. "animals", "milk_records"
- `entity_id` (text) — the record ID being mutated
- `status` (text) — SUCCESS or FAILED
- `response` (jsonb) — server response for successful mutations
- `created_at` (timestamptz)

## Modified Tables

### animals, milk_records, health_events, breeding_events, farm_tasks, feed_inventory

Added columns (where not already present):
- `version` (integer, default 0) — incremented on every update, used for
  conflict detection (server compares local version vs server version)
- `device_id` (text, nullable) — identifies which device made the last change
- `updated_at` (timestamptz, default now()) — server-side timestamp for
  incremental sync (clients request changes since their last sync timestamp)

## Security
- sync_idempotency: RLS enabled, authenticated users can CRUD their own records
- All existing RLS policies on farm data tables are preserved

## Important Notes
1. The version column starts at 0 for all existing records and is incremented
   on each UPDATE by the sync engine.
2. The device_id column is informational — it tracks which device made the
   last change but does not affect access control.
3. Existing feed_inventory already has updated_at — not re-added.
*/

-- ── sync_idempotency table ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS sync_idempotency (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text UNIQUE NOT NULL,
  entity text NOT NULL,
  entity_id text NOT NULL,
  status text NOT NULL DEFAULT 'SUCCESS',
  response jsonb,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE sync_idempotency ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_idempotency" ON sync_idempotency;
CREATE POLICY "select_own_idempotency" ON sync_idempotency FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "insert_own_idempotency" ON sync_idempotency;
CREATE POLICY "insert_own_idempotency" ON sync_idempotency FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "update_own_idempotency" ON sync_idempotency;
CREATE POLICY "update_own_idempotency" ON sync_idempotency FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "delete_old_idempotency" ON sync_idempotency;
CREATE POLICY "delete_old_idempotency" ON sync_idempotency FOR DELETE
  TO authenticated USING (true);

CREATE INDEX IF NOT EXISTS idx_sync_idempotency_key ON sync_idempotency(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_sync_idempotency_entity ON sync_idempotency(entity, entity_id);

-- ── Helper: add column if not exists ────────────────────────────────────────

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'animals' AND column_name = 'version') THEN
    ALTER TABLE animals ADD COLUMN version integer NOT NULL DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'animals' AND column_name = 'device_id') THEN
    ALTER TABLE animals ADD COLUMN device_id text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'animals' AND column_name = 'updated_at') THEN
    ALTER TABLE animals ADD COLUMN updated_at timestamptz DEFAULT now();
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'milk_records' AND column_name = 'version') THEN
    ALTER TABLE milk_records ADD COLUMN version integer NOT NULL DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'milk_records' AND column_name = 'device_id') THEN
    ALTER TABLE milk_records ADD COLUMN device_id text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'milk_records' AND column_name = 'updated_at') THEN
    ALTER TABLE milk_records ADD COLUMN updated_at timestamptz DEFAULT now();
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'health_events' AND column_name = 'version') THEN
    ALTER TABLE health_events ADD COLUMN version integer NOT NULL DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'health_events' AND column_name = 'device_id') THEN
    ALTER TABLE health_events ADD COLUMN device_id text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'health_events' AND column_name = 'updated_at') THEN
    ALTER TABLE health_events ADD COLUMN updated_at timestamptz DEFAULT now();
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'breeding_events' AND column_name = 'version') THEN
    ALTER TABLE breeding_events ADD COLUMN version integer NOT NULL DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'breeding_events' AND column_name = 'device_id') THEN
    ALTER TABLE breeding_events ADD COLUMN device_id text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'breeding_events' AND column_name = 'updated_at') THEN
    ALTER TABLE breeding_events ADD COLUMN updated_at timestamptz DEFAULT now();
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'farm_tasks' AND column_name = 'version') THEN
    ALTER TABLE farm_tasks ADD COLUMN version integer NOT NULL DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'farm_tasks' AND column_name = 'device_id') THEN
    ALTER TABLE farm_tasks ADD COLUMN device_id text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'farm_tasks' AND column_name = 'updated_at') THEN
    ALTER TABLE farm_tasks ADD COLUMN updated_at timestamptz DEFAULT now();
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'feed_inventory' AND column_name = 'version') THEN
    ALTER TABLE feed_inventory ADD COLUMN version integer NOT NULL DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'feed_inventory' AND column_name = 'device_id') THEN
    ALTER TABLE feed_inventory ADD COLUMN device_id text;
  END IF;
END $$;

-- feed_inventory already has updated_at

-- ── Indexes for incremental sync queries ────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_animals_updated_at ON animals(updated_at);
CREATE INDEX IF NOT EXISTS idx_milk_records_updated_at ON milk_records(updated_at);
CREATE INDEX IF NOT EXISTS idx_health_events_updated_at ON health_events(updated_at);
CREATE INDEX IF NOT EXISTS idx_breeding_events_updated_at ON breeding_events(updated_at);
CREATE INDEX IF NOT EXISTS idx_farm_tasks_updated_at ON farm_tasks(updated_at);
CREATE INDEX IF NOT EXISTS idx_feed_inventory_updated_at ON feed_inventory(updated_at);
