/*
# Keep the vet profile save working after the column-scoped grant

1. Context
- The vet onboarding screen saves the profile with an upsert keyed on `user_id`, which
  Postgres expands to `INSERT ... ON CONFLICT (user_id) DO UPDATE SET ... user_id = ...`.
  That requires UPDATE on the `user_id` column as well as INSERT.

2. Security
- Granting UPDATE on `user_id` is safe: the policy `vet_update_own_draft` requires
  `user_id = auth.uid()` in both its USING and WITH CHECK clauses, so a vet cannot move
  a profile to another account.
*/

GRANT UPDATE (user_id) ON public.veterinarian_profiles TO authenticated;
