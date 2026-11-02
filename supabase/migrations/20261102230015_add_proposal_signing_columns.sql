/*
# Add proposal signing audit columns to insurance_applications

1. Modified Tables
- `insurance_applications`
  - `proposal_signed` (boolean, default false): whether the generated proposal
    PDF has been digitally signed by the farmer.
  - `signed_by_user_id` (uuid, nullable): the auth user ID of the person who
    signed the proposal. Used for audit trail.
  - `signed_by_name` (text, nullable): the name of the signer as captured at
    signing time.
  - `signed_at` (timestamptz, nullable): when the proposal was signed.
  - `signature_application_reference` (text, nullable): the application
    reference captured at signing time, embedded in the signed PDF.
  - `unsigned_proposal_path` (text, nullable): storage path for the unsigned
    generated proposal PDF (preserved per requirements).
  - `signed_proposal_path` (text, nullable): storage path for the final signed
    proposal PDF.
2. Security
- No new tables. Existing RLS policies on insurance_applications remain
  unchanged.
- Grants already cover SELECT/INSERT/UPDATE for authenticated users.
3. Notes
- All new columns are nullable (or have safe defaults) so existing rows remain
  valid.
- The unsigned and signed proposal paths point to files in the
  'insurance-documents' storage bucket.
*/

ALTER TABLE insurance_applications
  ADD COLUMN IF NOT EXISTS proposal_signed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS signed_by_user_id uuid,
  ADD COLUMN IF NOT EXISTS signed_by_name text,
  ADD COLUMN IF NOT EXISTS signed_at timestamptz,
  ADD COLUMN IF NOT EXISTS signature_application_reference text,
  ADD COLUMN IF NOT EXISTS unsigned_proposal_path text,
  ADD COLUMN IF NOT EXISTS signed_proposal_path text;
