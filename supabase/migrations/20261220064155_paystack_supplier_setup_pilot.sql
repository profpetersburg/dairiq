-- Staging supplier-initiated bank setup. No historical payout details are rewritten.
-- Destination versions are immutable so existing split allocations keep their original subaccount.
CREATE TABLE public.marketplace_paystack_split_destinations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 supplier_id uuid NOT NULL REFERENCES public.suppliers(id),
 fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
 bank_code text NOT NULL CHECK (bank_code ~ '^[0-9]{1,12}$'),
 bank_name text NOT NULL CHECK (length(bank_name) BETWEEN 1 AND 200),
 account_last4 text NOT NULL CHECK (account_last4 ~ '^[0-9]{4}$'),
 encrypted_account text NOT NULL CHECK (length(encrypted_account) BETWEEN 20 AND 2048),
 provider_code text UNIQUE CHECK (provider_code ~ '^ACCT_[A-Za-z0-9]+$'),
 provider_account_id text UNIQUE CHECK (provider_account_id ~ '^[0-9]+$'),
 provider_state text NOT NULL DEFAULT 'NOT_STARTED' CHECK (provider_state IN ('NOT_STARTED','CREATING','PENDING_VERIFICATION','READY','NEEDS_ATTENTION')),
 create_started_at timestamptz,
 provider_checked_at timestamptz,
 note text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(supplier_id,fingerprint),
 CHECK ((provider_code IS NULL)=(provider_account_id IS NULL)),
 CHECK (provider_state<>'READY' OR (provider_code IS NOT NULL AND provider_checked_at IS NOT NULL))
);
CREATE TABLE public.marketplace_paystack_split_setup_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 supplier_id uuid NOT NULL REFERENCES public.suppliers(id),
 destination_id uuid NOT NULL REFERENCES public.marketplace_paystack_split_destinations(id),
 business_name text NOT NULL CHECK (length(business_name) BETWEEN 2 AND 150),
 confirmed_by uuid NOT NULL REFERENCES auth.users(id),
 confirmed_at timestamptz NOT NULL DEFAULT now(),
 existing_verified_account_id uuid REFERENCES public.supplier_payout_accounts(id),
 review_state text NOT NULL DEFAULT 'PENDING' CHECK(review_state IN ('PENDING','APPROVED','REJECTED')),
 reviewed_by uuid REFERENCES auth.users(id),
 reviewed_at timestamptz,
 review_reason text,
 is_current boolean NOT NULL DEFAULT true,
 superseded_at timestamptz,
 CHECK (review_state='PENDING' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND length(review_reason)>=5))
);
CREATE UNIQUE INDEX marketplace_paystack_one_current_setup ON public.marketplace_paystack_split_setup_requests(supplier_id) WHERE is_current;
ALTER TABLE public.marketplace_paystack_split_accounts ADD COLUMN setup_request_id uuid REFERENCES public.marketplace_paystack_split_setup_requests(id),
 ADD COLUMN destination_id uuid REFERENCES public.marketplace_paystack_split_destinations(id);

ALTER TABLE public.marketplace_paystack_split_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_paystack_split_setup_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_paystack_split_destinations,public.marketplace_paystack_split_setup_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.marketplace_paystack_split_destinations,public.marketplace_paystack_split_setup_requests TO service_role;

-- Only the authenticated owner's identity, already validated by the edge endpoint,
-- may submit. The account is AES-GCM encrypted by the edge function; the DB never
-- receives the clear number. A bank change disables the old checkout mapping.
CREATE FUNCTION public.submit_marketplace_paystack_setup(
 p_supplier_id uuid,p_actor uuid,p_business_name text,p_bank_code text,p_bank_name text,
 p_last4 text,p_fingerprint text,p_encrypted_account text,p_legacy_account_hash text)
