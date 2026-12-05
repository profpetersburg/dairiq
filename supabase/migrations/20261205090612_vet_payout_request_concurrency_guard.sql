CREATE UNIQUE INDEX IF NOT EXISTS vet_payout_one_open_request_per_vet
 ON public.vet_payout_requests(veterinarian_user_id) WHERE status IN ('REQUESTED','PROCESSING');

CREATE OR REPLACE FUNCTION public.request_vet_payout(p_payout_account_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_account public.vet_payout_accounts%ROWTYPE;
  v_request_id uuid;
  v_amount numeric(12,2);
  v_currency text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.veterinarian_profiles WHERE user_id=v_user AND verification_status='APPROVED') THEN
    RAISE EXCEPTION 'Only approved veterinarians can request payouts' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_account FROM public.vet_payout_accounts
    WHERE id=p_payout_account_id AND veterinarian_user_id=v_user AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active payout destination' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.vet_payout_ledger WHERE veterinarian_user_id=v_user AND status='AVAILABLE'
    AND (available_at IS NULL OR available_at <= now()) FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.vet_payout_requests WHERE veterinarian_user_id=v_user AND status IN ('REQUESTED','PROCESSING')) THEN
    RAISE EXCEPTION 'A payout request is already being processed' USING ERRCODE='23505';
  END IF;
  SELECT round(sum(net_amount),2), min(currency) INTO v_amount,v_currency
    FROM public.vet_payout_ledger WHERE veterinarian_user_id=v_user AND status='AVAILABLE'
      AND (available_at IS NULL OR available_at <= now());
  IF COALESCE(v_amount,0)<=0 THEN RAISE EXCEPTION 'There is no available balance to pay out' USING ERRCODE='22023'; END IF;
  IF v_currency<>v_account.currency THEN RAISE EXCEPTION 'Payout currency does not match available earnings' USING ERRCODE='22023'; END IF;
  INSERT INTO public.vet_payout_requests(veterinarian_user_id,payout_account_id,amount,currency)
    VALUES(v_user,v_account.id,v_amount,v_currency) RETURNING id INTO v_request_id;
  UPDATE public.vet_payout_ledger SET status='REQUESTED',payout_request_id=v_request_id
    WHERE veterinarian_user_id=v_user AND status='AVAILABLE'
      AND (available_at IS NULL OR available_at<=now());
  RETURN jsonb_build_object('success',true,'request_id',v_request_id,'amount',v_amount,'currency',v_currency);
END $$;