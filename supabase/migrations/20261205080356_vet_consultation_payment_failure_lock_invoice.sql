CREATE OR REPLACE FUNCTION public.fail_vet_consultation_payment(
  p_transaction_id uuid,
  p_provider_payload jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_payment public.vet_payment_transactions%ROWTYPE;
  v_has_pending boolean;
BEGIN
  SELECT * INTO v_payment
  FROM public.vet_payment_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;
  IF NOT FOUND OR v_payment.invoice_id IS NULL THEN
    RAISE EXCEPTION 'Veterinary consultation payment not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_payment.status = 'SUCCEEDED' THEN
    RETURN jsonb_build_object('success', false, 'already_processed', true, 'status', 'SUCCEEDED');
  END IF;
  IF v_payment.status <> 'PENDING' THEN
    RETURN jsonb_build_object('success', true, 'already_processed', true, 'status', v_payment.status);
  END IF;

  -- Serialize failure handling with invoice confirmation and new checkout inserts.
  PERFORM 1 FROM public.vet_consultation_invoices
  WHERE id = v_payment.invoice_id
  FOR UPDATE;

  UPDATE public.vet_payment_transactions
  SET status = 'FAILED', provider_payload = COALESCE(p_provider_payload, provider_payload)
  WHERE id = p_transaction_id AND status = 'PENDING';

  SELECT EXISTS (
    SELECT 1 FROM public.vet_payment_transactions
    WHERE invoice_id = v_payment.invoice_id AND status = 'PENDING'
  ) INTO v_has_pending;
  IF NOT v_has_pending THEN
    UPDATE public.vet_consultation_invoices
    SET status = 'ISSUED', updated_at = now()
    WHERE id = v_payment.invoice_id AND status = 'PENDING_PAYMENT';
  END IF;

  RETURN jsonb_build_object('success', true, 'already_processed', false, 'invoice_released', NOT v_has_pending);
END;
$$;
