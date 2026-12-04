-- Safe manual payout reconciliation. This records an externally completed
-- transfer; it does not initiate a bank or mobile-money disbursement.
CREATE UNIQUE INDEX IF NOT EXISTS uq_vet_payout_external_reference
  ON public.vet_payout_ledger (payout_reference)
  WHERE payout_reference IS NOT NULL;

CREATE OR REPLACE FUNCTION public.record_vet_payout_reconciliation(
  p_ledger_id uuid,
  p_external_reference text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ledger public.vet_payout_ledger%ROWTYPE;
  v_reference text := NULLIF(btrim(p_external_reference), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_super_admin() THEN
    RAISE EXCEPTION 'Platform administrator access required' USING ERRCODE = '42501';
  END IF;

  IF v_reference IS NULL OR length(v_reference) > 120 THEN
    RAISE EXCEPTION 'A valid external payout reference is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ledger
  FROM public.vet_payout_ledger
  WHERE id = p_ledger_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Veterinary payout ledger entry not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_ledger.status = 'PAID' THEN
    IF v_ledger.payout_reference = v_reference THEN
      RETURN jsonb_build_object('success', true, 'already_reconciled', true,
        'ledger_id', v_ledger.id, 'payout_reference', v_ledger.payout_reference);
    END IF;
    RAISE EXCEPTION 'Payout is already reconciled with a different reference' USING ERRCODE = '22023';
  END IF;

  IF v_ledger.status <> 'AVAILABLE' OR
     (v_ledger.available_at IS NOT NULL AND v_ledger.available_at > now()) THEN
    RAISE EXCEPTION 'Only available payout entries can be reconciled' USING ERRCODE = '22023';
  END IF;

  UPDATE public.vet_payout_ledger
  SET status = 'PAID',
      payout_reference = v_reference,
      paid_at = now()
  WHERE id = v_ledger.id;

  RETURN jsonb_build_object('success', true, 'already_reconciled', false,
    'ledger_id', v_ledger.id, 'payout_reference', v_reference);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_vet_payout_reconciliation(uuid,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_vet_payout_reconciliation(uuid,text)
  TO authenticated;

COMMENT ON FUNCTION public.record_vet_payout_reconciliation(uuid,text) IS
  'Records reconciliation evidence for an externally executed veterinarian payout. Does not initiate or transfer funds.';
