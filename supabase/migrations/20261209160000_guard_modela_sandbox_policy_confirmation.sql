-- Keep synthetic Modela sandbox lifecycle states separate from real policy issuance.
-- A live application is ACTIVE only when Modela confirms cover_in_force=true.

CREATE OR REPLACE FUNCTION public.sync_insurance_application_status(p_application_id uuid, p_modela_status text, p_modela_order_data jsonb)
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
  v_fee_tax numeric;
  v_total numeric;
  v_valid_until date;
  v_carrier_quote_ref text;
  v_pol_num text;
  v_pol_start date;
  v_pol_end date;
  v_pol_url text;
  v_status_message text;
  v_requested_at timestamptz;
  v_is_sandbox boolean := false;
  v_cover_in_force boolean := false;
BEGIN
  v_is_sandbox := COALESCE(p_modela_order_data->>'environment' = 'sandbox', false)
    OR COALESCE(p_modela_order_data->>'synthetic' = 'true', false);
  v_cover_in_force := COALESCE(p_modela_order_data->>'cover_in_force' = 'true', false);

  SELECT status, quote_requested_at
    INTO v_current, v_requested_at
    FROM public.insurance_applications
   WHERE id = p_application_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002';
  END IF;

  v_carrier_request_status := lower(COALESCE(p_modela_order_data->>'carrier_request_status',''));
  v_insurer_premium := NULLIF(COALESCE(
    p_modela_order_data->>'insurer_premium',
    p_modela_order_data->'pricing'->>'insurer_premium',
    p_modela_order_data->'quote'->>'premium'
  ), '')::numeric;
  v_service_fee := NULLIF(COALESCE(
    p_modela_order_data->>'service_fee',
    p_modela_order_data->>'modela_fee',
    p_modela_order_data->'pricing'->>'service_fee',
    p_modela_order_data->'pricing'->>'modela_fee',
    p_modela_order_data->'quote'->>'modela_fee',
    p_modela_order_data->'quote'->>'fee'
  ), '')::numeric;
  v_fee_tax := NULLIF(COALESCE(
    p_modela_order_data->>'fee_tax',
    p_modela_order_data->'pricing'->>'fee_tax',
    p_modela_order_data->'quote'->>'fee_tax',
    p_modela_order_data->'quote'->>'tax'
  ), '')::numeric;
  v_total := NULLIF(COALESCE(
    p_modela_order_data->>'total',
    p_modela_order_data->>'total_payable',
    p_modela_order_data->'pricing'->>'total',
    p_modela_order_data->'quote'->>'total_payable',
    p_modela_order_data->'quote'->>'total'
  ), '')::numeric;
  v_valid_until := NULLIF(COALESCE(
    p_modela_order_data->>'valid_until',
    p_modela_order_data->'quote'->>'expiry'
  ), '')::date;
  v_carrier_quote_ref := COALESCE(
    NULLIF(p_modela_order_data->>'carrier_quote_ref',''),
    NULLIF(p_modela_order_data->>'quote_reference',''),
    NULLIF(p_modela_order_data->>'quote_ref',''),
    NULLIF(p_modela_order_data->'quote'->>'reference',''),
    NULLIF(p_modela_order_data->'quote'->>'quote_ref','')
  );
  v_status_message := p_modela_order_data->>'status_message';
  v_pol_num := CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(p_modela_order_data->>'policy_reference', p_modela_order_data->>'policy_number') END;
  v_pol_start := CASE WHEN v_is_sandbox THEN NULL ELSE NULLIF(COALESCE(p_modela_order_data->>'policy_start_date', p_modela_order_data->>'cover_start'), '')::date END;
  v_pol_end := CASE WHEN v_is_sandbox THEN NULL ELSE NULLIF(COALESCE(p_modela_order_data->>'policy_end_date', p_modela_order_data->>'cover_end'), '')::date END;
  v_pol_url := CASE WHEN v_is_sandbox THEN NULL ELSE p_modela_order_data->>'policy_document_url' END;

  v_new := CASE lower(COALESCE(p_modela_status,''))
    WHEN 'additional_info_required' THEN 'ADDITIONAL_INFO_REQUIRED'
    WHEN 'awaiting_acceptance' THEN 'AWAITING_ACCEPTANCE'
    WHEN 'payment_initiated' THEN 'PAYMENT_INITIATED'
    WHEN 'payment_confirmed' THEN 'PAYMENT_CONFIRMED'
    WHEN 'settlement_pending' THEN 'SETTLEMENT_PENDING'
    WHEN 'policy_issuance_pending' THEN 'POLICY_ISSUANCE_PENDING'
    WHEN 'policy_issued' THEN CASE WHEN v_is_sandbox THEN 'POLICY_ISSUANCE_PENDING' ELSE 'POLICY_ISSUED' END
    WHEN 'active' THEN CASE WHEN v_is_sandbox OR NOT v_cover_in_force THEN 'POLICY_ISSUANCE_PENDING' ELSE 'ACTIVE' END
    WHEN 'expired' THEN 'EXPIRED'
    WHEN 'cancelled' THEN 'CANCELLED'
    WHEN 'quotation_available' THEN 'QUOTATION_AVAILABLE'
    WHEN 'quoted' THEN 'QUOTATION_AVAILABLE'
    ELSE v_current
  END;

  IF v_insurer_premium IS NOT NULL AND v_carrier_quote_ref IS NOT NULL THEN
    v_new := 'QUOTATION_AVAILABLE';
  ELSIF lower(COALESCE(p_modela_status,'')) IN ('submitted','underwriting','quoted','quote_pending')
     OR v_carrier_request_status IN ('queued','sent','simulated_quoted') THEN
    IF v_current NOT IN ('QUOTATION_AVAILABLE','AWAITING_ACCEPTANCE','PAYMENT_INITIATED',
      'PAYMENT_CONFIRMED','SETTLEMENT_PENDING','POLICY_ISSUANCE_PENDING',
      'POLICY_ISSUED','ACTIVE','EXPIRED','CANCELLED','REJECTED') THEN
      v_new := 'UNDERWRITING';
    END IF;
  END IF;

  IF v_new IN ('SUBMITTED','UNDERWRITING') AND v_current IN (
    'QUOTATION_AVAILABLE','AWAITING_ACCEPTANCE','PAYMENT_INITIATED','PAYMENT_CONFIRMED',
    'SETTLEMENT_PENDING','POLICY_ISSUANCE_PENDING','POLICY_ISSUED','ACTIVE'
  ) THEN
    v_new := v_current;
  END IF;

  UPDATE public.insurance_applications SET
    status = v_new,
    modela_status = p_modela_status,
    modela_response = p_modela_order_data,
    quote_requested_at = CASE
      WHEN v_new = 'UNDERWRITING' AND quote_requested_at IS NULL THEN now()
      ELSE quote_requested_at
    END,
    payment_confirmed_at = CASE WHEN v_new = 'PAYMENT_CONFIRMED' AND payment_confirmed_at IS NULL THEN now() ELSE payment_confirmed_at END,
    policy_issued_at = CASE
      WHEN v_is_sandbox THEN NULL
      WHEN v_new IN ('POLICY_ISSUED','ACTIVE') AND NULLIF(COALESCE(p_modela_order_data->>'issued_at', p_modela_order_data->>'policy_issued_at'), '') IS NOT NULL
        THEN NULLIF(COALESCE(p_modela_order_data->>'issued_at', p_modela_order_data->>'policy_issued_at'), '')::timestamptz
      ELSE policy_issued_at
    END,
    policy_number = CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(v_pol_num, policy_number) END,
    policy_start_date = CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(v_pol_start, policy_start_date) END,
    policy_end_date = CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(v_pol_end, policy_end_date) END,
    policy_document_url = CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(v_pol_url, policy_document_url) END,
    updated_at = now()
  WHERE id = p_application_id;

  IF v_new = 'QUOTATION_AVAILABLE' AND v_insurer_premium IS NOT NULL AND v_carrier_quote_ref IS NOT NULL THEN
    INSERT INTO public.insurance_quotes (
      application_id, quote_reference, modela_quote_ref, status,
      insurer_name, premium, modela_fee, fee_tax, total_payable,
      quote_expiry, insurer_response, responded_at, requested_at
    ) VALUES (
      p_application_id,
      v_carrier_quote_ref,
      v_carrier_quote_ref,
      'AVAILABLE',
      COALESCE(p_modela_order_data->>'insurer', p_modela_order_data->'quote'->>'insurer_name'),
      v_insurer_premium,
      v_service_fee,
      v_fee_tax,
      v_total,
      v_valid_until,
      p_modela_order_data,
      now(),
      v_requested_at
    )
    ON CONFLICT (application_id, modela_quote_ref)
      WHERE modela_quote_ref IS NOT NULL AND modela_quote_ref <> ''
    DO UPDATE SET
      quote_reference = EXCLUDED.quote_reference,
      status = 'AVAILABLE',
      insurer_name = COALESCE(EXCLUDED.insurer_name, insurance_quotes.insurer_name),
      premium = EXCLUDED.premium,
      modela_fee = COALESCE(EXCLUDED.modela_fee, insurance_quotes.modela_fee),
      fee_tax = COALESCE(EXCLUDED.fee_tax, insurance_quotes.fee_tax),
      total_payable = COALESCE(EXCLUDED.total_payable, insurance_quotes.total_payable),
      quote_expiry = COALESCE(EXCLUDED.quote_expiry, insurance_quotes.quote_expiry),
      insurer_response = EXCLUDED.insurer_response,
      responded_at = now(),
      requested_at = COALESCE(insurance_quotes.requested_at, EXCLUDED.requested_at);
  END IF;
END;
$function$
;

-- Correct sandbox records previously marked as issued/active by the old mapping.
UPDATE public.insurance_applications
SET status = 'POLICY_ISSUANCE_PENDING',
    policy_issued_at = NULL,
    policy_number = NULL,
    policy_start_date = NULL,
    policy_end_date = NULL,
    policy_document_url = NULL,
    updated_at = now()
WHERE (modela_response->>'environment' = 'sandbox' OR modela_response->>'synthetic' = 'true')
  AND status IN ('POLICY_ISSUED', 'ACTIVE');
