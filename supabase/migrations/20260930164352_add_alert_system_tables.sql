/*
# Add Email Alert System

## Overview
Creates tables for farm-level email alert preferences and an alert delivery log.
Farm admins can toggle which alert types send emails, and all active farm members
receive the emails when alerts are triggered.

## New Tables

### 1. alert_preferences
- `id` (uuid, primary key)
- `farm_id` (uuid, references farms, cascade delete)
- `alert_type` (text, not null) — one of: low_feed, pregnancy_confirmed, calving_recorded,
  expected_calving_near, health_treatment, low_milk_production, animal_status_change
- `enabled` (boolean, default true)
- `created_at` (timestamptz, default now)
- `updated_at` (timestamptz, default now)
- Unique constraint on (farm_id, alert_type)

### 2. alert_log
- `id` (uuid, primary key)
- `farm_id` (uuid, references farms, cascade delete)
- `alert_type` (text, not null)
- `subject` (text, not null)
- `message` (text, not null)
- `recipients` (text[], not null) — email addresses the alert was sent to
- `status` (text, default 'pending') — pending, sent, failed
- `created_at` (timestamptz, default now)

## Security
- RLS enabled on both tables.
- Only farm members (via farm_memberships) can read/insert/update/delete alert_preferences.
- Only farm members can read alert_log.

## Notes
1. The edge function send-alert-email uses the service role key to insert into
   alert_log and to look up member emails, so it bypasses RLS.
2. Farm admins manage preferences from the Admin Centre > Alerts tab.
3. All active farm members receive emails for enabled alert types.
*/

CREATE TABLE IF NOT EXISTS alert_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  alert_type text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (farm_id, alert_type)
);

ALTER TABLE alert_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_alert_prefs" ON alert_preferences;
CREATE POLICY "select_own_alert_prefs" ON alert_preferences FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_preferences.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
    )
  );

DROP POLICY IF EXISTS "insert_own_alert_prefs" ON alert_preferences;
CREATE POLICY "insert_own_alert_prefs" ON alert_preferences FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_preferences.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
      AND farm_memberships.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  );

DROP POLICY IF EXISTS "update_own_alert_prefs" ON alert_preferences;
CREATE POLICY "update_own_alert_prefs" ON alert_preferences FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_preferences.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
      AND farm_memberships.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_preferences.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
      AND farm_memberships.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  );

DROP POLICY IF EXISTS "delete_own_alert_prefs" ON alert_preferences;
CREATE POLICY "delete_own_alert_prefs" ON alert_preferences FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_preferences.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
      AND farm_memberships.role IN ('FARM_OWNER', 'FARM_ADMIN')
    )
  );

CREATE TABLE IF NOT EXISTS alert_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  alert_type text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  recipients text[] NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE alert_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_alert_log" ON alert_log;
CREATE POLICY "select_own_alert_log" ON alert_log FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM farm_memberships
      WHERE farm_memberships.farm_id = alert_log.farm_id
      AND farm_memberships.user_id = auth.uid()
      AND farm_memberships.status = 'ACTIVE'
    )
  );

-- Insert default alert preferences for all existing farms
INSERT INTO alert_preferences (farm_id, alert_type, enabled)
SELECT f.id, t.type, true
FROM farms f
CROSS JOIN (VALUES
  ('low_feed'),
  ('pregnancy_confirmed'),
  ('calving_recorded'),
  ('expected_calving_near'),
  ('health_treatment'),
  ('low_milk_production'),
  ('animal_status_change')
) AS t(type)
ON CONFLICT (farm_id, alert_type) DO NOTHING;
