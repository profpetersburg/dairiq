-- Keep driver wallet display and withdrawal validation on the same net-of-commission basis.
-- Paid payouts are deducted from lifetime completed-delivery earnings, while pending
-- and approved requests reserve funds. Serialize requests per driver to prevent double spend.

CREATE OR REPLACE FUNCTION public.driver_available_balance()
RETURNS TABLE(total_earnings numeric, pending_requests numeric, available_balance numeric, currency text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_driver_id uuid; v_total_earnings numeric := 0; v_pending numeric := 0;
  v_paid numeric := 0; v_currency text := 'KES';
BEGIN
  v_driver_id := public.current_driver_id();
  IF v_driver_id IS NULL THEN RETURN; END IF;

  SELECT COALESCE(SUM(GREATEST(COALESCE(a.fee_to_driver, 0) - COALESCE(a.driver_commission_amount, 0), 0)), 0)
  INTO v_total_earnings
  FROM public.delivery_assignments a
  WHERE a.driver_id = v_driver_id AND a.status = 'COMPLETED';

  SELECT o.currency INTO v_currency
  FROM public.delivery_assignments a
  JOIN public.marketplace_orders o ON o.id = a.order_id
  WHERE a.driver_id = v_driver_id AND a.status = 'COMPLETED'
  ORDER BY a.completed_at ASC NULLS LAST, a.created_at ASC LIMIT 1;
  v_currency := COALESCE(v_currency, 'KES');

  SELECT COALESCE(SUM(r.amount) FILTER (WHERE r.status IN ('PENDING', 'APPROVED')), 0),
         COALESCE(SUM(r.amount) FILTER (WHERE r.status = 'PAID'), 0)
  INTO v_pending, v_paid
  FROM public.driver_payout_requests r WHERE r.driver_id = v_driver_id;

  RETURN QUERY SELECT v_total_earnings, v_pending,
    GREATEST(v_total_earnings - v_pending - v_paid, 0), v_currency;
END;
$function$;

CREATE OR REPLACE FUNCTION public.request_driver_payout(
  p_amount numeric, p_method text, p_mobile_provider text DEFAULT NULL::text,
  p_mobile_number text DEFAULT NULL::text, p_bank_name text DEFAULT NULL::text,
  p_bank_branch text DEFAULT NULL::text, p_account_number text DEFAULT NULL::text,
  p_account_holder_name text DEFAULT NULL::text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_driver_id uuid := public.current_driver_id();
  v_total_earnings numeric := 0; v_pending numeric := 0; v_paid numeric := 0;
  v_available numeric := 0; v_currency text := 'KES'; v_request_id uuid;
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Your driver profile could not be verified. Please sign in again or contact support.' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_driver_id::text, 0));

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Enter a withdrawal amount greater than zero.' USING ERRCODE = '22023';
  END IF;
  IF p_method IS DISTINCT FROM 'MOBILE_MONEY' AND p_method IS DISTINCT FROM 'BANK' THEN
    RAISE EXCEPTION 'Select a valid payout method: mobile money or bank transfer.' USING ERRCODE = '22023';
  END IF;
  IF p_method = 'MOBILE_MONEY' AND (NULLIF(trim(p_mobile_number), '') IS NULL OR NULLIF(trim(p_mobile_provider), '') IS NULL) THEN
    RAISE EXCEPTION 'Enter your mobile money provider and registered phone number.' USING ERRCODE = '22023';
  END IF;
  IF p_method = 'BANK' AND (NULLIF(trim(p_bank_name), '') IS NULL OR NULLIF(trim(p_account_number), '') IS NULL) THEN
    RAISE EXCEPTION 'Enter your bank name and account number.' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(trim(p_account_holder_name), '') IS NULL OR length(trim(p_account_holder_name)) < 2 THEN
    RAISE EXCEPTION 'Enter the account holder name (at least 2 characters).' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(GREATEST(COALESCE(a.fee_to_driver, 0) - COALESCE(a.driver_commission_amount, 0), 0)), 0)
  INTO v_total_earnings
  FROM public.delivery_assignments a WHERE a.driver_id = v_driver_id AND a.status = 'COMPLETED';

  SELECT o.currency INTO v_currency
  FROM public.delivery_assignments a JOIN public.marketplace_orders o ON o.id = a.order_id
  WHERE a.driver_id = v_driver_id AND a.status = 'COMPLETED'
  ORDER BY a.completed_at ASC NULLS LAST, a.created_at ASC LIMIT 1;
  v_currency := COALESCE(v_currency, 'KES');

  SELECT COALESCE(SUM(r.amount) FILTER (WHERE r.status IN ('PENDING', 'APPROVED')), 0),
         COALESCE(SUM(r.amount) FILTER (WHERE r.status = 'PAID'), 0)
  INTO v_pending, v_paid
  FROM public.driver_payout_requests r WHERE r.driver_id = v_driver_id;

  v_available := GREATEST(v_total_earnings - v_pending - v_paid, 0);
  IF v_available <= 0 THEN
    RAISE EXCEPTION 'You have no withdrawable balance. Complete deliveries or wait for an existing payout to be rejected before trying again. Available balance: % %.',
      v_currency, to_char(v_available, 'FM999,999,990.00') USING ERRCODE = '22023';
  END IF;
  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Withdrawal amount is too high. You requested % %, but your available balance is only % %. Reduce the amount and try again.',
      to_char(p_amount, 'FM999,999,990.00'), v_currency,
      to_char(v_available, 'FM999,999,990.00'), v_currency USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.driver_payout_requests (
    driver_id, amount, currency, method, mobile_provider, mobile_number,
    bank_name, bank_branch, account_number, account_holder_name, status
  ) VALUES (
    v_driver_id, p_amount, v_currency, p_method,
    NULLIF(trim(p_mobile_provider), ''), NULLIF(trim(p_mobile_number), ''),
    NULLIF(trim(p_bank_name), ''), NULLIF(trim(p_bank_branch), ''),
    NULLIF(trim(p_account_number), ''), trim(p_account_holder_name), 'PENDING'
  ) RETURNING id INTO v_request_id;
  RETURN v_request_id;
END;
$function$;
