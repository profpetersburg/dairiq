/*
# Allow platform-level audit rows without a farm

## Purpose
The veterinarian review workflow writes audit entries for actions that have no
farm (submitting an application, starting a review, approving/rejecting a vet).
Those functions write `audit_log.farm_id = NULL`, but the column was declared
`NOT NULL`, so every vet submission failed with:

  null value in column "farm_id" of relation "audit_log" violates not-null constraint

## Change
- Make `audit_log.farm_id` nullable so platform-level actions can be recorded.
- This is a widening only: no existing data is changed or removed.

## Security
- No RLS, policy, or grant changes. Existing policies continue to scope the
  audit log to rows that reference a farm the user can access; NULL-farm rows
  simply remain hidden from farm members.
*/

ALTER TABLE audit_log ALTER COLUMN farm_id DROP NOT NULL;
