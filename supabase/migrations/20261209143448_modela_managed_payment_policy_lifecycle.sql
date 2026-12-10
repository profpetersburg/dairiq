-- Persist the full Modela fee breakdown and acceptance state.
ALTER TABLE public.insurance_quotes
  ADD COLUMN IF NOT EXISTS partner_fee numeric,
  ADD COLUMN IF NOT EXISTS partner_fee_accepted boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.insurance_quotes.partner_fee IS
  'DairiQ partner fee returned by Modela; included in Modela total payable.';
COMMENT ON COLUMN public.insurance_quotes.partner_fee_accepted IS
  'Whether the farmer accepted the partner fee as part of Modela quote payment.';
