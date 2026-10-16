/*
# Add Alert Recipients Management

## Overview
Adds a table to control which farm members receive email alerts on a per-alert-type basis.
Previously, all active farm members received all enabled alerts. Now farm admins can
select specific members per alert type.

## New Table: alert_recipients
- `id` (uuid, primary key)
- `farm_id` (uuid, references farms, cascade delete)
- `user_id` (uuid, references auth.users, cascade delete)
- `alert_type` (text, not null) — one of the 7 alert types
- `enabled` (boolean, default true) — whether this user receives this alert type
- `created_at` (timestamptz, default now)
- `updated_at` (timestamptz, default now)
- Unique constraint on (farm_id, user_id, alert_type)

## Security
- RLS enabled on alert_recipients.
- Active farm members can SELECT (read who receives alerts).
- Only FARM_OWNER and FARM_ADMIN can INSERT/UPDATE/DELETE.

## Notes
1. When no alert_recipients rows exist for a given (farm_id, alert_type),
   the edge function falls back to sending to all active farm members (backward compatible).
2. When rows exist, only members with enabled=true for that alert type receive the email.
3. The edge function uses the service role key to read alert_recipients, bypassing RLS.
*/

CREATE TABLE IF NOT EXISTS alert_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alert_type text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (farm_id, user_id, alert_type)
);

ALTER TABLE alert_recipients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_alert_recipients" ON alert_recipients;
CREATE POLICY "select_own_alert_recipients" ON alert_recipients FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_recipients.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
    )
  );

DROP POLICY IF EXISTS "insert_own_alert_recipients" ON alert_recipients;
CREATE POLICY "insert_own_alert_recipients" ON alert_recipients FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_recipients.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
      AND farm_memberships.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  );

DROP POLICY IF EXISTS "update_own_alert_recipients" ON alert_recipients;
CREATE POLICY "update_own_alert_recipients" ON alert_recipients FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_recipients.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
      AND farm_memberships.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_recipients.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
      AND farm_memberships.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  );

DROP POLICY IF EXISTS "delete_own_alert_recipients" ON alert_recipients;
CREATE POLICY "delete_own_alert_recipients" ON alert_recipients FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_recipients.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
      AND farm_memberships.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  );

CREATE INDEX IF NOT EXISTS idx_alert_recipients_farm_type ON alert_recipients(farm_id, alert_type);
