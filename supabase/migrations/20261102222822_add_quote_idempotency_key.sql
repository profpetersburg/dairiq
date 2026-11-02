/*
# Add quote_idempotency_key to insurance_applications

1. Modified Tables
- `insurance_applications`: add `quote_idempotency_key` (text, nullable) to persist
  the Idempotency-Key used when requesting an insurer quotation from Modela.
  The key is generated on the first quote request and reused on retries so that
  repeated clicks or failed-and-retried requests do not create duplicate quotes.
2. Security
- No new policies needed — the column is read/written by the edge function via
  the service role key (bypasses RLS) and by authenticated users through the
  existing insurance_applications RLS policies.
*/

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'insurance_applications' AND column_name = 'quote_idempotency_key'
  ) THEN
    ALTER TABLE insurance_applications ADD COLUMN quote_idempotency_key text;
  END IF;
END $$;
