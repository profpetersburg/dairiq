-- Resume the exact previously initialized livestock checkout without creating a charge.
-- Authorization URLs are capability-bearing; never expose them on supplier or buyer payment rows.
CREATE TABLE public.livestock_checkout_links (
  payment_id uuid PRIMARY KEY REFERENCES public.marketplace_payments(id) ON DELETE CASCADE,
  reference text NOT NULL,
  authorization_url text NOT NULL CHECK (authorization_url ~ '^https://checkout[.]paystack[.]com/'),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.livestock_checkout_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.livestock_checkout_links FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.livestock_checkout_links TO service_role;
