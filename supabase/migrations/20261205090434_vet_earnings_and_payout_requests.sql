-- Veterinarian earnings, payout destinations and Paystack disbursement requests.
CREATE TABLE IF NOT EXISTS public.vet_payout_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('MPESA','BANK')),
  account_holder_name text NOT NULL CHECK (length(btrim(account_holder_name)) BETWEEN 2 AND 120),
  recipient_code text NOT NULL UNIQUE,
  destination_label text NOT NULL,
  destination_masked text NOT NULL,
  currency text NOT NULL DEFAULT 'KES' CHECK (currency = 'KES'),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED')),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS vet_payout_accounts_one_default_per_vet
 ON public.vet_payout_accounts(veterinarian_user_id) WHERE is_default AND status='ACTIVE';
CREATE TABLE IF NOT EXISTS public.vet_payout_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 payout_account_id uuid NOT NULL REFERENCES public.vet_payout_accounts(id) ON DELETE RESTRICT,
 amount numeric(12,2) NOT NULL CHECK(amount>0),
 currency text NOT NULL DEFAULT 'KES' CHECK(currency='KES'),
 status text NOT NULL DEFAULT 'REQUESTED' CHECK(status IN ('REQUESTED','PROCESSING','PAID','FAILED','CANCELLED')),
 provider text NOT NULL DEFAULT 'PAYSTACK' CHECK(provider IN ('PAYSTACK','MANUAL')),
 provider_reference text UNIQUE,
 transfer_code text,
 failure_reason text,
 requested_at timestamptz NOT NULL DEFAULT now(),
 processed_at timestamptz,
 paid_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vet_payout_requests_owner_idx ON public.vet_payout_requests(veterinarian_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS vet_payout_requests_status_idx ON public.vet_payout_requests(status,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS vet_payout_one_open_request_per_vet
 ON public.vet_payout_requests(veterinarian_user_id) WHERE status IN ('REQUESTED','PROCESSING');
ALTER TABLE public.vet_payout_ledger ADD COLUMN IF NOT EXISTS payout_request_id uuid REFERENCES public.vet_payout_requests(id) ON DELETE RESTRICT;
ALTER TABLE public.vet_payout_ledger DROP CONSTRAINT IF EXISTS vet_payout_ledger_status_check;
ALTER TABLE public.vet_payout_ledger ADD CONSTRAINT vet_payout_ledger_status_check
 CHECK(status=ANY(ARRAY['PENDING','AVAILABLE','REQUESTED','PAID','ON_HOLD','REVERSED']));
ALTER TABLE public.vet_payout_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_payout_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vet_payout_accounts_owner_read ON public.vet_payout_accounts;
CREATE POLICY vet_payout_accounts_owner_read ON public.vet_payout_accounts FOR SELECT TO authenticated
 USING(veterinarian_user_id=(SELECT auth.uid()) OR public.is_platform_super_admin());
DROP POLICY IF EXISTS vet_payout_requests_owner_read ON public.vet_payout_requests;
CREATE POLICY vet_payout_requests_owner_read ON public.vet_payout_requests FOR SELECT TO authenticated
 USING(veterinarian_user_id=(SELECT auth.uid()) OR public.is_platform_super_admin());
REVOKE ALL ON public.vet_payout_accounts,public.vet_payout_requests FROM anon,authenticated;
GRANT SELECT ON public.vet_payout_accounts,public.vet_payout_requests TO authenticated;

CREATE OR REPLACE FUNCTION public.request_vet_payout(p_payout_account_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_user uuid:=auth.uid(); v_account public.vet_payout_accounts%ROWTYPE;
 v_request_id uuid; v_amount numeric(12,2); v_currency text;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.veterinarian_profiles WHERE user_id=v_user AND verification_status='APPROVED') THEN
  RAISE EXCEPTION 'Only approved veterinarians can request payouts' USING ERRCODE='42501';
 END IF;
 SELECT * INTO v_account FROM public.vet_payout_accounts
  WHERE id=p_payout_account_id AND veterinarian_user_id=v_user AND status='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Select an active payout destination' USING ERRCODE='22023'; END IF;
 -- Serialize requests against the same available ledger rows.
 PERFORM 1 FROM public.vet_payout_ledger WHERE veterinarian_user_id=v_user AND status='AVAILABLE'
  AND (available_at IS NULL OR available_at<=now()) FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.vet_payout_requests WHERE veterinarian_user_id=v_user AND status IN('REQUESTED','PROCESSING')) THEN
  RAISE EXCEPTION 'A payout request is already being processed' USING ERRCODE='23505';
 END IF;
 SELECT round(sum(net_amount),2),min(currency) INTO v_amount,v_currency FROM public.vet_payout_ledger
  WHERE veterinarian_user_id=v_user AND status='AVAILABLE' AND (available_at IS NULL OR available_at<=now());
 IF COALESCE(v_amount,0)<=0 THEN RAISE EXCEPTION 'There is no available balance to pay out' USING ERRCODE='22023'; END IF;
 IF v_currency<>v_account.currency THEN RAISE EXCEPTION 'Payout currency does not match available earnings' USING ERRCODE='22023'; END IF;
 INSERT INTO public.vet_payout_requests(veterinarian_user_id,payout_account_id,amount,currency)
  VALUES(v_user,v_account.id,v_amount,v_currency) RETURNING id INTO v_request_id;
 UPDATE public.vet_payout_ledger SET status='REQUESTED',payout_request_id=v_request_id
  WHERE veterinarian_user_id=v_user AND status='AVAILABLE' AND (available_at IS NULL OR available_at<=now());
 RETURN jsonb_build_object('success',true,'request_id',v_request_id,'amount',v_amount,'currency',v_currency);
END $$;

CREATE OR REPLACE FUNCTION public.claim_vet_payout_request(p_request_id uuid,p_admin_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_request public.vet_payout_requests%ROWTYPE; v_account public.vet_payout_accounts%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.platform_users WHERE user_id=p_admin_user_id AND platform_role IN('SUPER_ADMIN','SYSTEM_ADMIN')) THEN
  RAISE EXCEPTION 'Platform super administrator access required' USING ERRCODE='42501';
 END IF;
 SELECT * INTO v_request FROM public.vet_payout_requests WHERE id=p_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found' USING ERRCODE='P0002'; END IF;
 IF v_request.status<>'REQUESTED' THEN RAISE EXCEPTION 'Payout request is not awaiting processing' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_account FROM public.vet_payout_accounts WHERE id=v_request.payout_account_id AND status='ACTIVE';
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout destination is unavailable' USING ERRCODE='22023'; END IF;
 UPDATE public.vet_payout_requests SET status='PROCESSING',processed_at=now(),updated_at=now() WHERE id=v_request.id;
 RETURN jsonb_build_object('request_id',v_request.id,'amount',v_request.amount,'currency',v_request.currency,
  'recipient_code',v_account.recipient_code,'account_holder_name',v_account.account_holder_name,
  'destination_label',v_account.destination_label,'veterinarian_user_id',v_request.veterinarian_user_id);
END $$;

CREATE OR REPLACE FUNCTION public.finalize_vet_payout_transfer(
 p_request_id uuid,p_status text,p_provider_reference text DEFAULT NULL,
 p_transfer_code text DEFAULT NULL,p_failure_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_request public.vet_payout_requests%ROWTYPE;
BEGIN
 IF p_status NOT IN('PAID','FAILED','PROCESSING') THEN RAISE EXCEPTION 'Invalid payout status' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_request FROM public.vet_payout_requests WHERE id=p_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found' USING ERRCODE='P0002'; END IF;
 IF v_request.status='PAID' THEN RETURN jsonb_build_object('success',true,'already_paid',true); END IF;
 IF p_status='PAID' THEN
  UPDATE public.vet_payout_requests SET status='PAID',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),paid_at=now(),updated_at=now() WHERE id=p_request_id;
  UPDATE public.vet_payout_ledger SET status='PAID',paid_at=now(),payout_reference=COALESCE(p_provider_reference,payout_reference)
   WHERE payout_request_id=p_request_id AND status='REQUESTED';
 ELSIF p_status='FAILED' THEN
  UPDATE public.vet_payout_requests SET status='FAILED',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),failure_reason=left(COALESCE(p_failure_reason,'Transfer failed'),500),updated_at=now()
   WHERE id=p_request_id;
  UPDATE public.vet_payout_ledger SET status='AVAILABLE',payout_request_id=NULL
   WHERE payout_request_id=p_request_id AND status='REQUESTED';
 ELSE
  UPDATE public.vet_payout_requests SET status='PROCESSING',provider_reference=COALESCE(p_provider_reference,provider_reference),
   transfer_code=COALESCE(p_transfer_code,transfer_code),updated_at=now() WHERE id=p_request_id;
 END IF;
 RETURN jsonb_build_object('success',true,'status',p_status);
END $$;
REVOKE ALL ON FUNCTION public.request_vet_payout(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_vet_payout(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.claim_vet_payout_request(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_vet_payout_request(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.finalize_vet_payout_transfer(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_vet_payout_transfer(uuid,text,text,text,text) TO service_role;
COMMENT ON TABLE public.vet_payout_requests IS 'Veterinarian payout requests, processed through Paystack disbursements after DairiQ super-admin approval.';