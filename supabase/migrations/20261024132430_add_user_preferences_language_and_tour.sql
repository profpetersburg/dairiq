/*
# Add user preferences (language + onboarding tour)

1. New Tables
- `user_preferences` — one row per signed-in user, holding interface preferences.
  - `user_id` (uuid, primary key) — the signed-in user; defaults to `auth.uid()` so an
    insert that omits the column still satisfies the row level security check.
  - `language` (text, not null, default `'en'`) — interface language. Constrained to
    `'en'` (English) or `'sw'` (Swahili) so an unexpected value cannot be stored.
  - `tour_completed` (boolean, not null, default `false`) — whether the first-run guided
    tour has been finished or dismissed, so it is only shown once.
  - `tour_completed_at` (timestamptz, nullable) — when the tour was completed.
  - `created_at` / `updated_at` (timestamptz, not null, default `now()`).

2. Security
- Row level security is enabled on `user_preferences`.
- Each user can only read and write their own row. Three policies are created, one per
  verb the app actually uses: SELECT, INSERT and UPDATE. DELETE is not granted because
  preferences are never removed by the application.
- Privileges are granted to `authenticated` only. `anon` receives nothing: these
  preferences are only meaningful for a signed-in user.

3. Notes
- 1. The owner column defaults to `auth.uid()` so the client can insert without passing
  `user_id`.
- 2. The check constraint keeps `language` to the two supported values.
- 3. This migration is idempotent and safe to re-run.
*/

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'sw')),
  tour_completed boolean NOT NULL DEFAULT false,
  tour_completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON user_preferences TO authenticated;

DROP POLICY IF EXISTS "select_own_user_preferences" ON user_preferences;
CREATE POLICY "select_own_user_preferences" ON user_preferences FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_user_preferences" ON user_preferences;
CREATE POLICY "insert_own_user_preferences" ON user_preferences FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_user_preferences" ON user_preferences;
CREATE POLICY "update_own_user_preferences" ON user_preferences FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
