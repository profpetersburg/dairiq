-- Add Stripe customer ID to organisations for saved card management
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS stripe_customer_id text;

CREATE INDEX IF NOT EXISTS idx_organisations_stripe_customer ON organisations(stripe_customer_id);
