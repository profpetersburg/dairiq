-- Restore the supplier payout admin-notes field present in the production
-- schema at the time staging was aligned. Idempotent for environments where
-- the field has already been added.
ALTER TABLE public.supplier_payouts
  ADD COLUMN IF NOT EXISTS admin_notes text;
