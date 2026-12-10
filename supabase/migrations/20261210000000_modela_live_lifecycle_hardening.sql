-- Modela live lifecycle hardening. Apply through reviewed migrations only.
ALTER TABLE public.insurance_quotes
  ADD COLUMN IF NOT EXISTS partner_fee numeric;

ALTER TABLE public.insurance_applications
  ADD COLUMN IF NOT EXISTS payment_idempotency_key text;

-- Remove duplicate non-null Modela quote references before enforcing idempotency.
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY application_id, modela_quote_ref
           ORDER BY responded_at DESC NULLS LAST, created_at DESC, id
         ) AS rn
  FROM public.insurance_quotes
  WHERE modela_quote_ref IS NOT NULL
)
DELETE FROM public.insurance_quotes q
USING ranked r
WHERE q.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_insurance_quotes_application_modela_ref
  ON public.insurance_quotes (application_id, modela_quote_ref)
  WHERE modela_quote_ref IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_insurance_application_status(
  p_application_id uuid,
  p_modela_status text,
  p_modela_order_data jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_current text;
  v_new text;
  v_carrier_request_status text;
  v_insurer_premium numeric;
  v_service_fee numeric;
  v_partner_fee numeric;
  v_fee_tax numeric;
  v_total numeric;
  v_valid_until date;
  v_carrier_quote_ref text;
  v_pol_num text;
  v_pol_start date;
  v_pol_end date;
  v_pol_url text;
  v_cover_in_force boolean;
BEGIN
  SELECT status INTO v_current
  FROM public.insurance_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002';
  END IF;

  v_carrier_request_status := p_modela_order_data->>'carrier_request_status';
  v_insurer_premium := NULLIF(p_modela_order_data->>'insurer_premium', '')::numeric;
  v_service_fee := NULLIF(COALESCE(p_modela_order_data->>'modela_fee', p_modela_order_data->>'service_fee'), '')::numeric;
  v_partner_fee := NULLIF(p_modela_order_data->>'partner_fee', '')::numeric;
  v_fee_tax := NULLIF(p_modela_order_data->>'fee_tax', '')::numeric;
  v_total := NULLIF(COALESCE(p_modela_order_data->>'total_payable', p_modela_order_data->>'total'), '')::numeric;
  v_valid_until := NULLIF(COALESCE(p_modela_order_data->>'quote_expiry', p_modela_order_data->>'valid_until'), '')::date;
  v_carrier_quote_ref := COALESCE(p_modela_order_data->>'carrier_quote_ref', p_modela_order_data->>'quote_reference');
  v_pol_num := p_modela_order_data->>'policy_number';
  v_pol_start := NULLIF(COALESCE(p_modela_order_data->>'cover_start', p_modela_order_data->>'policy_start_date'), '')::date;
  v_pol_end := NULLIF(COALESCE(p_modela_order_data->>'cover_end', p_modela_order_data->>'policy_end_date'), '')::date;
  v_pol_url := NULLIF(p_modela_order_data->>'policy_document_url', '');
  v_cover_in_force := COALESCE((p_modela_order_data->>'cover_in_force')::boolean, false);

  v_new := CASE lower(p_modela_status)
    WHEN 'additional_info_required' THEN 'ADDITIONAL_INFO_REQUIRED'
    WHEN 'awaiting_acceptance' THEN 'AWAITING_ACCEPTANCE'
    WHEN 'payment_initiated' THEN 'PAYMENT_INITIATED'
    WHEN 'payment_confirmed' THEN 'PAYMENT_CONFIRMED'
    WHEN 'settlement_pending' THEN 'SETTLEMENT_PENDING'
    WHEN 'policy_issuance_pending' THEN 'POLICY_ISSUANCE_PENDING'
    WHEN 'policy_issued' THEN 'POLICY_ISSUED'
    WHEN 'active' THEN CASE
      WHEN v_cover_in_force AND v_pol_num IS NOT NULL AND v_pol_start IS NOT NULL AND v_pol_end IS NOT NULL
        THEN 'ACTIVE'
      WHEN v_pol_num IS NOT NULL THEN 'POLICY_ISSUED'
      ELSE 'POLICY_ISSUANCE_PENDING'
    END
    WHEN 'expired' THEN 'EXPIRED'
    WHEN 'cancelled' THEN 'CANCELLED'
    WHEN 'quotation_available' THEN 'QUOTATION_AVAILABLE'
    WHEN 'declined' THEN 'REJECTED'
    WHEN 'quote_expired' THEN 'EXPIRED'
    WHEN 'payment_failed' THEN 'PAYMENT_FAILED'
    WHEN 'payment_uncertain' THEN 'PAYMENT_UNCERTAIN'
    WHEN 'refunded' THEN 'REFUNDED'
    ELSE v_current
  END;

  IF v_new = v_current AND lower(p_modela_status) = 'submitted' THEN
    IF v_insurer_premium IS NOT NULL AND COALESCE(v_carrier_quote_ref, '') <> '' THEN
      v_new := 'QUOTATION_AVAILABLE';
    ELSIF v_carrier_request_status IN ('queued', 'sent') THEN
      v_new := 'UNDERWRITING';
    ELSE
      v_new := 'SUBMITTED';
    END IF;
  END IF;

  -- Never regress a progressed application due to a stale order response.
  IF v_new IN ('SUBMITTED', 'UNDERWRITING', 'QUOTE_PENDING')
     AND v_current IN ('QUOTATION_AVAILABLE', 'AWAITING_ACCEPTANCE', 'PAYMENT_INITIATED',
       'PAYMENT_CONFIRMED', 'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING',
       'POLICY_ISSUED', 'ACTIVE') THEN
    v_new := v_current;
  END IF;

  UPDATE public.insurance_applications
  SET status = v_new,
      modela_status = p_modela_status,
      modela_response = p_modela_order_data,
      quote_requested_at = CASE WHEN v_new = 'UNDERWRITING' AND quote_requested_at IS NULL THEN now() ELSE quote_requested_at END,
      payment_confirmed_at = CASE WHEN v_new IN ('PAYMENT_CONFIRMED','SETTLEMENT_PENDING','POLICY_ISSUANCE_PENDING','POLICY_ISSUED','ACTIVE') AND payment_confirmed_at IS NULL THEN now() ELSE payment_confirmed_at END,
      policy_issued_at = CASE WHEN v_new IN ('POLICY_ISSUED','ACTIVE') AND policy_issued_at IS NULL THEN now() ELSE policy_issued_at END,
      policy_number = COALESCE(v_pol_num, policy_number),
      policy_start_date = COALESCE(v_pol_start, policy_start_date),
      policy_end_date = COALESCE(v_pol_end, policy_end_date),
      policy_document_url = COALESCE(v_pol_url, policy_document_url),
      updated_at = now()
  WHERE id = p_application_id;

  IF v_new = 'QUOTATION_AVAILABLE' AND v_insurer_premium IS NOT NULL AND COALESCE(v_carrier_quote_ref, '') <> '' THEN
    INSERT INTO public.insurance_quotes (
      application_id, quote_reference, modela_quote_ref, status,
      premium, modela_fee, partner_fee, fee_tax, total_payable,
      quote_expiry, insurer_response, responded_at, requested_at
    ) VALUES (
      p_application_id, v_carrier_quote_ref, v_carrier_quote_ref, 'AVAILABLE',
      v_insurer_premium, v_service_fee, v_partner_fee, v_fee_tax, v_total,
      v_valid_until, p_modela_order_data, now(), now()
    )
    ON CONFLICT (application_id, modela_quote_ref) WHERE modela_quote_ref IS NOT NULL
    DO UPDATE SET
      premium = EXCLUDED.premium,
      modela_fee = EXCLUDED.modela_fee,
      partner_fee = EXCLUDED.partner_fee,
      fee_tax = EXCLUDED.fee_tax,
      total_payable = EXCLUDED.total_payable,
      quote_expiry = EXCLUDED.quote_expiry,
      insurer_response = EXCLUDED.insurer_response,
      responded_at = EXCLUDED.responded_at
    WHERE public.insurance_quotes.status <> 'ACCEPTED';
  END IF;
END;
$function$;
