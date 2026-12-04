-- Veterinary commercial foundation: configurable subscription + consultation commission.
-- Payment provider initiation/confirmation is deliberately handled by trusted
-- server functions in a later step; browser clients cannot mark invoices paid.

CREATE TABLE IF NOT EXISTS public.vet_platform_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  currency text NOT NULL DEFAULT 'KES' CHECK (currency ~ '^[A-Z]{3}$'),
  individual_monthly_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (individual_monthly_fee >= 0),
  individual_annual_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (individual_annual_fee >= 0),
  clinic_monthly_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (clinic_monthly_fee >= 0),
  clinic_annual_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (clinic_annual_fee >= 0),
  consultation_commission_percent numeric(5,2) NOT NULL DEFAULT 0
    CHECK (consultation_commission_percent >= 0 AND consultation_commission_percent <= 100),
  grace_period_days integer NOT NULL DEFAULT 7 CHECK (grace_period_days BETWEEN 0 AND 60),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

INSERT INTO public.vet_platform_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.vet_billing_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_type text NOT NULL CHECK (account_type IN ('INDIVIDUAL','CLINIC')),
  owner_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  clinic_id uuid REFERENCES public.vet_clinics(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','CLOSED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (account_type = 'INDIVIDUAL' AND owner_user_id IS NOT NULL AND clinic_id IS NULL)
    OR (account_type = 'CLINIC' AND owner_user_id IS NULL AND clinic_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vet_billing_individual
  ON public.vet_billing_accounts(owner_user_id) WHERE account_type = 'INDIVIDUAL';
CREATE UNIQUE INDEX IF NOT EXISTS uq_vet_billing_clinic
  ON public.vet_billing_accounts(clinic_id) WHERE account_type = 'CLINIC';

CREATE TABLE IF NOT EXISTS public.vet_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_account_id uuid NOT NULL UNIQUE REFERENCES public.vet_billing_accounts(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'TRIAL'
    CHECK (status IN ('TRIAL','ACTIVE','PAST_DUE','CANCELLED','EXPIRED')),
  billing_cycle text NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly','annual')),
  currency text NOT NULL DEFAULT 'KES' CHECK (currency ~ '^[A-Z]{3}$'),
  amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  trial_ends_at timestamptz,
  current_period_starts_at timestamptz,
  current_period_ends_at timestamptz,
  paid_through_at timestamptz,
  grace_period_ends_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vet_consultation_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id uuid NOT NULL UNIQUE REFERENCES public.vet_consultations(id) ON DELETE RESTRICT,
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  billing_account_id uuid NOT NULL REFERENCES public.vet_billing_accounts(id) ON DELETE RESTRICT,
  invoice_number text NOT NULL UNIQUE,
  currency text NOT NULL DEFAULT 'KES' CHECK (currency ~ '^[A-Z]{3}$'),
  gross_amount numeric(12,2) NOT NULL CHECK (gross_amount > 0),
  commission_percent numeric(5,2) NOT NULL CHECK (commission_percent BETWEEN 0 AND 100),
  platform_commission numeric(12,2) NOT NULL CHECK (platform_commission >= 0),
  vet_net_amount numeric(12,2) NOT NULL CHECK (vet_net_amount >= 0),
  status text NOT NULL DEFAULT 'ISSUED'
    CHECK (status IN ('DRAFT','ISSUED','PENDING_PAYMENT','PAID','CANCELLED','REFUNDED')),
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (gross_amount = platform_commission + vet_net_amount)
);

CREATE TABLE IF NOT EXISTS public.vet_payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid REFERENCES public.vet_consultation_invoices(id) ON DELETE RESTRICT,
  subscription_id uuid REFERENCES public.vet_subscriptions(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider IN ('PAYSTACK','MPESA','STRIPE','MANUAL')),
  provider_reference text NOT NULL UNIQUE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','SUCCEEDED','FAILED','REFUNDED')),
  provider_payload jsonb,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((invoice_id IS NULL) <> (subscription_id IS NULL))
);

CREATE TABLE IF NOT EXISTS public.vet_payout_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL UNIQUE REFERENCES public.vet_consultation_invoices(id) ON DELETE RESTRICT,
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  gross_amount numeric(12,2) NOT NULL CHECK (gross_amount > 0),
  platform_commission numeric(12,2) NOT NULL CHECK (platform_commission >= 0),
  net_amount numeric(12,2) NOT NULL CHECK (net_amount >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','AVAILABLE','PAID','ON_HOLD','REVERSED')),
  available_at timestamptz,
  paid_at timestamptz,
  payout_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (gross_amount = platform_commission + net_amount)
);

CREATE INDEX IF NOT EXISTS idx_vet_invoices_farm ON public.vet_consultation_invoices(farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vet_invoices_vet ON public.vet_consultation_invoices(veterinarian_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vet_payments_status ON public.vet_payment_transactions(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vet_payment_one_pending_invoice
  ON public.vet_payment_transactions(invoice_id)
  WHERE invoice_id IS NOT NULL AND status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_vet_payouts_vet ON public.vet_payout_ledger(veterinarian_user_id, status, created_at);

ALTER TABLE public.vet_platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_billing_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_consultation_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_payout_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.vet_platform_settings, public.vet_billing_accounts,
  public.vet_subscriptions, public.vet_consultation_invoices,
  public.vet_payment_transactions, public.vet_payout_ledger
FROM anon, authenticated;

GRANT SELECT ON public.vet_platform_settings TO authenticated;
GRANT SELECT ON public.vet_billing_accounts, public.vet_subscriptions,
  public.vet_consultation_invoices, public.vet_payment_transactions,
  public.vet_payout_ledger TO authenticated;
GRANT ALL ON public.vet_platform_settings, public.vet_billing_accounts,
  public.vet_subscriptions, public.vet_consultation_invoices,
  public.vet_payment_transactions, public.vet_payout_ledger TO service_role;

CREATE POLICY vet_platform_settings_read_authenticated
  ON public.vet_platform_settings FOR SELECT TO authenticated USING (true);

CREATE POLICY vet_billing_accounts_read_owner_or_member
  ON public.vet_billing_accounts FOR SELECT TO authenticated
  USING (
    (account_type = 'INDIVIDUAL' AND owner_user_id = auth.uid())
    OR (account_type = 'CLINIC' AND public.vet_is_clinic_admin(clinic_id))
    OR public.is_platform_super_admin()
  );

CREATE POLICY vet_subscriptions_read_account
  ON public.vet_subscriptions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vet_billing_accounts a
      WHERE a.id = billing_account_id
        AND (
          (a.account_type = 'INDIVIDUAL' AND a.owner_user_id = auth.uid())
          OR (a.account_type = 'CLINIC' AND public.vet_is_clinic_member(a.clinic_id))
          OR public.is_platform_super_admin()
        )
    )
  );

CREATE POLICY vet_invoices_read_parties
  ON public.vet_consultation_invoices FOR SELECT TO authenticated
  USING (
    veterinarian_user_id = auth.uid()
    OR public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.farm_memberships fm
      WHERE fm.farm_id = public.vet_consultation_invoices.farm_id AND fm.user_id = auth.uid() AND fm.status = 'ACTIVE'
    )
  );

CREATE POLICY vet_payments_read_invoice_parties
  ON public.vet_payment_transactions FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_consultation_invoices i
      WHERE i.id = invoice_id
        AND (
          i.veterinarian_user_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.farm_memberships fm
            WHERE fm.farm_id = i.farm_id AND fm.user_id = auth.uid() AND fm.status = 'ACTIVE')
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.vet_subscriptions s
      JOIN public.vet_billing_accounts a ON a.id = s.billing_account_id
      WHERE s.id = subscription_id
        AND ((a.account_type = 'INDIVIDUAL' AND a.owner_user_id = auth.uid())
          OR (a.account_type = 'CLINIC' AND public.vet_is_clinic_member(a.clinic_id)))
    )
  );