RETURNS public.marketplace_paystack_split_setup_requests
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s public.suppliers; d public.marketplace_paystack_split_destinations;
 r public.marketplace_paystack_split_setup_requests; account_id uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_settings WHERE enabled) THEN
   RAISE EXCEPTION 'Split pilot disabled' USING ERRCODE='22023';
 END IF;
 SELECT * INTO s FROM public.suppliers WHERE id=p_supplier_id FOR UPDATE;
 IF NOT FOUND OR s.user_id IS DISTINCT FROM p_actor OR NOT public.supplier_is_approved(p_supplier_id)
    OR lower(s.country)<>'kenya' THEN RAISE EXCEPTION 'Approved Kenyan supplier ownership required' USING ERRCODE='42501'; END IF;
 SELECT id INTO account_id FROM public.supplier_payout_accounts
  WHERE supplier_id=s.id AND method='BANK' AND status='VERIFIED' AND currency='KES'
    AND lower(btrim(bank_name))=lower(btrim(p_bank_name)) AND account_number_hash=p_legacy_account_hash
  ORDER BY verified_at DESC LIMIT 1;
 SELECT * INTO d FROM public.marketplace_paystack_split_destinations WHERE supplier_id=s.id AND fingerprint=p_fingerprint FOR UPDATE;
 IF NOT FOUND THEN
  INSERT INTO public.marketplace_paystack_split_destinations(supplier_id,fingerprint,bank_code,bank_name,account_last4,encrypted_account)
  VALUES(s.id,p_fingerprint,p_bank_code,p_bank_name,p_last4,p_encrypted_account) RETURNING * INTO d;
 ELSE
  IF d.bank_code<>p_bank_code OR d.account_last4<>p_last4 THEN RAISE EXCEPTION 'Destination identity mismatch' USING ERRCODE='22023'; END IF;
  -- Allows re-confirming the same digits following a test-secret rotation; the identity and provider code are unchanged.
  UPDATE public.marketplace_paystack_split_destinations SET encrypted_account=p_encrypted_account WHERE id=d.id;
 END IF;
 SELECT * INTO r FROM public.marketplace_paystack_split_setup_requests WHERE supplier_id=s.id AND is_current FOR UPDATE;
 IF FOUND AND r.destination_id=d.id AND r.business_name=btrim(p_business_name) AND r.review_state<>'REJECTED' THEN RETURN r; END IF;
 UPDATE public.marketplace_paystack_split_setup_requests SET is_current=false,superseded_at=now() WHERE supplier_id=s.id AND is_current;
 UPDATE public.marketplace_paystack_split_accounts SET enabled=false WHERE supplier_id=s.id;
 INSERT INTO public.marketplace_paystack_split_setup_requests(supplier_id,destination_id,business_name,confirmed_by,existing_verified_account_id)
  VALUES(s.id,d.id,btrim(p_business_name),p_actor,account_id) RETURNING * INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.submit_marketplace_paystack_setup(uuid,uuid,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_marketplace_paystack_setup(uuid,uuid,text,text,text,text,text,text,text) TO service_role;

CREATE FUNCTION public.review_marketplace_paystack_setup(p_request_id uuid,p_reviewer uuid,p_approve boolean,p_reason text)
RETURNS public.marketplace_paystack_split_setup_requests
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE r public.marketplace_paystack_split_setup_requests;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_settings WHERE enabled) THEN RAISE EXCEPTION 'Split pilot disabled' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.platform_users WHERE user_id=p_reviewer AND platform_role IN ('SUPER_ADMIN','SYSTEM_ADMIN')) THEN
   RAISE EXCEPTION 'Financial setup reviewer required' USING ERRCODE='42501';
 END IF;
 SELECT * INTO r FROM public.marketplace_paystack_split_setup_requests WHERE id=p_request_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.suppliers WHERE id=r.supplier_id FOR UPDATE;
 SELECT * INTO r FROM public.marketplace_paystack_split_setup_requests WHERE id=p_request_id AND is_current FOR UPDATE;
 IF NOT FOUND OR r.confirmed_by=p_reviewer THEN RAISE EXCEPTION 'Current request and independent reviewer required' USING ERRCODE='42501'; END IF;
 IF r.review_state='APPROVED' AND p_approve THEN RETURN r; END IF;
 IF r.review_state<>'PENDING' OR length(btrim(coalesce(p_reason,'')))<5 THEN RAISE EXCEPTION 'Pending request and approval reason required' USING ERRCODE='22023'; END IF;
 UPDATE public.marketplace_paystack_split_setup_requests SET
  review_state=CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END,
  reviewed_by=p_reviewer,reviewed_at=now(),review_reason=left(btrim(p_reason),500)
  WHERE id=r.id RETURNING * INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.review_marketplace_paystack_setup(uuid,uuid,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_marketplace_paystack_setup(uuid,uuid,boolean,text) TO service_role;

-- A creation claim is persisted before the provider POST. Retry never repeats POST:
-- it verifies a known mapping or looks up the unique provider marker.
CREATE FUNCTION public.claim_marketplace_paystack_setup(p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE r public.marketplace_paystack_split_setup_requests; d public.marketplace_paystack_split_destinations;
 a public.marketplace_paystack_split_accounts; mode text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_settings WHERE enabled) THEN RAISE EXCEPTION 'Split pilot disabled' USING ERRCODE='22023'; END IF;
 SELECT * INTO r FROM public.marketplace_paystack_split_setup_requests WHERE id=p_request_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.suppliers WHERE id=r.supplier_id FOR UPDATE;
 SELECT * INTO r FROM public.marketplace_paystack_split_setup_requests WHERE id=p_request_id AND is_current AND review_state='APPROVED' FOR UPDATE;
 IF NOT FOUND OR NOT public.supplier_is_approved(r.supplier_id) THEN RAISE EXCEPTION 'Current approved request required' USING ERRCODE='22023'; END IF;
 SELECT * INTO d FROM public.marketplace_paystack_split_destinations WHERE id=r.destination_id AND supplier_id=r.supplier_id FOR UPDATE;
 IF d.provider_code IS NOT NULL THEN mode:='VERIFY';
 ELSE
   SELECT * INTO a FROM public.marketplace_paystack_split_accounts WHERE supplier_id=r.supplier_id AND setup_request_id IS NULL;
   IF FOUND THEN mode:='LEGACY';
   ELSIF d.create_started_at IS NOT NULL THEN mode:='RECONCILE';
   ELSE
     UPDATE public.marketplace_paystack_split_destinations SET create_started_at=now(),provider_state='CREATING',note=NULL WHERE id=d.id RETURNING * INTO d;
     mode:='CREATE';
   END IF;
 END IF;
 RETURN jsonb_build_object('mode',mode,'request',to_jsonb(r),'destination',to_jsonb(d),
   'legacy_code',a.subaccount_code,'legacy_id',a.provider_account_id);
END $$;
REVOKE ALL ON FUNCTION public.claim_marketplace_paystack_setup(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_marketplace_paystack_setup(uuid) TO service_role;

-- Only trusted provider-checking backend may update the mapping. If the request
-- changed while an API call was in flight, retain the historical provider mapping
-- but never enable it for new checkout.
CREATE FUNCTION public.record_marketplace_paystack_setup(p_request_id uuid,p_code text,p_provider_id text,p_state text,p_note text)
RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE r public.marketplace_paystack_split_setup_requests; d public.marketplace_paystack_split_destinations;
BEGIN
 IF p_state IS NULL OR p_state NOT IN ('PENDING_VERIFICATION','READY','NEEDS_ATTENTION') OR
    ((p_code IS NULL)<>(p_provider_id IS NULL)) OR (p_state='READY' AND p_code IS NULL) OR
    (p_code IS NOT NULL AND (p_code !~ '^ACCT_[A-Za-z0-9]+$' OR p_provider_id !~ '^[0-9]+$')) THEN
   RAISE EXCEPTION 'Invalid provider result' USING ERRCODE='22023';
 END IF;
 SELECT * INTO r FROM public.marketplace_paystack_split_setup_requests WHERE id=p_request_id;
 IF NOT FOUND OR r.review_state<>'APPROVED' THEN RAISE EXCEPTION 'Approved request required' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.suppliers WHERE id=r.supplier_id FOR UPDATE;
 SELECT * INTO r FROM public.marketplace_paystack_split_setup_requests WHERE id=p_request_id FOR UPDATE;
 SELECT * INTO d FROM public.marketplace_paystack_split_destinations WHERE id=r.destination_id AND supplier_id=r.supplier_id FOR UPDATE;
 IF d.provider_code IS NOT NULL AND p_code IS NOT NULL AND (d.provider_code<>p_code OR d.provider_account_id<>p_provider_id) THEN
   RAISE EXCEPTION 'Provider destination mapping cannot be reassigned' USING ERRCODE='22023';
 END IF;
 -- Stale no-result reconciliation must not overwrite a successful concurrent verification.
 IF p_code IS NULL AND d.provider_code IS NOT NULL THEN RETURN; END IF;
 UPDATE public.marketplace_paystack_split_destinations SET provider_code=coalesce(p_code,provider_code),
   provider_account_id=coalesce(p_provider_id,provider_account_id),provider_state=p_state,
   provider_checked_at=now(),note=left(p_note,500) WHERE id=d.id RETURNING * INTO d;
 IF NOT r.is_current THEN RETURN; END IF;
 IF p_state='READY' AND public.supplier_is_approved(r.supplier_id)
    AND EXISTS(SELECT 1 FROM public.marketplace_paystack_split_settings WHERE enabled) THEN
   INSERT INTO public.marketplace_paystack_split_accounts(supplier_id,subaccount_code,provider_account_id,verified_at,enabled,setup_request_id,destination_id)
    VALUES(r.supplier_id,d.provider_code,d.provider_account_id,now(),true,r.id,d.id)
   ON CONFLICT(supplier_id) DO UPDATE SET subaccount_code=excluded.subaccount_code,provider_account_id=excluded.provider_account_id,
    verified_at=excluded.verified_at,enabled=true,setup_request_id=excluded.setup_request_id,destination_id=excluded.destination_id;
 ELSE
   UPDATE public.marketplace_paystack_split_accounts SET enabled=false WHERE supplier_id=r.supplier_id AND setup_request_id=r.id;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.record_marketplace_paystack_setup(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_marketplace_paystack_setup(uuid,text,text,text,text) TO service_role;

-- Legacy mappings must be confirmed/reviewed through the supplier setup before
-- being used. No previous order or external destination is changed.
UPDATE public.marketplace_paystack_split_accounts SET enabled=false WHERE setup_request_id IS NULL;

-- Guard the checkout reservation itself, not merely the frontend/edge handler.
CREATE FUNCTION public.guard_marketplace_paystack_setup_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_accounts a
  JOIN public.marketplace_paystack_split_setup_requests r ON r.id=a.setup_request_id AND r.supplier_id=a.supplier_id AND r.is_current AND r.review_state='APPROVED'
  JOIN public.marketplace_paystack_split_destinations d ON d.id=a.destination_id AND d.id=r.destination_id AND d.supplier_id=a.supplier_id
  WHERE a.supplier_id=NEW.supplier_id AND a.enabled AND d.provider_state='READY'
   AND a.subaccount_code=NEW.subaccount_code AND a.provider_account_id=NEW.provider_account_id
   AND d.provider_code=a.subaccount_code AND d.provider_account_id=a.provider_account_id) THEN
   RAISE EXCEPTION 'Supplier Paystack destination is not ready and approved' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_marketplace_paystack_setup_reservation() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_paystack_setup_reservation BEFORE INSERT ON public.marketplace_paystack_split_ledger
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_paystack_setup_reservation();
