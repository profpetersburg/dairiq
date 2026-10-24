/*
# Tighten privileges on user_preferences

1. Purpose
- The project applies default table privileges that grant broad access to the `anon`
  and `authenticated` roles for every new table in the `public` schema. Those defaults
  were inherited by `user_preferences` when it was created.
- `user_preferences` holds private, per-user settings. Anonymous visitors must not hold
  ANY privilege on it, and signed-in users only need SELECT, INSERT and UPDATE.

2. Changes
- REVOKE all privileges on `user_preferences` from `anon`.
  Row level security already prevented anonymous reads and writes (the policies target
  `authenticated` only), but TRUNCATE is NOT covered by row level security, so removing
  the grant closes that gap rather than relying on policy alone.
- REVOKE TRUNCATE, REFERENCES and TRIGGER from `authenticated`. The application never
  truncates the table or creates foreign keys and triggers on it.
- Re-affirm SELECT, INSERT and UPDATE for `authenticated`, which is exactly what the
  preference read and write paths use. DELETE stays revoked: preferences are never
  deleted by the application.

3. Security summary
- `anon`: no privileges at all.
- `authenticated`: SELECT, INSERT, UPDATE only, still filtered row by row by the three
  existing ownership policies (`auth.uid() = user_id`).

4. Notes
- 1. This migration only removes privileges; it does not touch any data or policies.
- 2. It is idempotent and safe to re-run.
*/

REVOKE ALL PRIVILEGES ON user_preferences FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON user_preferences FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON user_preferences TO authenticated;
