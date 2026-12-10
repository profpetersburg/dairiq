-- Reconcile the staging-applied Modela lifecycle migration into source control.
-- These columns are required by the final, hardened status synchronisation routine.
ALTER TABLE public.insurance_quotes
  ADD COLUMN IF NOT EXISTS partner_fee numeric,
  ADD COLUMN IF NOT EXISTS partner_fee_accepted boolean NOT NULL DEFAULT false;
