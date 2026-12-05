-- Align veterinary withdrawal processing fees with Paystack Kenya transfer pricing.
-- M-Pesa customer transfers: KES 20 / 40 / 60.
-- Bank transfers: KES 80 / 120 / 140 / 350.
ALTER TABLE public.vet_platform_settings
  ADD COLUMN IF NOT EXISTS bank_payout_fee_up_to_10000 numeric(12,2) NOT NULL DEFAULT 80,
  ADD COLUMN IF NOT EXISTS bank_payout_fee_up_to_50000 numeric(12,2) NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS bank_payout_fee_up_to_999999 numeric(12,2) NOT NULL DEFAULT 140,
  ADD COLUMN IF NOT EXISTS bank_payout_fee_above_999999 numeric(12,2) NOT NULL DEFAULT 350;

UPDATE public.vet_platform_settings
SET bank_payout_fee_up_to_10000=80,
    bank_payout_fee_up_to_50000=120,
    bank_payout_fee_up_to_999999=140,
    bank_payout_fee_above_999999=350,
    payout_fee_up_to_1500=20,
    payout_fee_up_to_20000=40,
    payout_fee_above_20000=60
WHERE id=1;

DROP FUNCTION IF EXISTS public.update_vet_bank_payout_fee_settings(numeric,numeric,numeric);
CREATE OR REPLACE FUNCTION public.update_vet_bank_payout_fee_settings(
  p_fee_up_to_10000 numeric,
  p_fee_up_to_50000 numeric,
  p_fee_up_to_999999 numeric,
  p_fee_above_999999 numeric
) RETURNS public.vet_platform_settings
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_settings public.vet_platform_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_super_admin() THEN
    RAISE EXCEPTION 'Platform administrator access required' USING ERRCODE='42501';
  END IF;
  IF p_fee_up_to_10000 < 0 OR p_fee_up_to_50000 < 0 OR p_fee_up_to_999999 < 0 OR p_fee_above_999999 < 0
     OR p_fee_up_to_10000 > 5000 OR p_fee_up_to_50000 > 5000 OR p_fee_up_to_999999 > 5000 OR p_fee_above_999999 > 5000 THEN
    RAISE EXCEPTION 'Bank payout fees must be between KES 0 and KES 5,000' USING ERRCODE='22023';
  END IF;
  UPDATE public.vet_platform_settings
  SET bank_payout_fee_up_to_10000=p_fee_up_to_10000,
      bank_payout_fee_up_to_50000=p_fee_up_to_50000,
      bank_payout_fee_up_to_999999=p_fee_up_to_999999,
      bank_payout_fee_above_999999=p_fee_above_999999,
      updated_at=now(), updated_by=auth.uid()
  WHERE id=1 RETURNING * INTO v_settings;
  IF NOT FOUND THEN RAISE EXCEPTION 'Veterinary billing settings are not initialised' USING ERRCODE='P0002'; END IF;
  RETURN v_settings;
END $$;
REVOKE ALL ON FUNCTION public.update_vet_bank_payout_fee_settings(numeric,numeric,numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.update_vet_bank_payout_fee_settings(numeric,numeric,numeric,numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_vet_payout(p_payout_account_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_user uuid:=auth.uid();
  v_account public.vet_payout_accounts%ROWTYPE;
  v_request_id uuid;
  v_gross numeric(12,2);
  v_fee numeric(12,2);
  v_net numeric(12,2);
  v_currency text;
  v_settings public.vet_platform_settings%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.veterinarian_profiles WHERE user_id=v_user AND verification_status='APPROVED') THEN
    RAISE EXCEPTION 'Only approved veterinarians can request payouts' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_account FROM public.vet_payout_accounts
    WHERE id=p_payout_account_id AND veterinarian_user_id=v_user AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active payout destination' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.vet_payout_ledger WHERE veterinarian_user_id=v_user AND status='AVAILABLE'
    AND (available_at IS NULL OR available_at<=now()) FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.vet_payout_requests WHERE veterinarian_user_id=v_user AND status IN('REQUESTED','PROCESSING')) THEN
    RAISE EXCEPTION 'A payout request is already being processed' USING ERRCODE='23505';
  END IF;
  SELECT * INTO v_settings FROM public.vet_platform_settings WHERE id=1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout settings are not configured' USING ERRCODE='P0002'; END IF;
  SELECT round(sum(net_amount),2),min(currency) INTO v_gross,v_currency
  FROM public.vet_payout_ledger
  WHERE veterinarian_user_id=v_user AND status='AVAILABLE' AND (available_at IS NULL OR available_at<=now());
  IF COALESCE(v_gross,0)<=0 THEN RAISE EXCEPTION 'There is no available balance to pay out' USING ERRCODE='22023'; END IF;
  IF v_currency<>v_account.currency THEN RAISE EXCEPTION 'Payout currency does not match available earnings' USING ERRCODE='22023'; END IF;
  IF v_account.method='BANK' THEN
    v_fee:=CASE WHEN v_gross<=10000 THEN v_settings.bank_payout_fee_up_to_10000
                WHEN v_gross<=50000 THEN v_settings.bank_payout_fee_up_to_50000
                WHEN v_gross<=999999 THEN v_settings.bank_payout_fee_up_to_999999
                ELSE v_settings.bank_payout_fee_above_999999 END;
  ELSE
    v_fee:=CASE WHEN v_gross<=1500 THEN v_settings.payout_fee_up_to_1500
                WHEN v_gross<=20000 THEN v_settings.payout_fee_up_to_20000
                ELSE v_settings.payout_fee_above_20000 END;
  END IF;
  v_net:=round(v_gross-v_fee,2);
  IF v_net<10 THEN RAISE EXCEPTION 'Your available balance must exceed the processing fee and leave at least KES 10 for transfer' USING ERRCODE='22023'; END IF;
  INSERT INTO public.vet_payout_requests(veterinarian_user_id,payout_account_id,gross_amount,processing_fee,amount,currency)
    VALUES(v_user,v_account.id,v_gross,v_fee,v_net,v_currency) RETURNING id INTO v_request_id;
  UPDATE public.vet_payout_ledger SET status='REQUESTED',payout_request_id=v_request_id
    WHERE veterinarian_user_id=v_user AND status='AVAILABLE' AND (available_at IS NULL OR available_at<=now());
  RETURN jsonb_build_object('success',true,'request_id',v_request_id,'gross_amount',v_gross,
    'processing_fee',v_fee,'amount',v_net,'currency',v_currency,'method',v_account.method);
END $$;
REVOKE ALL ON FUNCTION public.request_vet_payout(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_vet_payout(uuid) TO authenticated;
