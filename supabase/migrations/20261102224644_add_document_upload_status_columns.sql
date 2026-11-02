/*
# Add upload status and rejection reason to insurance_documents

1. Modified Tables
- `insurance_documents`
  - `upload_status` (text, NOT NULL, default 'pending'): tracks the document
    upload lifecycle. Values: 'pending' (record created, file stored in Supabase
    storage but not yet sent to Modela), 'uploading' (in-flight to Modela),
    'confirmed' (Modela accepted and returned a document id), 'rejected'
    (Modela rejected the document, reason stored in rejection_reason).
  - `rejection_reason` (text, nullable): human-readable reason Modela rejected
    the document, if any. Cleared on re-upload.
2. Security
- No new tables. Existing RLS policies on insurance_documents remain unchanged.
- Grants already cover SELECT/INSERT/UPDATE/DELETE for authenticated users.
3. Notes
- The new columns default to 'pending' so existing rows (if any) remain valid.
- `rejection_reason` is nullable; it is only populated when upload_status =
  'rejected'.
*/

ALTER TABLE insurance_documents
  ADD COLUMN IF NOT EXISTS upload_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS rejection_reason text;

-- Helpful index for checking whether all required documents for an application
-- have been confirmed by Modela.
CREATE INDEX IF NOT EXISTS idx_insurance_documents_app_status
  ON insurance_documents (application_id, upload_status);
