/*
# Update sync_insurance_application_status for real Modela order fields

## Purpose
The live Modela GET order response uses different field names and status
indicators than originally assumed. This migration updates the
sync_insurance_application_status function to:

1. Map the real Modela `status` + `carrier_request_status` combination to
   the correct DairiQ lifecycle status.
2. Extract and persist quote fields (insurer_premium, service_fee, fee_tax,
   total, valid_until, carrier_quote_ref) from the order response into the
   insurance_quotes table when a quote becomes available.
3. Extract policy fields (policy_number, cover_start, cover_end,
   policy_document_url) from the order response.

## Real Modela order response fields (confirmed via live API probe)
- status: "submitted" (stays "submitted" through underwriting)
- status_message: human-readable description
- carrier_request_status: "queued" | "sent" | null
- carrier_quote_ref: "" until quote issued, then a reference string
- insurer_premium: null until quote issued, then a number
- fee_rate: "0.0500" (string, 5%)
- service_fee: null until quote issued, then a number
- fee_tax_rate: null until quote issued
- fee_tax: null until quote issued
- total: null until quote issued, then a number
- valid_until: null until quote issued, then a date string
- payment_reference, checkout_url, payment: null until payment
- policy_number, policy_document_url: null until policy issued
- cover_start, cover_end: null until policy issued

## Status mapping logic
- Modela status "submitted" + carrier_request_status "queued" or "sent"
  + insurer_premium is null → UNDERWRITING
- Modela status "submitted" + insurer_premium is not null → QUOTATION_AVAILABLE
- Modela status "additional_info_required" → ADDITIONAL_INFO_REQUIRED
- Modela status "awaiting_acceptance" → AWAITING_ACCEPTANCE
- Modela status "payment_initiated" → PAYMENT_INITIATED
- Modela status "payment_confirmed" → PAYMENT_CONFIRMED
- Modela status "policy_issued" → POLICY_ISSUED
- Modela status "active" → ACTIVE
- Modela status "expired" → EXPIRED
- Modela status "cancelled" → CANCELLED

## Changes
- Replaces the sync_insurance_application_status function with updated logic
- No table changes required (existing columns suffice)
*/

