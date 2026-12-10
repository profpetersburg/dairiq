-- Additive production enrichment for Modela live quote/payment lifecycle.
-- No existing applications, accepted quotes or policy records are rewritten here.

ALTER TABLE public.insurance_quotes
  ADD COLUMN IF NOT EXISTS partner_fee numeric,
  ADD COLUMN IF NOT EXISTS partner_fee_accepted boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS uq_insurance_quotes_application_modela_ref
  ON public.insurance_quotes (application_id, modela_quote_ref)
  WHERE modela_quote_ref IS NOT NULL AND modela_quote_ref <> '';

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
  v_cover_in_force boolean := false;
  v_is_sandbox boolean := false;
  v_is_verified_synthetic boolean := false;
BEGIN
  v_is_sandbox := COALESCE(p_modela_order_data->>'environment'='sandbox', false)
    OR COALESCE(p_modela_order_data->>'synthetic'='true', false);
  v_cover_in_force := COALESCE(p_modela_order_data->>'cover_in_force'='true', false);
  v_is_verified_synthetic := COALESCE(p_modela_order_data->>'environment'='sandbox', false)
    AND COALESCE(p_modela_order_data->>'synthetic'='true', false)
    AND NOT v_cover_in_force;

  SELECT status INTO v_current
  FROM public.insurance_applications
  WHERE id = p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application not found' USING ERRCODE='P0002';
  END IF;

  v_carrier_request_status := lower(COALESCE(p_modela_order_data->>'carrier_request_status',''));
  v_insurer_premium := NULLIF(COALESCE(
    p_modela_order_data->>'insurer_premium',
    p_modela_order_data->'pricing'->>'insurer_premium',
    p_modela_order_data->'quote'->>'premium'
  ),'')::numeric;
  v_service_fee := NULLIF(COALESCE(
    p_modela_order_data->>'modela_fee',
    p_modela_order_data->>'service_fee',
    p_modela_order_data->'pricing'->>'modela_fee'
  ),'')::numeric;
  v_partner_fee := NULLIF(COALESCE(
    p_modela_order_data->>'partner_fee',
    p_modela_order_data->'pricing'->>'partner_fee'
  ),'')::numeric;
  v_fee_tax := NULLIF(COALESCE(
    p_modela_order_data->>'fee_tax',
    p_modela_order_data->'pricing'->>'fee_tax'
  ),'')::numeric;
  v_total := NULLIF(COALESCE(
    p_modela_order_data->>'total_payable',
    p_modela_order_data->>'total',
    p_modela_order_data->'pricing'->>'total'
  ),'')::numeric;
  v_valid_until := NULLIF(COALESCE(
    p_modela_order_data->>'quote_expiry',
    p_modela_order_data->>'valid_until',
    p_modela_order_data->'quote'->>'expiry'
  ),'')::date;
  v_carrier_quote_ref := COALESCE(
    p_modela_order_data->>'carrier_quote_ref',
    p_modela_order_data->>'quote_reference',
    p_modela_order_data->'quote'->>'reference'
  );
  v_pol_num := COALESCE(p_modela_order_data->>'policy_number', p_modela_order_data->>'policy_reference');
  v_pol_start := NULLIF(COALESCE(
    p_modela_order_data->>'cover_start',
    p_modela_order_data->>'policy_start_date'
  ),'')::date;
  v_pol_end := NULLIF(COALESCE(
    p_modela_order_data->>'cover_end',
    p_modela_order_data->>'policy_end_date'
  ),'')::date;
  v_pol_url := NULLIF(p_modela_order_data->>'policy_document_url','');

  v_new := CASE lower(COALESCE(p_modela_status,''))
    WHEN 'additional_info_required' THEN 'ADDITIONAL_INFO_REQUIRED'
    WHEN 'awaiting_acceptance' THEN 'AWAITING_ACCEPTANCE'
    WHEN 'payment_initiated' THEN 'PAYMENT_INITIATED'
    WHEN 'payment_pending' THEN 'PAYMENT_INITIATED'
    WHEN 'payment_received' THEN 'PAYMENT_CONFIRMED'
    WHEN 'payment_confirmed' THEN 'PAYMENT_CONFIRMED'
    WHEN 'settlement_pending' THEN 'SETTLEMENT_PENDING'
    WHEN 'issuance_pending' THEN 'POLICY_ISSUANCE_PENDING'
    WHEN 'policy_issuance_pending' THEN 'POLICY_ISSUANCE_PENDING'
    WHEN 'policy_issued' THEN CASE
      WHEN NOT v_is_sandbox AND v_pol_num IS NOT NULL AND v_pol_start IS NOT NULL AND v_pol_end IS NOT NULL
        THEN 'POLICY_ISSUED' ELSE 'POLICY_ISSUANCE_PENDING' END
    WHEN 'issued' THEN CASE
      WHEN NOT v_is_sandbox AND v_pol_num IS NOT NULL AND v_pol_start IS NOT NULL AND v_pol_end IS NOT NULL
        THEN 'POLICY_ISSUED' ELSE 'POLICY_ISSUANCE_PENDING' END
    WHEN 'active' THEN CASE
      WHEN v_is_sandbox THEN 'POLICY_ISSUANCE_PENDING'
      WHEN v_cover_in_force AND v_pol_num IS NOT NULL AND v_pol_start IS NOT NULL AND v_pol_end IS NOT NULL THEN 'ACTIVE'
      WHEN v_pol_num IS NOT NULL AND v_pol_start IS NOT NULL AND v_pol_end IS NOT NULL THEN 'POLICY_ISSUED'
      ELSE 'POLICY_ISSUANCE_PENDING'
    END
    WHEN 'expired' THEN 'EXPIRED'
    WHEN 'quote_expired' THEN 'EXPIRED'
    WHEN 'cancelled' THEN 'CANCELLED'
    WHEN 'declined' THEN 'REJECTED'
    WHEN 'payment_failed' THEN 'PAYMENT_FAILED'
    WHEN 'payment_uncertain' THEN 'PAYMENT_UNCERTAIN'
    WHEN 'refund_pending' THEN 'REFUND_PENDING'
    WHEN 'refunded' THEN 'REFUNDED'
    WHEN 'quotation_available' THEN 'QUOTATION_AVAILABLE'
    WHEN 'quoted' THEN 'QUOTATION_AVAILABLE'
    ELSE v_current
  END;

  IF v_is_sandbox AND v_new='QUOTATION_AVAILABLE' THEN
    IF v_is_verified_synthetic AND v_insurer_premium IS NOT NULL
       AND COALESCE(v_carrier_quote_ref,'')<>'' THEN
      v_new := 'QUOTATION_AVAILABLE';
    ELSE
      v_new := v_current;
    END IF;
  ELSIF NOT v_is_sandbox AND v_insurer_premium IS NOT NULL
     AND COALESCE(v_carrier_quote_ref,'')<>'' THEN
    v_new := 'QUOTATION_AVAILABLE';
  ELSIF lower(COALESCE(p_modela_status,'')) IN ('submitted','underwriting','quote_pending')
     OR v_carrier_request_status IN ('queued','sent','simulated_quoted') THEN
    IF v_current NOT IN (
      'QUOTATION_AVAILABLE','AWAITING_ACCEPTANCE','PAYMENT_INITIATED',
      'PAYMENT_CONFIRMED','SETTLEMENT_PENDING','POLICY_ISSUANCE_PENDING',
      'POLICY_ISSUED','ACTIVE','EXPIRED','CANCELLED','REJECTED'
    ) THEN
      v_new := CASE WHEN v_carrier_request_status IN ('queued','sent')
        THEN 'UNDERWRITING' ELSE 'SUBMITTED' END;
    END IF;
  END IF;

  -- Terminal outcomes cannot be reopened by a delayed or duplicated webhook.
  IF v_current IN ('CANCELLED','REJECTED','EXPIRED','REFUNDED','PAYMENT_FAILED')
     AND v_new <> v_current THEN
    v_new := v_current;
  END IF;

  -- Ignore stale early-stage events after payment/issuance has progressed.
  IF v_new IN ('SUBMITTED','UNDERWRITING','QUOTE_PENDING','QUOTATION_AVAILABLE','AWAITING_ACCEPTANCE')
     AND v_current IN (
       'PAYMENT_INITIATED','PAYMENT_CONFIRMED','SETTLEMENT_PENDING',
       'POLICY_ISSUANCE_PENDING','POLICY_ISSUED','ACTIVE','EXPIRED','CANCELLED','REJECTED'
     ) THEN
    v_new := v_current;
  END IF;

  UPDATE public.insurance_applications
  SET status = v_new,
      modela_status = p_modela_status,
      modela_response = p_modela_order_data,
      quote_requested_at = CASE
        WHEN v_new='UNDERWRITING' AND quote_requested_at IS NULL THEN now()
        ELSE quote_requested_at
      END,
      payment_confirmed_at = CASE
        WHEN v_new IN ('PAYMENT_CONFIRMED','SETTLEMENT_PENDING','POLICY_ISSUANCE_PENDING','POLICY_ISSUED','ACTIVE')
             AND payment_confirmed_at IS NULL THEN now()
        ELSE payment_confirmed_at
      END,
      policy_issued_at = CASE
        WHEN v_is_sandbox THEN NULL
        WHEN v_new IN ('POLICY_ISSUED','ACTIVE') AND policy_issued_at IS NULL THEN now()
        ELSE policy_issued_at
      END,
      policy_number = CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(v_pol_num,policy_number) END,
      policy_start_date = CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(v_pol_start,policy_start_date) END,
      policy_end_date = CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(v_pol_end,policy_end_date) END,
      policy_document_url = CASE WHEN v_is_sandbox THEN NULL ELSE COALESCE(v_pol_url,policy_document_url) END,
      updated_at = now()
  WHERE id = p_application_id;

  IF v_new='QUOTATION_AVAILABLE' AND v_insurer_premium IS NOT NULL
     AND COALESCE(v_carrier_quote_ref,'')<>''
     AND (NOT v_is_sandbox OR v_is_verified_synthetic) THEN
    INSERT INTO public.insurance_quotes(
      application_id,quote_reference,modela_quote_ref,status,
      premium,modela_fee,partner_fee,fee_tax,total_payable,quote_expiry,
      insurer_response,responded_at,requested_at
    )
    VALUES(
      p_application_id,v_carrier_quote_ref,v_carrier_quote_ref,'AVAILABLE',
      v_insurer_premium,v_service_fee,v_partner_fee,v_fee_tax,v_total,v_valid_until,
      p_modela_order_data,now(),now()
    )
    ON CONFLICT (application_id,modela_quote_ref)
      WHERE modela_quote_ref IS NOT NULL AND modela_quote_ref<>''
    DO UPDATE SET
      premium=EXCLUDED.premium,
      modela_fee=EXCLUDED.modela_fee,
      partner_fee=EXCLUDED.partner_fee,
      fee_tax=EXCLUDED.fee_tax,
      total_payable=EXCLUDED.total_payable,
      quote_expiry=EXCLUDED.quote_expiry,
      insurer_response=EXCLUDED.insurer_response,
      responded_at=EXCLUDED.responded_at
    WHERE public.insurance_quotes.status<>'ACCEPTED';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_insurance_application_status(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_insurance_application_status(uuid,text,jsonb) TO service_role;
