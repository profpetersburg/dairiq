/*
# Add idempotency key column to insurance_documents

## Purpose
The Modela API requires an `Idempotency-Key` header on document upload
requests. Without it, all document uploads fail with:
"Idempotency-Key header is required."

This migration adds a column to persist a per-document idempotency key
so that retries of the same upload reuse the same key (preventing
duplicate uploads on Modela's side), while genuinely new uploads get
a fresh key.

## Changes
- Adds `modela_idempotency_key` (text, nullable) to `insurance_documents`.
- No RLS or grant changes needed — existing policies already cover
  SELECT/INSERT/UPDATE/DELETE for authenticated users via farm ownership.
- The column is nullable so existing rows are unaffected.
*/

ALTER TABLE insurance_documents
  ADD COLUMN IF NOT EXISTS modela_idempotency_key text DEFAULT NULL;

COMMENT ON COLUMN insurance_documents.modela_idempotency_key IS
  'Per-document idempotency key for Modela upload requests. Generated once per upload operation and reused on retries.';