CREATE OR REPLACE FUNCTION public.sync_insurance_application_status(
  p_application_id uuid,
  p_modela_status text,
  p_modela_order_data jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current text;
  v_new text;
  v_carrier_request_status text;
  v_insurer_premium numeric;
  v_service_fee numeric;
  v_fee_tax numeric;
  v_total numeric;
  v_valid_until date;
  v_carrier_quote_ref text;
  v_pol_num text;
  v_pol_start date;
  v_pol_end date;
  v_pol_url text;
  v_status_message text;
BEGIN
  SELECT status INTO v_current FROM public.insurance_applications WHERE id = p_application_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002'; END IF;

  -- Extract fields from the real Modela order response
  v_carrier_request_status := p_modela_order_data->>'carrier_request_status';
  v_insurer_premium := NULLIF(p_modela_order_data->>'insurer_premium', '')::numeric;
  v_service_fee := NULLIF(p_modela_order_data->>'service_fee', '')::numeric;
  v_fee_tax := NULLIF(p_modela_order_data->>'fee_tax', '')::numeric;
  v_total := NULLIF(p_modela_order_data->>'total', '')::numeric;
  v_valid_until := NULLIF(p_modela_order_data->>'valid_until', '')::date;
  v_carrier_quote_ref := p_modela_order_data->>'carrier_quote_ref';
  v_status_message := p_modela_order_data->>'status_message';
  v_pol_num := p_modela_order_data->>'policy_number';
  v_pol_start := NULLIF(p_modela_order_data->>'cover_start', '')::date;
  v_pol_end := NULLIF(p_modela_order_data->>'cover_end', '')::date;
  v_pol_url := p_modela_order_data->>'policy_document_url';

  -- Determine the DairiQ lifecycle status from Modela's actual response.
  -- Modela keeps status="submitted" through underwriting; the real signal
  -- is carrier_request_status and whether insurer_premium has been set.
  v_new := CASE p_modela_status
    WHEN 'additional_info_required' THEN 'ADDITIONAL_INFO_REQUIRED'
    WHEN 'awaiting_acceptance' THEN 'AWAITING_ACCEPTANCE'
    WHEN 'payment_initiated' THEN 'PAYMENT_INITIATED'
    WHEN 'payment_confirmed' THEN 'PAYMENT_CONFIRMED'
    WHEN 'settlement_pending' THEN 'SETTLEMENT_PENDING'
    WHEN 'policy_issuance_pending' THEN 'POLICY_ISSUANCE_PENDING'
    WHEN 'policy_issued' THEN 'POLICY_ISSUED'
    WHEN 'active' THEN 'ACTIVE'
    WHEN 'expired' THEN 'EXPIRED'
    WHEN 'cancelled' THEN 'CANCELLED'
    WHEN 'quotation_available' THEN 'QUOTATION_AVAILABLE'
    ELSE v_current
  END;

  -- If Modela status is still "submitted", infer the lifecycle stage from
  -- carrier_request_status and quote availability.
  IF v_new = v_current AND p_modela_status = 'submitted' THEN
    IF v_insurer_premium IS NOT NULL AND v_carrier_quote_ref IS NOT NULL AND v_carrier_quote_ref <> '' THEN
      v_new := 'QUOTATION_AVAILABLE';
    ELSIF v_carrier_request_status IN ('queued', 'sent') THEN
      v_new := 'UNDERWRITING';
    ELSE
      v_new := 'SUBMITTED';
    END IF;
  END IF;

  -- Do not downgrade from terminal/active states
  IF v_new IN ('SUBMITTED', 'UNDERWRITING') AND v_current IN ('QUOTATION_AVAILABLE', 'AWAITING_ACCEPTANCE', 'PAYMENT_INITIATED', 'PAYMENT_CONFIRMED', 'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING', 'POLICY_ISSUED', 'ACTIVE') THEN
    v_new := v_current;
  END IF;

  -- Update the application
  UPDATE public.insurance_applications SET
    status = v_new,
    modela_status = p_modela_status,
    modela_response = p_modela_order_data,
    quote_requested_at = CASE WHEN v_new = 'UNDERWRITING' AND quote_requested_at IS NULL THEN now() ELSE quote_requested_at END,
    payment_confirmed_at = CASE WHEN v_new = 'PAYMENT_CONFIRMED' AND payment_confirmed_at IS NULL THEN now() ELSE payment_confirmed_at END,
    policy_issued_at = CASE WHEN v_new IN ('POLICY_ISSUED', 'ACTIVE') AND policy_issued_at IS NULL THEN now() ELSE policy_issued_at END,
    policy_number = COALESCE(v_pol_num, policy_number),
    policy_start_date = COALESCE(v_pol_start, policy_start_date),
    policy_end_date = COALESCE(v_pol_end, policy_end_date),
    policy_document_url = COALESCE(v_pol_url, policy_document_url),
    updated_at = now()
  WHERE id = p_application_id;

  -- When a quote becomes available, upsert the quote record
  IF v_new = 'QUOTATION_AVAILABLE' AND v_insurer_premium IS NOT NULL THEN
    INSERT INTO public.insurance_quotes (
      application_id, quote_reference, modela_quote_ref, status,
      premium, modela_fee, fee_tax, total_payable,
      quote_expiry, insurer_response, responded_at, requested_at
    ) VALUES (
      p_application_id,
      v_carrier_quote_ref,
      v_carrier_quote_ref,
      'AVAILABLE',
      v_insurer_premium,
      v_service_fee,
      v_fee_tax,
      v_total,
      v_valid_until,
      p_modela_order_data,
      now(),
      now()
    )
    ON CONFLICT DO NOTHING;
  END IF;
END;
$$;
