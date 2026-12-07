-- Keep staging supplier payout schema aligned with production.
-- This is a nullable administrative annotation field; existing payout records
-- remain unchanged.
ALTER TABLE public.supplier_payouts
  ADD COLUMN IF NOT EXISTS admin_notes text;
