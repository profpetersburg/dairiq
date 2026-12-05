-- Controlled straight-through processing for veterinarian payouts.
ALTER TABLE public.vet_platform_settings
  ADD COLUMN IF NOT EXISTS payout_stp_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS payout_stp_max_single numeric(12,2) NOT NULL DEFAULT 20000,
  ADD COLUMN IF NOT EXISTS payout_stp_daily_limit numeric(12,2) NOT NULL DEFAULT 100000,
  ADD COLUMN IF NOT EXISTS payout_stp_max_daily_count integer NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS payout_stp_min_destination_age_hours integer NOT NULL DEFAULT 24;

ALTER TABLE public.vet_payout_accounts ADD COLUMN IF NOT EXISTS stp_verified_at timestamptz;

CREATE TABLE IF NOT EXISTS public.vet_payout_stp_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_request_id uuid NOT NULL REFERENCES public.vet_payout_requests(id) ON DELETE RESTRICT,
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('ELIGIBILITY_PASSED','HELD','TRANSFER_SUBMITTED','TRANSFER_RESULT')),
  decision text NOT NULL CHECK (decision IN ('AUTO','MANUAL_REVIEW','SUCCESS','FAILURE','PENDING')),
  reason text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vet_payout_stp_audit_request_idx ON public.vet_payout_stp_audit(payout_request_id,created_at DESC);
ALTER TABLE public.vet_payout_stp_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vet_payout_stp_audit FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.vet_payout_stp_audit TO service_role;

