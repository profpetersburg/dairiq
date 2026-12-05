-- Veterinary subscription payment lifecycle: service-role-only provisioning and confirmation.
CREATE UNIQUE INDEX IF NOT EXISTS uq_vet_payment_one_pending_subscription
  ON public.vet_payment_transactions(subscription_id)
  WHERE subscription_id IS NOT NULL AND status = 'PENDING';

CREATE OR REPLACE FUNCTION public.confirm_vet_subscription_payment(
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
  v_subscription public.vet_subscriptions%ROWTYPE;
  v_period_start timestamptz;
  v_period_end timestamptz;
BEGIN
  SELECT * INTO v_payment
  FROM public.vet_payment_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND OR v_payment.subscription_id IS NULL THEN
    RAISE EXCEPTION 'Veterinary subscription payment not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_payment.provider <> 'PAYSTACK'
     OR v_payment.provider_reference <> p_provider_reference
     OR v_payment.amount <> p_amount
     OR upper(v_payment.currency) <> upper(p_currency) THEN
    RAISE EXCEPTION 'Subscription payment reference, amount or currency mismatch'
      USING ERRCODE = '22023';
  END IF;

  IF v_payment.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('success', true, 'already_processed', true);
  END IF;
  IF v_payment.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Subscription payment is not confirmable' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_subscription
  FROM public.vet_subscriptions
  WHERE id = v_payment.subscription_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Veterinary subscription not found' USING ERRCODE = 'P0002';
  END IF;

  v_period_start := GREATEST(now(), COALESCE(v_subscription.paid_through_at, now()));
  IF v_subscription.billing_cycle = 'annual' THEN
    v_period_end := v_period_start + interval '1 year';
  ELSE
    v_period_end := v_period_start + interval '1 month';
  END IF;

  UPDATE public.vet_payment_transactions
  SET status = 'SUCCEEDED', provider_payload = COALESCE(p_provider_payload, provider_payload),
      confirmed_at = now()
  WHERE id = v_payment.id;

  UPDATE public.vet_subscriptions
  SET status = 'ACTIVE',
      current_period_starts_at = v_period_start,
      current_period_ends_at = v_period_end,
      paid_through_at = v_period_end,
      grace_period_ends_at = NULL,
      updated_at = now()
  WHERE id = v_subscription.id;

  RETURN jsonb_build_object('success', true, 'already_processed', false,
    'subscription_id', v_subscription.id, 'paid_through_at', v_period_end);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_vet_subscription_payment(uuid,text,numeric,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_vet_subscription_payment(uuid,text,numeric,text,jsonb)
  TO service_role;
