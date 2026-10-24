/*
# Remove the inherited DELETE privilege on user_preferences

1. Purpose
- The previous migration (`tighten_user_preferences_privileges`) removed all `anon`
  privileges and the unused TRUNCATE / REFERENCES / TRIGGER privileges, and re-affirmed
  SELECT, INSERT and UPDATE for `authenticated`.
- Its summary stated that DELETE was revoked for `authenticated`. That was inaccurate:
  DELETE was inherited from the project's default privileges and was not actually
  revoked. This migration makes the documented state true.

2. Changes
- REVOKE DELETE on `user_preferences` from `authenticated`.
- Preferences are a one-row-per-user settings record that the application only ever
  reads and upserts. Nothing in the app deletes a preference row, so DELETE is not needed.

3. Security summary
- `anon`: no privileges at all.
- `authenticated`: SELECT, INSERT, UPDATE only.
- Row level security remains enabled with the three existing ownership policies
  (`auth.uid() = user_id`) governing every row.
- Defence in depth: even before this revoke, RLS already denied deletes because no
  DELETE policy exists on the table. This removes the unused privilege as well, so the
  grant and the policy set now agree.

4. Notes
- 1. This migration removes a privilege only; it touches no data and no policies.
- 2. It is idempotent and safe to re-run.
- 3. `service_role` privileges are unchanged; server-side code is unaffected.
*/

REVOKE DELETE ON user_preferences FROM authenticated;