CREATE OR REPLACE FUNCTION public.claim_vet_payout_request_stp(p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_user uuid:=auth.uid(); v_request public.vet_payout_requests%ROWTYPE;
 v_account public.vet_payout_accounts%ROWTYPE; v_settings public.vet_platform_settings%ROWTYPE;
 v_today_total numeric(12,2); v_today_count integer; v_reason text;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_settings FROM public.vet_platform_settings WHERE id=1;
 IF NOT FOUND OR NOT v_settings.payout_stp_enabled THEN
  RETURN jsonb_build_object('eligible',false,'reason','STP is currently disabled; payout remains in the manual review queue.');
 END IF;
 SELECT * INTO v_request FROM public.vet_payout_requests WHERE id=p_request_id AND veterinarian_user_id=v_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found' USING ERRCODE='P0002'; END IF;
 IF v_request.status<>'REQUESTED' THEN RETURN jsonb_build_object('eligible',false,'reason','Payout is not awaiting processing.'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.veterinarian_profiles WHERE user_id=v_user AND verification_status='APPROVED') THEN
  v_reason:='Veterinarian is not currently approved.';
 END IF;
 SELECT * INTO v_account FROM public.vet_payout_accounts
  WHERE id=v_request.payout_account_id AND veterinarian_user_id=v_user AND status='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN v_reason:=COALESCE(v_reason,'Payout destination is not active.'); END IF;
 IF v_reason IS NULL AND v_account.stp_verified_at IS NULL THEN
  v_reason:='This destination has not completed its first manually reviewed successful payout.';
 END IF;
 IF v_reason IS NULL AND v_account.stp_verified_at>now()-make_interval(hours=>v_settings.payout_stp_min_destination_age_hours) THEN
  v_reason:='Payout destination has not yet met the minimum verified age.';
 END IF;
 IF v_reason IS NULL AND v_request.amount>v_settings.payout_stp_max_single THEN
  v_reason:='Payout exceeds the automatic single-transfer limit.';
 END IF;
 SELECT COALESCE(sum(amount),0),count(*)::integer INTO v_today_total,v_today_count
 FROM public.vet_payout_requests
 WHERE status IN('PROCESSING','PAID') AND processed_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
 AND veterinarian_user_id=v_user;
 IF v_reason IS NULL AND v_today_count>=v_settings.payout_stp_max_daily_count THEN v_reason:='Daily automatic payout count limit reached.'; END IF;
 IF v_reason IS NULL AND v_today_total+v_request.amount>v_settings.payout_stp_daily_limit THEN v_reason:='Daily automatic payout amount limit reached.'; END IF;
 IF v_reason IS NULL AND EXISTS(SELECT 1 FROM public.vet_payout_requests WHERE veterinarian_user_id=v_user AND id<>p_request_id AND status IN('REQUESTED','PROCESSING')) THEN
  v_reason:='Another payout is already awaiting processing.';
 END IF;
 IF v_reason IS NOT NULL THEN
  INSERT INTO public.vet_payout_stp_audit(payout_request_id,veterinarian_user_id,event_type,decision,reason)
  VALUES(p_request_id,v_user,'HELD','MANUAL_REVIEW',v_reason);
  RETURN jsonb_build_object('eligible',false,'reason',v_reason);
 END IF;
 UPDATE public.vet_payout_requests SET status='PROCESSING',processed_at=now(),updated_at=now()
 WHERE id=p_request_id AND status='REQUESTED';
 INSERT INTO public.vet_payout_stp_audit(payout_request_id,veterinarian_user_id,event_type,decision,reason,details)
 VALUES(p_request_id,v_user,'ELIGIBILITY_PASSED','AUTO','All automated payout controls passed.',
 jsonb_build_object('amount',v_request.amount,'currency',v_request.currency,'method',v_account.method));
 RETURN jsonb_build_object('eligible',true,'request_id',v_request.id,'amount',v_request.amount,'currency',v_request.currency,
 'recipient_code',v_account.recipient_code,'account_holder_name',v_account.account_holder_name,
 'destination_label',v_account.destination_label,'veterinarian_user_id',v_user);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_vet_payout_request_stp(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.claim_vet_payout_request_stp(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_vet_payout_stp_settings(
 p_enabled boolean,p_max_single numeric,p_daily_limit numeric,p_max_daily_count integer,p_min_destination_age_hours integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.platform_users
  WHERE user_id=auth.uid() AND platform_role IN('SUPER_ADMIN','SYSTEM_ADMIN')) THEN
  RAISE EXCEPTION 'Platform administrator access required' USING ERRCODE='42501';
 END IF;
 IF p_max_single<10 OR p_daily_limit<p_max_single OR p_max_daily_count<1 OR p_min_destination_age_hours<0 OR p_min_destination_age_hours>720 THEN
  RAISE EXCEPTION 'Invalid STP limits' USING ERRCODE='22023';
 END IF;
 UPDATE public.vet_platform_settings SET payout_stp_enabled=p_enabled,payout_stp_max_single=p_max_single,
 payout_stp_daily_limit=p_daily_limit,payout_stp_max_daily_count=p_max_daily_count,
 payout_stp_min_destination_age_hours=p_min_destination_age_hours,updated_at=now(),updated_by=auth.uid() WHERE id=1;
 RETURN jsonb_build_object('success',true);
END;
$$;
REVOKE ALL ON FUNCTION public.update_vet_payout_stp_settings(boolean,numeric,numeric,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.update_vet_payout_stp_settings(boolean,numeric,numeric,integer,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.finalize_vet_payout_transfer(
 p_request_id uuid,p_status text,p_provider_reference text DEFAULT NULL,p_transfer_code text DEFAULT NULL,p_failure_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_request public.vet_payout_requests%ROWTYPE;
BEGIN
 IF p_status NOT IN('PAID','FAILED','PROCESSING','REVERSED') THEN RAISE EXCEPTION 'Invalid payout status' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_request FROM public.vet_payout_requests WHERE id=p_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found' USING ERRCODE='P0002'; END IF;
 IF v_request.status='PAID' AND p_status IN('PROCESSING','FAILED') THEN RETURN jsonb_build_object('success',true,'already_final',true,'status','PAID'); END IF;
 IF v_request.status='FAILED' AND p_status='PROCESSING' THEN RETURN jsonb_build_object('success',true,'already_final',true,'status','FAILED'); END IF;
 IF p_status='PAID' THEN
  UPDATE public.vet_payout_requests SET status='PAID',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),failure_reason=NULL,paid_at=now(),updated_at=now() WHERE id=p_request_id;
  UPDATE public.vet_payout_ledger SET status='PAID',paid_at=now(),payout_reference=COALESCE(p_provider_reference,payout_reference)
   WHERE payout_request_id=p_request_id AND status='REQUESTED';
  UPDATE public.vet_payout_accounts SET stp_verified_at=COALESCE(stp_verified_at,now())
   WHERE id=v_request.payout_account_id AND status='ACTIVE' AND v_request.provider='PAYSTACK';
  INSERT INTO public.vet_payout_stp_audit(payout_request_id,veterinarian_user_id,event_type,decision,reason,details)
  VALUES(p_request_id,v_request.veterinarian_user_id,'TRANSFER_RESULT','SUCCESS','Paystack transfer verified as successful.',
   jsonb_build_object('reference',COALESCE(p_provider_reference,v_request.provider_reference),'amount',v_request.amount,'currency',v_request.currency));
 ELSIF p_status IN('FAILED','REVERSED') THEN
  UPDATE public.vet_payout_requests SET status='FAILED',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),failure_reason=left(COALESCE(p_failure_reason,CASE WHEN p_status='REVERSED' THEN 'Paystack reversed the transfer' ELSE 'Transfer failed' END),500),
   paid_at=NULL,updated_at=now() WHERE id=p_request_id;
  UPDATE public.vet_payout_ledger SET status='AVAILABLE',payout_request_id=NULL,paid_at=NULL,payout_reference=NULL
   WHERE payout_request_id=p_request_id AND status IN('REQUESTED','PAID');
  INSERT INTO public.vet_payout_stp_audit(payout_request_id,veterinarian_user_id,event_type,decision,reason,details)
  VALUES(p_request_id,v_request.veterinarian_user_id,'TRANSFER_RESULT','FAILURE',left(COALESCE(p_failure_reason,'Paystack transfer failed'),500),
   jsonb_build_object('reference',COALESCE(p_provider_reference,v_request.provider_reference)));
 ELSE
  UPDATE public.vet_payout_requests SET status='PROCESSING',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),updated_at=now() WHERE id=p_request_id;
  INSERT INTO public.vet_payout_stp_audit(payout_request_id,veterinarian_user_id,event_type,decision,reason,details)
  VALUES(p_request_id,v_request.veterinarian_user_id,'TRANSFER_RESULT','PENDING','Paystack transfer remains pending.',
   jsonb_build_object('reference',COALESCE(p_provider_reference,v_request.provider_reference)));
 END IF;
 RETURN jsonb_build_object('success',true,'status',CASE WHEN p_status='REVERSED' THEN 'FAILED' ELSE p_status END);
END;
$$;
REVOKE ALL ON FUNCTION public.finalize_vet_payout_transfer(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_vet_payout_transfer(uuid,text,text,text,text) TO service_role;
