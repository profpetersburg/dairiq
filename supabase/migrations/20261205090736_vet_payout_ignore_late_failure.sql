CREATE OR REPLACE FUNCTION public.finalize_vet_payout_transfer(
 p_request_id uuid,p_status text,p_provider_reference text DEFAULT NULL,
 p_transfer_code text DEFAULT NULL,p_failure_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_request public.vet_payout_requests%ROWTYPE;
BEGIN
 IF p_status NOT IN('PAID','FAILED','PROCESSING','REVERSED') THEN RAISE EXCEPTION 'Invalid payout status' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_request FROM public.vet_payout_requests WHERE id=p_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found' USING ERRCODE='P0002'; END IF;
 IF v_request.status='PAID' AND p_status IN('PROCESSING','FAILED') THEN
  RETURN jsonb_build_object('success',true,'already_final',true,'status','PAID');
 END IF;
 IF v_request.status='FAILED' AND p_status='PROCESSING' THEN
  RETURN jsonb_build_object('success',true,'already_final',true,'status','FAILED');
 END IF;
 IF p_status='PAID' THEN
  UPDATE public.vet_payout_requests SET status='PAID',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),failure_reason=NULL,paid_at=now(),updated_at=now() WHERE id=p_request_id;
  UPDATE public.vet_payout_ledger SET status='PAID',paid_at=now(),payout_reference=COALESCE(p_provider_reference,payout_reference)
   WHERE payout_request_id=p_request_id AND status='REQUESTED';
 ELSIF p_status IN('FAILED','REVERSED') THEN
  UPDATE public.vet_payout_requests SET status='FAILED',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),failure_reason=left(COALESCE(p_failure_reason,CASE WHEN p_status='REVERSED' THEN 'Paystack reversed the transfer' ELSE 'Transfer failed' END),500),
   paid_at=NULL,updated_at=now() WHERE id=p_request_id;
  UPDATE public.vet_payout_ledger SET status='AVAILABLE',payout_request_id=NULL,paid_at=NULL,payout_reference=NULL
   WHERE payout_request_id=p_request_id AND status IN('REQUESTED','PAID');
 ELSE
  UPDATE public.vet_payout_requests SET status='PROCESSING',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),updated_at=now() WHERE id=p_request_id;
 END IF;
 RETURN jsonb_build_object('success',true,'status',CASE WHEN p_status='REVERSED' THEN 'FAILED' ELSE p_status END);
END $$;