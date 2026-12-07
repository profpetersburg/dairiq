-- Historical staging-only safety snapshot infrastructure.
-- The original 2026-12-06 snapshot row is environment-specific and remains in
-- the staging database. Fresh environments get the protected snapshot table,
-- but must not copy another project's backup payload.
CREATE SCHEMA IF NOT EXISTS staging_sync_backup;

CREATE TABLE IF NOT EXISTS staging_sync_backup.schema_snapshot (
  snapshot_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  captured_at timestamptz NOT NULL DEFAULT now(),
  project_ref text NOT NULL,
  snapshot jsonb NOT NULL
);

REVOKE ALL ON SCHEMA staging_sync_backup FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE staging_sync_backup.schema_snapshot FROM PUBLIC, anon, authenticated;