CREATE POLICY vet_payouts_read_vet_or_admin
  ON public.vet_payout_ledger FOR SELECT TO authenticated
  USING (veterinarian_user_id = auth.uid() OR public.is_platform_super_admin());

-- Trusted service-role operations only. No authenticated user can directly
-- issue invoices, confirm payments, adjust commission, or mark payouts paid.


-- Trusted invoice issuance. The client may request checkout only after this
-- invoice exists; only service_role may issue it or snapshot commission.
CREATE SEQUENCE IF NOT EXISTS public.vet_invoice_number_seq;

CREATE OR REPLACE FUNCTION public.issue_vet_consultation_invoice(
  p_consultation_id uuid,
  p_billing_account_id uuid,
  p_gross_amount numeric,
  p_due_at timestamptz DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_consultation public.vet_consultations%ROWTYPE;
  v_account public.vet_billing_accounts%ROWTYPE;
  v_settings public.vet_platform_settings%ROWTYPE;
  v_invoice_id uuid;
  v_commission numeric(12,2);
  v_invoice_number text;
BEGIN
  IF p_gross_amount IS NULL OR p_gross_amount <= 0 THEN
    RAISE EXCEPTION 'Invoice amount must be greater than zero' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_consultation
  FROM public.vet_consultations
  WHERE id = p_consultation_id
  FOR UPDATE;

  IF NOT FOUND OR v_consultation.status <> 'COMPLETED' THEN
    RAISE EXCEPTION 'Only completed consultations can be invoiced' USING ERRCODE = '22023';
  END IF;

  IF NOT public.vet_has_farm_access(v_consultation.farm_id, v_consultation.veterinarian_user_id) THEN
    RAISE EXCEPTION 'The consulting veterinarian no longer has approved farm access'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_account
  FROM public.vet_billing_accounts
  WHERE id = p_billing_account_id AND status = 'ACTIVE';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active veterinary billing account not found' USING ERRCODE = '22023';
  END IF;

  IF v_account.account_type = 'INDIVIDUAL'
     AND v_account.owner_user_id <> v_consultation.veterinarian_user_id THEN
    RAISE EXCEPTION 'Individual billing account does not belong to the consulting veterinarian'
      USING ERRCODE = '42501';
  END IF;

  IF v_account.account_type = 'CLINIC'
     AND NOT EXISTS (
       SELECT 1 FROM public.vet_clinic_memberships m
       WHERE m.clinic_id = v_account.clinic_id
         AND m.user_id = v_consultation.veterinarian_user_id
         AND m.status = 'ACTIVE'
     ) THEN
    RAISE EXCEPTION 'Consulting veterinarian is not an active member of the billing clinic'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings
  FROM public.vet_platform_settings
  WHERE id = 1;

  v_commission := round(p_gross_amount * v_settings.consultation_commission_percent / 100, 2);
  v_invoice_number := 'VET-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' ||
    lpad(nextval('public.vet_invoice_number_seq')::text, 8, '0');

  INSERT INTO public.vet_consultation_invoices (
    consultation_id, farm_id, veterinarian_user_id, billing_account_id,
    invoice_number, currency, gross_amount, commission_percent,
    platform_commission, vet_net_amount, status, due_at
  ) VALUES (
    v_consultation.id, v_consultation.farm_id, v_consultation.veterinarian_user_id,
    v_account.id, v_invoice_number, v_settings.currency, p_gross_amount,
    v_settings.consultation_commission_percent, v_commission,
    p_gross_amount - v_commission, 'ISSUED', p_due_at
  )
  RETURNING id INTO v_invoice_id;

  INSERT INTO public.vet_payout_ledger (
    invoice_id, veterinarian_user_id, gross_amount, platform_commission,
    net_amount, currency, status
  ) VALUES (
    v_invoice_id, v_consultation.veterinarian_user_id, p_gross_amount,
    v_commission, p_gross_amount - v_commission, v_settings.currency, 'PENDING'
  );

  RETURN v_invoice_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.issue_vet_consultation_invoice(uuid, uuid, numeric, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_vet_consultation_invoice(uuid, uuid, numeric, timestamptz)
  TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_vet_consultation_payment(
  p_transaction_id uuid,
  p_provider_reference text,
  p_amount numeric,
  p_currency text,
  p_provider_payload jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.vet_payment_transactions%ROWTYPE;
BEGIN
  SELECT * INTO v_payment
  FROM public.vet_payment_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND OR v_payment.invoice_id IS NULL THEN
    RAISE EXCEPTION 'Veterinary consultation payment not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_payment.provider_reference <> p_provider_reference
     OR v_payment.amount <> p_amount
     OR upper(v_payment.currency) <> upper(p_currency) THEN
    RAISE EXCEPTION 'Payment reference, amount or currency mismatch' USING ERRCODE = '22023';
  END IF;

  IF v_payment.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('success', true, 'already_processed', true);
  END IF;

  IF v_payment.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Payment is not in a confirmable state' USING ERRCODE = '22023';
  END IF;

  UPDATE public.vet_payment_transactions
  SET status = 'SUCCEEDED',
      provider_payload = COALESCE(p_provider_payload, provider_payload),
      confirmed_at = now()
  WHERE id = v_payment.id;

  UPDATE public.vet_consultation_invoices
  SET status = 'PAID', paid_at = now(), updated_at = now()
  WHERE id = v_payment.invoice_id
    AND status IN ('ISSUED','PENDING_PAYMENT');

  UPDATE public.vet_payout_ledger
  SET status = 'AVAILABLE', available_at = now()
  WHERE invoice_id = v_payment.invoice_id
    AND status = 'PENDING';

  RETURN jsonb_build_object('success', true, 'already_processed', false);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_vet_consultation_payment(uuid,text,numeric,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_vet_consultation_payment(uuid,text,numeric,text,jsonb)
  TO service_role;
