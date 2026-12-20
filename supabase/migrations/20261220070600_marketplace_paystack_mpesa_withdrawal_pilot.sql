-- Separately gated staging-only merchant-funded Paystack transfers.
-- Reuse the immutable Paystack checkout ledger/legacy-exclusion guards, but never
-- consider BANK_SPLIT proceeds eligible for this withdrawal ledger.
CREATE TABLE public.marketplace_paystack_mpesa_settings (
 id boolean PRIMARY KEY DEFAULT true CHECK(id),
 enabled boolean NOT NULL DEFAULT false,
 funding_confirmed_until timestamptz,
 funding_evidence text,
 transfer_confirmed_until timestamptz,
 transfer_evidence text,
 CHECK(funding_confirmed_until IS NULL OR length(btrim(coalesce(funding_evidence,'')))>=10),
 CHECK(transfer_confirmed_until IS NULL OR length(btrim(coalesce(transfer_evidence,'')))>=10)
);
INSERT INTO public.marketplace_paystack_mpesa_settings(id) VALUES(true);

CREATE TABLE public.marketplace_paystack_mpesa_destinations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 supplier_id uuid NOT NULL REFERENCES public.suppliers(id),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 kind text NOT NULL CHECK(kind IN ('WALLET','TILL','PAYBILL')),
 holder_name text NOT NULL,
 encrypted_details text NOT NULL,
 last4 text NOT NULL CHECK(last4 ~ '^[0-9]{4}$'),
 confirmed_by uuid NOT NULL REFERENCES auth.users(id),
 confirmed_at timestamptz NOT NULL DEFAULT now(),
 review_state text NOT NULL DEFAULT 'PENDING' CHECK(review_state IN ('PENDING','APPROVED','REJECTED')),
 reviewed_by uuid REFERENCES auth.users(id),
 reviewed_at timestamptz,
 review_evidence text,
 provider_state text NOT NULL DEFAULT 'PENDING' CHECK(provider_state IN ('PENDING','READY','NEEDS_ATTENTION')),
 create_started_at timestamptz,
 recipient_code text CHECK(recipient_code ~ '^RCP_[A-Za-z0-9]+$'),
 recipient_id text CHECK(recipient_id ~ '^[0-9]+$'),
 UNIQUE(supplier_id,fingerprint),
 UNIQUE(id,supplier_id),

 CHECK((recipient_code IS NULL)=(recipient_id IS NULL)),
 CHECK(review_state='PENDING' OR (reviewed_by IS NOT NULL AND reviewed_by<>confirmed_by AND reviewed_at IS NOT NULL AND length(btrim(coalesce(review_evidence,'')))>=10)),
 CHECK(provider_state<>'READY' OR (review_state='APPROVED' AND recipient_code IS NOT NULL))
);
CREATE TABLE public.marketplace_paystack_mpesa_preferences (
 supplier_id uuid PRIMARY KEY REFERENCES public.suppliers(id),
 route text NOT NULL CHECK(route IN ('BANK_SPLIT','MPESA_TRANSFER')),
 destination_id uuid,
 chosen_by uuid NOT NULL REFERENCES auth.users(id),
 chosen_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(destination_id,supplier_id) REFERENCES public.marketplace_paystack_mpesa_destinations(id,supplier_id),
 CHECK(route<>'MPESA_TRANSFER' OR destination_id IS NOT NULL)
);
ALTER TABLE public.marketplace_paystack_split_ledger
 ADD COLUMN route text NOT NULL DEFAULT 'BANK_SPLIT' CHECK(route IN ('BANK_SPLIT','MPESA_TRANSFER')),
 ADD COLUMN mpesa_destination_id uuid,
 ADD COLUMN mpesa_recovery_hold boolean NOT NULL DEFAULT false,
 ALTER COLUMN subaccount_code DROP NOT NULL,
 ALTER COLUMN provider_account_id DROP NOT NULL,
 ADD FOREIGN KEY(mpesa_destination_id,supplier_id) REFERENCES public.marketplace_paystack_mpesa_destinations(id,supplier_id),
 ADD CHECK ((route='BANK_SPLIT' AND subaccount_code IS NOT NULL AND provider_account_id IS NOT NULL AND mpesa_destination_id IS NULL AND NOT mpesa_recovery_hold)
         OR (route='MPESA_TRANSFER' AND subaccount_code IS NULL AND provider_account_id IS NULL AND mpesa_destination_id IS NOT NULL));

-- No approved tariff rows are seeded: published public rate tables alone cannot
-- prove account-specific fees, business reference handling or fee changes.
CREATE TABLE public.marketplace_paystack_mpesa_tariffs (
 kind text PRIMARY KEY CHECK(kind IN ('WALLET','TILL','PAYBILL')),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 bands jsonb NOT NULL CHECK(jsonb_typeof(bands)='array' AND jsonb_array_length(bands)>0),
 confirmed_until timestamptz NOT NULL,
 confirmed_by uuid NOT NULL REFERENCES auth.users(id),
 provider_evidence text NOT NULL CHECK(length(btrim(provider_evidence))>=10)
);
CREATE TABLE public.marketplace_paystack_mpesa_collections (
 order_id uuid PRIMARY KEY REFERENCES public.marketplace_paystack_split_ledger(order_id),
 buyer_user_id uuid NOT NULL REFERENCES auth.users(id),
 confirmed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.marketplace_paystack_mpesa_funding (
 order_id uuid PRIMARY KEY REFERENCES public.marketplace_paystack_split_ledger(order_id),
 credited_minor bigint NOT NULL CHECK(credited_minor>0),
 balance_evidence text NOT NULL UNIQUE CHECK(length(btrim(balance_evidence))>=10),
 reviewed_by uuid NOT NULL REFERENCES auth.users(id),
 reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.marketplace_paystack_mpesa_withdrawals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 supplier_id uuid NOT NULL REFERENCES public.suppliers(id),
 destination_id uuid NOT NULL,
 requested_by uuid NOT NULL REFERENCES auth.users(id),
 recipient_code text NOT NULL,
 recipient_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('WALLET','TILL','PAYBILL')),
 gross_minor bigint NOT NULL CHECK(gross_minor>0),
 fee_minor bigint NOT NULL CHECK(fee_minor>=0),
 net_minor bigint NOT NULL CHECK(net_minor>0),
 tariff_revision uuid NOT NULL,
 reference text NOT NULL UNIQUE DEFAULT ('mkt-mw-'||gen_random_uuid()::text),
 status text NOT NULL DEFAULT 'QUOTED' CHECK(status IN ('QUOTED','RESERVED','PENDING','PAID','FAILED','REVERSED','REVIEW')),
 quote_expires_at timestamptz NOT NULL,
 submitted_at timestamptz,
 transfer_code text UNIQUE,
 actual_fee_minor bigint CHECK(actual_fee_minor>=0),
 terminal_conflict boolean NOT NULL DEFAULT false,
 returned_minor bigint NOT NULL DEFAULT 0 CHECK(returned_minor>=0 AND returned_minor<=gross_minor),
 note text,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(destination_id,supplier_id) REFERENCES public.marketplace_paystack_mpesa_destinations(id,supplier_id),
 CHECK(gross_minor=net_minor+fee_minor),
 CHECK(status<>'PAID' OR (transfer_code IS NOT NULL AND actual_fee_minor=fee_minor AND returned_minor=0))
);
CREATE TABLE public.marketplace_paystack_mpesa_allocations (
 withdrawal_id uuid NOT NULL REFERENCES public.marketplace_paystack_mpesa_withdrawals(id),
 order_id uuid NOT NULL REFERENCES public.marketplace_paystack_split_ledger(order_id),
 gross_minor bigint NOT NULL CHECK(gross_minor>0),
 returned_minor bigint NOT NULL DEFAULT 0 CHECK(returned_minor>=0 AND returned_minor<=gross_minor),
 PRIMARY KEY(withdrawal_id,order_id)
);
CREATE TABLE public.marketplace_paystack_mpesa_return_credits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 withdrawal_id uuid NOT NULL REFERENCES public.marketplace_paystack_mpesa_withdrawals(id),
 provider_credit_reference text NOT NULL UNIQUE CHECK(length(btrim(provider_credit_reference))>=10),
 credit_minor bigint NOT NULL CHECK(credit_minor>0),
 reviewed_by uuid NOT NULL REFERENCES auth.users(id),
 reviewed_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE t text; BEGIN
 FOR t IN SELECT unnest(ARRAY['marketplace_paystack_mpesa_settings','marketplace_paystack_mpesa_destinations','marketplace_paystack_mpesa_preferences',
 'marketplace_paystack_mpesa_tariffs','marketplace_paystack_mpesa_collections','marketplace_paystack_mpesa_funding','marketplace_paystack_mpesa_withdrawals','marketplace_paystack_mpesa_allocations',
 'marketplace_paystack_mpesa_return_credits']) LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO service_role',t);
 END LOOP;
END $$;

CREATE FUNCTION public.mpesa_pilot_admin(p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.platform_users WHERE user_id=p_actor AND platform_role IN ('SUPER_ADMIN','SYSTEM_ADMIN'))
$$;
CREATE FUNCTION public.mpesa_pilot_supplier(p_supplier uuid,p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.suppliers WHERE id=p_supplier AND user_id=p_actor AND status='APPROVED' AND lower(country)='kenya')
$$;
CREATE FUNCTION public.mpesa_pilot_enabled() RETURNS boolean
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT enabled FROM public.marketplace_paystack_mpesa_settings WHERE id
$$;
CREATE FUNCTION public.mpesa_pilot_funding_ready() RETURNS boolean
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT enabled AND coalesce(funding_confirmed_until>now(),false) FROM public.marketplace_paystack_mpesa_settings WHERE id
$$;
-- Public checkout exposes only the elected payment route, not destination data.
CREATE FUNCTION public.marketplace_mpesa_checkout_required(p_supplier_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_preferences WHERE supplier_id=p_supplier_id AND route='MPESA_TRANSFER')
$$;
REVOKE ALL ON FUNCTION public.marketplace_mpesa_checkout_required(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.marketplace_mpesa_checkout_required(uuid) TO authenticated;

CREATE FUNCTION public.submit_mpesa_pilot_destination(p_supplier uuid,p_actor uuid,p_kind text,p_name text,p_fingerprint text,p_cipher text,p_last4 text)
RETURNS uuid LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE d public.marketplace_paystack_mpesa_destinations; old_id uuid;
BEGIN
 PERFORM 1 FROM public.suppliers WHERE id=p_supplier FOR UPDATE;
 IF NOT public.mpesa_pilot_supplier(p_supplier,p_actor) THEN RAISE EXCEPTION 'Approved supplier required' USING ERRCODE='42501'; END IF;
 IF NOT public.mpesa_pilot_enabled() THEN RAISE EXCEPTION 'Pilot disabled' USING ERRCODE='22023'; END IF;
 SELECT destination_id INTO old_id FROM public.marketplace_paystack_mpesa_preferences WHERE supplier_id=p_supplier AND route='MPESA_TRANSFER';
 SELECT * INTO d FROM public.marketplace_paystack_mpesa_destinations WHERE supplier_id=p_supplier AND fingerprint=p_fingerprint FOR UPDATE;
 IF NOT FOUND THEN
   INSERT INTO public.marketplace_paystack_mpesa_destinations(supplier_id,fingerprint,kind,holder_name,encrypted_details,last4,confirmed_by)
   VALUES(p_supplier,p_fingerprint,p_kind,p_name,p_cipher,p_last4,p_actor) RETURNING * INTO d;
 ELSIF old_id IS DISTINCT FROM d.id OR d.review_state='REJECTED' THEN
   UPDATE public.marketplace_paystack_mpesa_destinations SET encrypted_details=p_cipher,confirmed_by=p_actor,confirmed_at=now(),
    review_state='PENDING',reviewed_by=NULL,reviewed_at=NULL,review_evidence=NULL,provider_state='PENDING'
    WHERE id=d.id RETURNING * INTO d;
 ELSE
   UPDATE public.marketplace_paystack_mpesa_destinations SET encrypted_details=p_cipher WHERE id=d.id;
 END IF;
 INSERT INTO public.marketplace_paystack_mpesa_preferences(supplier_id,route,destination_id,chosen_by)
 VALUES(p_supplier,'MPESA_TRANSFER',d.id,p_actor) ON CONFLICT(supplier_id) DO UPDATE
 SET route='MPESA_TRANSFER',destination_id=excluded.destination_id,chosen_by=excluded.chosen_by,chosen_at=now();
 RETURN d.id;
END $$;
CREATE FUNCTION public.select_mpesa_pilot_bank(p_supplier uuid,p_actor uuid) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM 1 FROM public.suppliers WHERE id=p_supplier FOR UPDATE;
 IF NOT public.mpesa_pilot_supplier(p_supplier,p_actor) THEN RAISE EXCEPTION 'Approved supplier required' USING ERRCODE='42501'; END IF;
 IF NOT public.mpesa_pilot_enabled() OR NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_settings WHERE enabled) THEN
  RAISE EXCEPTION 'Bank split pilot unavailable' USING ERRCODE='22023'; END IF;
 -- Keep the prior approved M-PESA destination for existing earnings, never move
 -- historical orders to bank split. A return to M-PESA needs a fresh review.
 UPDATE public.marketplace_paystack_mpesa_preferences SET route='BANK_SPLIT',chosen_by=p_actor,chosen_at=now() WHERE supplier_id=p_supplier;
END $$;
CREATE FUNCTION public.review_mpesa_pilot_destination(p_id uuid,p_actor uuid,p_approve boolean,p_evidence text) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE d public.marketplace_paystack_mpesa_destinations;
BEGIN
 SELECT * INTO d FROM public.marketplace_paystack_mpesa_destinations WHERE id=p_id;
 IF NOT FOUND OR NOT public.mpesa_pilot_admin(p_actor) OR p_actor=d.confirmed_by THEN RAISE EXCEPTION 'Independent reviewer required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.suppliers WHERE id=d.supplier_id FOR UPDATE;
 IF NOT public.mpesa_pilot_enabled() OR NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_preferences WHERE supplier_id=d.supplier_id AND destination_id=p_id AND route='MPESA_TRANSFER')
 OR length(btrim(coalesce(p_evidence,'')))<10 THEN RAISE EXCEPTION 'Current destination and verification evidence required' USING ERRCODE='22023'; END IF;
 UPDATE public.marketplace_paystack_mpesa_destinations SET review_state=CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END,
 reviewed_by=p_actor,reviewed_at=now(),review_evidence=p_evidence,provider_state='PENDING' WHERE id=p_id AND review_state='PENDING';
 IF NOT FOUND THEN RAISE EXCEPTION 'Review already recorded' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION public.claim_mpesa_pilot_recipient(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE d public.marketplace_paystack_mpesa_destinations; mode text;
BEGIN
 SELECT * INTO d FROM public.marketplace_paystack_mpesa_destinations WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR d.review_state<>'APPROVED' OR NOT public.mpesa_pilot_enabled() THEN RAISE EXCEPTION 'Approved recipient required' USING ERRCODE='22023'; END IF;
 mode:=CASE WHEN d.recipient_code IS NOT NULL THEN 'VERIFY' WHEN d.create_started_at IS NOT NULL THEN 'RECONCILE' ELSE 'CREATE' END;
 IF mode='CREATE' THEN UPDATE public.marketplace_paystack_mpesa_destinations SET create_started_at=now() WHERE id=p_id; END IF;
 RETURN jsonb_build_object('mode',mode,'destination',to_jsonb(d));
END $$;
CREATE FUNCTION public.record_mpesa_pilot_recipient(p_id uuid,p_code text,p_provider_id text,p_ready boolean) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE d public.marketplace_paystack_mpesa_destinations;
BEGIN
 SELECT * INTO d FROM public.marketplace_paystack_mpesa_destinations WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR d.review_state<>'APPROVED' OR (p_ready AND p_code IS NULL)
 OR ((p_code IS NULL)<>(p_provider_id IS NULL)) OR (d.recipient_code IS NOT NULL AND p_code IS NOT NULL AND (d.recipient_code<>p_code OR d.recipient_id<>p_provider_id))
 OR EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_destinations WHERE recipient_code=p_code AND supplier_id<>d.supplier_id)
 THEN RAISE EXCEPTION 'Invalid recipient result' USING ERRCODE='22023'; END IF;
 IF d.recipient_code IS NOT NULL AND p_code IS NULL THEN RETURN; END IF;
 UPDATE public.marketplace_paystack_mpesa_destinations SET recipient_code=coalesce(p_code,recipient_code),recipient_id=coalesce(p_provider_id,recipient_id),
 provider_state=CASE WHEN p_ready THEN 'READY' ELSE 'NEEDS_ATTENTION' END WHERE id=p_id;
END $$;

CREATE FUNCTION public.guard_mpesa_pilot_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.mpesa_recovery_hold AND NOT OLD.mpesa_recovery_hold THEN
  PERFORM 1 FROM public.suppliers WHERE id=OLD.supplier_id FOR UPDATE;
 END IF;
 IF (NEW.route,NEW.mpesa_destination_id) IS DISTINCT FROM (OLD.route,OLD.mpesa_destination_id) OR (OLD.mpesa_recovery_hold AND NOT NEW.mpesa_recovery_hold)
 THEN RAISE EXCEPTION 'Immutable Paystack payout route or recovery hold' USING ERRCODE='22023'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_mpesa_pilot_snapshot BEFORE UPDATE ON public.marketplace_paystack_split_ledger FOR EACH ROW EXECUTE FUNCTION public.guard_mpesa_pilot_snapshot();
-- Existing bank guard remains active for bank rows; the merchant route has its own approved recipient/funding gate.
CREATE OR REPLACE FUNCTION public.guard_marketplace_paystack_setup_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM 1 FROM public.suppliers WHERE id=NEW.supplier_id FOR UPDATE;
 IF NEW.route='MPESA_TRANSFER' THEN
   IF NOT public.mpesa_pilot_funding_ready() OR NOT EXISTS(
    SELECT 1 FROM public.marketplace_paystack_mpesa_preferences p JOIN public.marketplace_paystack_mpesa_destinations d
     ON d.id=p.destination_id AND d.supplier_id=p.supplier_id
    WHERE p.supplier_id=NEW.supplier_id AND p.route='MPESA_TRANSFER' AND d.id=NEW.mpesa_destination_id AND d.review_state='APPROVED' AND d.provider_state='READY')
   THEN RAISE EXCEPTION 'M-PESA recipient or funding setup not ready' USING ERRCODE='22023'; END IF;
   RETURN NEW;
 END IF;
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_preferences WHERE supplier_id=NEW.supplier_id AND route='MPESA_TRANSFER')
 THEN RAISE EXCEPTION 'Supplier elected M-PESA, not bank split' USING ERRCODE='22023'; END IF;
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

CREATE FUNCTION public.guard_mpesa_pilot_payment_route() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o public.marketplace_orders;
BEGIN
 SELECT * INTO o FROM public.marketplace_orders WHERE id=NEW.order_id FOR UPDATE;
 IF o.fulfilment_method='COLLECTION' AND o.currency='KES' AND o.wallet_applied_amount=0
 AND EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_preferences WHERE supplier_id=o.supplier_id AND route='MPESA_TRANSFER')
 THEN
   IF NEW.provider IS DISTINCT FROM 'paystack' OR NEW.method IS DISTINCT FROM 'CARD' OR coalesce(NEW.provider_checkout_id,'') NOT LIKE 'mkt-mpesa-%'
   THEN RAISE EXCEPTION 'This collection order requires the separate hosted Paystack M-PESA withdrawal route' USING ERRCODE='22023'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_mpesa_pilot_payment_route BEFORE INSERT ON public.marketplace_payments FOR EACH ROW EXECUTE FUNCTION public.guard_mpesa_pilot_payment_route();
CREATE FUNCTION public.guard_mpesa_pilot_payment_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF coalesce(NEW.provider_checkout_id,'') LIKE 'mkt-mpesa-%' AND NOT EXISTS(
 SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE payment_id=NEW.id AND order_id=NEW.order_id AND route='MPESA_TRANSFER')
 THEN RAISE EXCEPTION 'M-PESA charge requires an atomic route reservation' USING ERRCODE='22023'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER guard_mpesa_pilot_payment_reservation AFTER INSERT ON public.marketplace_payments DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.guard_mpesa_pilot_payment_reservation();

CREATE FUNCTION public.guard_mpesa_pilot_wallet() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.fulfilment_method='COLLECTION' AND NEW.currency='KES' AND coalesce(NEW.wallet_applied_amount,0)>coalesce(OLD.wallet_applied_amount,0)
 AND EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_preferences WHERE supplier_id=NEW.supplier_id AND route='MPESA_TRANSFER')
 THEN RAISE EXCEPTION 'Supplier requires full hosted Paystack checkout; no wallet funding' USING ERRCODE='22023'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_mpesa_pilot_wallet BEFORE UPDATE OF wallet_applied_amount ON public.marketplace_orders FOR EACH ROW EXECUTE FUNCTION public.guard_mpesa_pilot_wallet();
-- Only manual payouts confirmed for this integration plus per-order credited
-- evidence may release earnings. No top-up, balance-setting change or refund.
CREATE FUNCTION public.record_mpesa_pilot_funding(p_order uuid,p_actor uuid,p_credited bigint,p_evidence text) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE l public.marketplace_paystack_split_ledger;
BEGIN
 SELECT * INTO l FROM public.marketplace_paystack_split_ledger WHERE order_id=p_order;
 IF NOT FOUND OR NOT public.mpesa_pilot_admin(p_actor) THEN RAISE EXCEPTION 'Funding reviewer required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.suppliers WHERE id=l.supplier_id FOR UPDATE;
 IF NOT public.mpesa_pilot_funding_ready() OR l.route<>'MPESA_TRANSFER' OR l.payment_state<>'VERIFIED' OR l.mpesa_recovery_hold
  OR p_credited IS DISTINCT FROM l.gross_minor-l.processing_fee_minor OR p_credited<l.supplier_minor
 THEN RAISE EXCEPTION 'Verified credited merchant funds must cover the supplier share' USING ERRCODE='22023'; END IF;
 INSERT INTO public.marketplace_paystack_mpesa_funding(order_id,credited_minor,balance_evidence,reviewed_by)
 VALUES(p_order,p_credited,p_evidence,p_actor) ON CONFLICT(order_id) DO NOTHING;
END $$;
CREATE FUNCTION public.record_mpesa_pilot_collection(p_order uuid,p_actor uuid) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l JOIN public.marketplace_orders o ON o.id=l.order_id
 WHERE l.order_id=p_order AND l.route='MPESA_TRANSFER' AND l.payment_state='VERIFIED' AND o.status='DELIVERED' AND o.fulfilment_method='COLLECTION' AND o.buyer_user_id=p_actor)
 THEN RAISE EXCEPTION 'Only the buyer can confirm completed collection' USING ERRCODE='42501'; END IF;
 INSERT INTO public.marketplace_paystack_mpesa_collections(order_id,buyer_user_id) VALUES(p_order,p_actor) ON CONFLICT(order_id) DO NOTHING;
END $$;
CREATE FUNCTION public.mpesa_pilot_earnings(p_supplier uuid)
RETURNS TABLE(order_id uuid, available_minor bigint) LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT l.order_id, greatest(l.supplier_minor-coalesce((SELECT sum(a.gross_minor-a.returned_minor)
  FROM public.marketplace_paystack_mpesa_allocations a WHERE a.order_id=l.order_id),0),0)::bigint
 FROM public.marketplace_paystack_split_ledger l JOIN public.marketplace_orders o ON o.id=l.order_id
 JOIN public.marketplace_paystack_mpesa_funding f ON f.order_id=l.order_id
 JOIN public.marketplace_paystack_mpesa_collections c0 ON c0.order_id=l.order_id AND c0.buyer_user_id=o.buyer_user_id
 WHERE l.supplier_id=p_supplier AND l.route='MPESA_TRANSFER' AND l.payment_state='VERIFIED' AND NOT l.mpesa_recovery_hold
 AND o.status='DELIVERED' AND o.delivered_at IS NOT NULL
 AND o.delivered_at+make_interval(days=>coalesce(
  (SELECT c.settlement_hold_days FROM public.marketplace_commission_configs c WHERE c.supplier_id=p_supplier AND c.effective_from<=now() AND (c.effective_to IS NULL OR c.effective_to>now()) ORDER BY c.effective_from DESC LIMIT 1),
  (SELECT c.settlement_hold_days FROM public.marketplace_commission_configs c WHERE c.supplier_id IS NULL AND c.effective_from<=now() AND (c.effective_to IS NULL OR c.effective_to>now()) ORDER BY c.effective_from DESC LIMIT 1),3))<=now()
 AND coalesce(o.refund_amount,0)=0
 AND NOT EXISTS(SELECT 1 FROM public.marketplace_refund_cases r WHERE r.order_id=o.id AND r.status<>'REJECTED')
$$;
CREATE FUNCTION public.mpesa_pilot_recovery_block(p_supplier uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_withdrawals w WHERE w.supplier_id=p_supplier AND (w.status='REVIEW' OR w.terminal_conflict))
 OR EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l JOIN public.marketplace_orders o ON o.id=l.order_id
  JOIN public.marketplace_paystack_mpesa_allocations a ON a.order_id=l.order_id
  WHERE l.supplier_id=p_supplier AND l.route='MPESA_TRANSFER' AND a.gross_minor>a.returned_minor
  AND (l.mpesa_recovery_hold OR o.status<>'DELIVERED' OR coalesce(o.refund_amount,0)>0 OR
    EXISTS(SELECT 1 FROM public.marketplace_refund_cases r WHERE r.order_id=l.order_id AND r.status<>'REJECTED')))
$$;
CREATE FUNCTION public.mpesa_pilot_fee_quote(p_kind text,p_gross bigint) RETURNS TABLE(revision uuid,fee_minor bigint,net_minor bigint,expires_at timestamptz)
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT t.revision,b.fee_minor,p_gross-b.fee_minor,t.confirmed_until
 FROM public.marketplace_paystack_mpesa_tariffs t CROSS JOIN LATERAL jsonb_to_recordset(t.bands) b(min_minor bigint,max_minor bigint,fee_minor bigint)
 WHERE t.kind=p_kind AND t.confirmed_until>now() AND public.mpesa_pilot_admin(t.confirmed_by)
 AND b.min_minor>0 AND b.max_minor>=b.min_minor AND b.fee_minor>=0 AND p_gross-b.fee_minor BETWEEN b.min_minor AND b.max_minor
$$;
CREATE FUNCTION public.quote_mpesa_pilot_withdrawal(p_supplier uuid,p_actor uuid,p_gross bigint) RETURNS public.marketplace_paystack_mpesa_withdrawals
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE d public.marketplace_paystack_mpesa_destinations; result public.marketplace_paystack_mpesa_withdrawals; q record;
BEGIN
 PERFORM 1 FROM public.suppliers WHERE id=p_supplier FOR UPDATE;
 IF NOT public.mpesa_pilot_supplier(p_supplier,p_actor) THEN RAISE EXCEPTION 'Approved supplier required' USING ERRCODE='42501'; END IF;
 IF NOT public.mpesa_pilot_funding_ready() OR NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_settings WHERE transfer_confirmed_until>now())
  OR public.mpesa_pilot_recovery_block(p_supplier) THEN RAISE EXCEPTION 'Funding/fee/recovery confirmation required' USING ERRCODE='22023'; END IF;
 SELECT d0.* INTO d FROM public.marketplace_paystack_mpesa_preferences p JOIN public.marketplace_paystack_mpesa_destinations d0 ON d0.id=p.destination_id
 WHERE p.supplier_id=p_supplier AND d0.review_state='APPROVED' AND d0.provider_state='READY';
 IF NOT FOUND OR p_gross<=0 OR p_gross>coalesce((SELECT sum(e.available_minor) FROM public.mpesa_pilot_earnings(p_supplier) e),0)
 THEN RAISE EXCEPTION 'Insufficient eligible earnings or approved recipient' USING ERRCODE='22023'; END IF;
 IF (SELECT count(*) FROM public.mpesa_pilot_fee_quote(d.kind,p_gross))<>1 THEN RAISE EXCEPTION 'Exact applicable fee unavailable; change amount or obtain current tariff' USING ERRCODE='22023'; END IF;
 SELECT * INTO q FROM public.mpesa_pilot_fee_quote(d.kind,p_gross);
 INSERT INTO public.marketplace_paystack_mpesa_withdrawals(supplier_id,destination_id,requested_by,recipient_code,recipient_id,kind,gross_minor,fee_minor,net_minor,tariff_revision,quote_expires_at)
 VALUES(p_supplier,d.id,p_actor,d.recipient_code,d.recipient_id,d.kind,p_gross,q.fee_minor,q.net_minor,q.revision,least(q.expires_at,now()+interval '2 minutes')) RETURNING * INTO result;
 RETURN result;
END $$;
CREATE FUNCTION public.reserve_mpesa_pilot_withdrawal(p_id uuid,p_actor uuid,p_provider_balance bigint) RETURNS public.marketplace_paystack_mpesa_withdrawals
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE w public.marketplace_paystack_mpesa_withdrawals; q record; e record; remaining bigint; take bigint;
BEGIN
 SELECT * INTO w FROM public.marketplace_paystack_mpesa_withdrawals WHERE id=p_id;
 IF NOT FOUND OR w.requested_by<>p_actor OR NOT public.mpesa_pilot_supplier(w.supplier_id,p_actor) THEN RAISE EXCEPTION 'Withdrawal owner required' USING ERRCODE='42501'; END IF;
 -- Serialize global funding checks and all withdrawals for the supplier.
 PERFORM 1 FROM public.marketplace_paystack_mpesa_settings WHERE id FOR UPDATE;
 PERFORM 1 FROM public.suppliers WHERE id=w.supplier_id FOR UPDATE;
 SELECT * INTO w FROM public.marketplace_paystack_mpesa_withdrawals WHERE id=p_id FOR UPDATE;
 IF w.status<>'QUOTED' OR w.quote_expires_at<=now() OR NOT public.mpesa_pilot_funding_ready()
 OR NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_settings WHERE transfer_confirmed_until>now())
 OR public.mpesa_pilot_recovery_block(w.supplier_id) OR NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_preferences p
 JOIN public.marketplace_paystack_mpesa_destinations d ON d.id=p.destination_id WHERE p.supplier_id=w.supplier_id AND d.id=w.destination_id
 AND d.review_state='APPROVED' AND d.provider_state='READY' AND d.recipient_code=w.recipient_code AND d.recipient_id=w.recipient_id)
 THEN RAISE EXCEPTION 'Quote expired, already used, or destination/funding changed' USING ERRCODE='22023'; END IF;
 IF (SELECT count(*) FROM public.mpesa_pilot_fee_quote(w.kind,w.gross_minor))<>1 THEN RAISE EXCEPTION 'Fee unavailable; quote again' USING ERRCODE='22023'; END IF;
 SELECT * INTO q FROM public.mpesa_pilot_fee_quote(w.kind,w.gross_minor);
 IF (q.revision,q.fee_minor,q.net_minor) IS DISTINCT FROM (w.tariff_revision,w.fee_minor,w.net_minor)
 THEN RAISE EXCEPTION 'Fee changed; fresh quote required' USING ERRCODE='22023'; END IF;
 IF p_provider_balance IS NULL OR p_provider_balance < w.gross_minor+coalesce((SELECT sum(gross_minor-returned_minor)
 FROM public.marketplace_paystack_mpesa_withdrawals WHERE status IN ('RESERVED','PENDING','REVIEW','FAILED','REVERSED')),0)
 THEN RAISE EXCEPTION 'Insufficient confirmed Paystack transfer balance' USING ERRCODE='22023'; END IF;
 remaining:=w.gross_minor;
 FOR e IN SELECT * FROM public.mpesa_pilot_earnings(w.supplier_id) ORDER BY order_id LOOP
   take:=least(remaining,e.available_minor);
   IF take>0 THEN INSERT INTO public.marketplace_paystack_mpesa_allocations(withdrawal_id,order_id,gross_minor) VALUES(w.id,e.order_id,take); remaining:=remaining-take; END IF;
   EXIT WHEN remaining=0;
 END LOOP;
 IF remaining<>0 THEN RAISE EXCEPTION 'Insufficient eligible earnings' USING ERRCODE='22023'; END IF;
 UPDATE public.marketplace_paystack_mpesa_withdrawals SET status='RESERVED',submitted_at=now() WHERE id=w.id RETURNING * INTO w;
 RETURN w;
END $$;
-- Recheck immediately before the unique network submission (the previous caller
-- has already atomically reserved the quote; retries never call this to POST).
CREATE FUNCTION public.can_submit_mpesa_pilot_transfer(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_withdrawals w
 JOIN public.marketplace_paystack_mpesa_preferences p ON p.supplier_id=w.supplier_id AND p.destination_id=w.destination_id
 JOIN public.marketplace_paystack_mpesa_destinations d ON d.id=w.destination_id
 WHERE w.id=p_id AND w.status='RESERVED' AND w.quote_expires_at>now() AND public.mpesa_pilot_funding_ready()
 AND EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_settings WHERE transfer_confirmed_until>now())
 AND d.review_state='APPROVED' AND d.provider_state='READY' AND d.recipient_code=w.recipient_code AND d.recipient_id=w.recipient_id
 AND public.mpesa_pilot_supplier(w.supplier_id,w.requested_by) AND NOT public.mpesa_pilot_recovery_block(w.supplier_id)
 AND (SELECT count(*) FROM public.mpesa_pilot_fee_quote(w.kind,w.gross_minor))=1
 AND EXISTS(SELECT 1 FROM public.mpesa_pilot_fee_quote(w.kind,w.gross_minor) q WHERE (q.revision,q.fee_minor,q.net_minor)=(w.tariff_revision,w.fee_minor,w.net_minor)))
$$;
CREATE FUNCTION public.record_mpesa_pilot_transfer(p_reference text,p_code text,p_status text,p_fee bigint) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE w public.marketplace_paystack_mpesa_withdrawals; target text;
BEGIN
 SELECT * INTO w FROM public.marketplace_paystack_mpesa_withdrawals WHERE reference=p_reference FOR UPDATE;
 IF NOT FOUND OR w.status='QUOTED' OR p_status IS NULL OR p_code IS NULL OR p_status NOT IN ('pending','otp','success','failed','reversed') OR (w.transfer_code IS NOT NULL AND w.transfer_code IS DISTINCT FROM p_code)
 OR p_code !~ '^TRF_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'Unknown or inconsistent transfer' USING ERRCODE='22023'; END IF;
 -- A success after a recorded return/failure is a reconciliation incident.
 target:=CASE WHEN p_status='success' AND (w.terminal_conflict OR w.status IN ('FAILED','REVERSED') OR w.returned_minor>0 OR p_fee IS DISTINCT FROM w.fee_minor) THEN 'REVIEW'
 WHEN p_status='success' THEN 'PAID' WHEN p_status='reversed' THEN 'REVERSED' WHEN p_status='failed' THEN 'FAILED' ELSE 'PENDING' END;
 IF (w.status IN ('PAID','FAILED','REVERSED','REVIEW') AND target='PENDING') OR (w.status='REVERSED' AND target='FAILED') OR (w.status='PAID' AND target='FAILED') THEN RETURN; END IF;
 UPDATE public.marketplace_paystack_mpesa_withdrawals SET status=target,transfer_code=p_code,actual_fee_minor=coalesce(p_fee,actual_fee_minor),
 terminal_conflict=terminal_conflict OR (p_status='success' AND w.status IN ('FAILED','REVERSED')),
 note=CASE WHEN target='REVIEW' THEN 'Provider fee or lifecycle mismatch; entire unreturned gross held for reconciliation.'
 WHEN target IN ('FAILED','REVERSED') THEN 'Awaiting identified provider balance credit; no automatic restoration.' ELSE NULL END
 WHERE id=w.id;
END $$;
CREATE FUNCTION public.record_mpesa_pilot_return(p_id uuid,p_actor uuid,p_credit bigint,p_credit_ref text) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE w public.marketplace_paystack_mpesa_withdrawals; a record; remaining bigint; take bigint;
BEGIN
 SELECT * INTO w FROM public.marketplace_paystack_mpesa_withdrawals WHERE id=p_id;
 IF NOT FOUND OR NOT public.mpesa_pilot_admin(p_actor) THEN RAISE EXCEPTION 'Return reviewer required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.suppliers WHERE id=w.supplier_id FOR UPDATE;
 SELECT * INTO w FROM public.marketplace_paystack_mpesa_withdrawals WHERE id=p_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_return_credits WHERE provider_credit_reference=p_credit_ref AND withdrawal_id=p_id AND credit_minor=p_credit) THEN RETURN; END IF;
 IF w.status NOT IN ('FAILED','REVERSED') OR p_credit<=0 OR p_credit>w.gross_minor-w.returned_minor THEN RAISE EXCEPTION 'Confirmed returned funds only' USING ERRCODE='22023'; END IF;
 INSERT INTO public.marketplace_paystack_mpesa_return_credits(withdrawal_id,provider_credit_reference,credit_minor,reviewed_by) VALUES(p_id,p_credit_ref,p_credit,p_actor);
 remaining:=p_credit;
 FOR a IN SELECT * FROM public.marketplace_paystack_mpesa_allocations WHERE withdrawal_id=p_id ORDER BY order_id FOR UPDATE LOOP
  take:=least(remaining,a.gross_minor-a.returned_minor);
  UPDATE public.marketplace_paystack_mpesa_allocations SET returned_minor=returned_minor+take WHERE withdrawal_id=p_id AND order_id=a.order_id;
  remaining:=remaining-take; EXIT WHEN remaining=0;
 END LOOP;
 IF remaining<>0 THEN RAISE EXCEPTION 'Returned credit exceeds allocation' USING ERRCODE='22023'; END IF;
 UPDATE public.marketplace_paystack_mpesa_withdrawals SET returned_minor=returned_minor+p_credit WHERE id=p_id;
END $$;

CREATE FUNCTION public.lock_mpesa_pilot_refund() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE supplier uuid;
BEGIN
 SELECT supplier_id INTO supplier FROM public.marketplace_paystack_split_ledger WHERE order_id=NEW.order_id AND route='MPESA_TRANSFER';
 IF FOUND THEN PERFORM 1 FROM public.suppliers WHERE id=supplier FOR UPDATE; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lock_mpesa_pilot_refund BEFORE INSERT OR UPDATE ON public.marketplace_refund_cases FOR EACH ROW EXECUTE FUNCTION public.lock_mpesa_pilot_refund();
CREATE FUNCTION public.lock_mpesa_pilot_order_recovery() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=OLD.id AND route='MPESA_TRANSFER') THEN
  PERFORM 1 FROM public.suppliers WHERE id=OLD.supplier_id FOR UPDATE;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lock_mpesa_pilot_order_recovery BEFORE UPDATE OF status,refund_amount ON public.marketplace_orders FOR EACH ROW EXECUTE FUNCTION public.lock_mpesa_pilot_order_recovery();
CREATE FUNCTION public.record_mpesa_pilot_no_debit(p_id uuid,p_actor uuid,p_evidence text) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE w public.marketplace_paystack_mpesa_withdrawals;
BEGIN
 SELECT * INTO w FROM public.marketplace_paystack_mpesa_withdrawals WHERE id=p_id;
 IF NOT FOUND OR NOT public.mpesa_pilot_admin(p_actor) OR p_actor=w.requested_by THEN RAISE EXCEPTION 'Independent reconciliation required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.suppliers WHERE id=w.supplier_id FOR UPDATE;
 SELECT * INTO w FROM public.marketplace_paystack_mpesa_withdrawals WHERE id=p_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_return_credits WHERE withdrawal_id=p_id AND provider_credit_reference=p_evidence AND credit_minor=w.gross_minor) THEN RETURN; END IF;
 IF w.status NOT IN ('RESERVED','REVIEW') OR w.transfer_code IS NOT NULL OR w.returned_minor<>0 THEN RAISE EXCEPTION 'Provider must confirm no debit and no transfer' USING ERRCODE='22023'; END IF;
 INSERT INTO public.marketplace_paystack_mpesa_return_credits(withdrawal_id,provider_credit_reference,credit_minor,reviewed_by) VALUES(p_id,p_evidence,w.gross_minor,p_actor);
 UPDATE public.marketplace_paystack_mpesa_allocations SET returned_minor=gross_minor WHERE withdrawal_id=p_id;
 UPDATE public.marketplace_paystack_mpesa_withdrawals SET returned_minor=gross_minor,status='FAILED',note='Independent provider evidence confirms no transfer or debit.' WHERE id=p_id;
END $$;
-- Provider-managed bank sales remain separate in the existing supplier UI.
CREATE OR REPLACE FUNCTION public.my_marketplace_paystack_split_sales()
RETURNS TABLE(order_number text,gross_minor bigint,supplier_minor bigint,commission_minor bigint,
 processing_fee_minor bigint,fee_bearer text,payment_state text,settlement_state text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT o.order_number,l.gross_minor,l.supplier_minor,l.commission_minor,l.processing_fee_minor,l.fee_bearer,l.payment_state,l.settlement_state,l.created_at
 FROM public.marketplace_paystack_split_ledger l JOIN public.marketplace_orders o ON o.id=l.order_id
 WHERE auth.uid() IS NOT NULL AND l.supplier_id=public.current_supplier_id() AND l.route='BANK_SPLIT' ORDER BY l.created_at DESC LIMIT 100
$$;

CREATE FUNCTION public.reserve_marketplace_paystack_mpesa(
  p_order_id uuid, p_buyer_id uuid, p_destination uuid
) RETURNS public.marketplace_paystack_split_ledger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE o public.marketplace_orders; a public.marketplace_paystack_mpesa_destinations;
  p public.marketplace_payments; l public.marketplace_paystack_split_ledger;
  r text; gross bigint; commission bigint; supplier bigint;
BEGIN
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_user_id IS DISTINCT FROM p_buyer_id THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE='42501';
  END IF;
  IF NOT public.mpesa_pilot_funding_ready() THEN
    RAISE EXCEPTION 'M-PESA checkout funding not confirmed' USING ERRCODE='22023';
  END IF;
  IF o.status <> 'PENDING_PAYMENT' OR o.fulfilment_method <> 'COLLECTION'
     OR o.currency <> 'KES' OR o.delivery_fee <> 0 OR o.wallet_applied_amount <> 0
     OR coalesce(o.balance_due_amount,o.total_amount) <> o.total_amount
     OR o.payment_id IS NOT NULL OR o.selected_driver_id IS NOT NULL
     OR NOT EXISTS(SELECT 1 FROM public.marketplace_order_items oi WHERE oi.order_id=o.id)
     OR EXISTS(SELECT 1 FROM public.marketplace_order_items oi WHERE oi.order_id=o.id AND oi.supplier_id<>o.supplier_id)
     OR NOT public.supplier_is_approved(o.supplier_id) THEN
    RAISE EXCEPTION 'Order is not eligible for the supplier split pilot' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=o.id)
     OR EXISTS(SELECT 1 FROM public.marketplace_payments WHERE order_id=o.id) THEN
    RAISE EXCEPTION 'An attempt already exists; reconcile it before starting a fresh order' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.suppliers WHERE id=o.supplier_id FOR UPDATE;
  SELECT d.* INTO a FROM public.marketplace_paystack_mpesa_preferences pref
  JOIN public.marketplace_paystack_mpesa_destinations d ON d.id=pref.destination_id
  WHERE pref.supplier_id=o.supplier_id AND pref.route='MPESA_TRANSFER' AND d.id=p_destination
    AND d.review_state='APPROVED' AND d.provider_state='READY';
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved M-PESA recipient required' USING ERRCODE='22023'; END IF;
  IF o.total_amount*100<>trunc(o.total_amount*100)
     OR o.commission_amount*100<>trunc(o.commission_amount*100)
     OR o.supplier_payable*100<>trunc(o.supplier_payable*100) THEN
    RAISE EXCEPTION 'Order cannot be represented in KES minor units' USING ERRCODE='22023';
  END IF;
  gross := (o.total_amount*100)::bigint;
  commission := (o.commission_amount*100)::bigint;
  supplier := (o.supplier_payable*100)::bigint;
  IF gross<=0 OR commission<=0 OR supplier<=0 OR gross<>commission+supplier THEN
    RAISE EXCEPTION 'Supplier share and commission do not reconcile' USING ERRCODE='22023';
  END IF;
  r := 'mkt-mpesa-'||gen_random_uuid()::text;
  INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,idempotency_key,provider_checkout_id)
    VALUES(o.id,o.buyer_user_id,o.supplier_id,o.total_amount,'KES','CARD','paystack','PENDING',r,r) RETURNING * INTO p;
  INSERT INTO public.marketplace_paystack_split_ledger(order_id,payment_id,supplier_id,reference,route,mpesa_destination_id,gross_minor,supplier_minor,commission_minor)
    VALUES(o.id,p.id,o.supplier_id,r,'MPESA_TRANSFER',a.id,gross,supplier,commission) RETURNING * INTO l;
  RETURN l;
END $$;
-- Restrict every financial operation and helper to the trusted backend. Trigger
-- functions run under their owners; suppliers receive only sanitized Edge results.
DO $$ DECLARE f record; BEGIN FOR f IN
 SELECT oid::regprocedure AS sig FROM pg_proc WHERE pronamespace='public'::regnamespace
 AND (proname LIKE 'mpesa_pilot_%' OR proname LIKE '%_mpesa_pilot_%' OR proname='reserve_marketplace_paystack_mpesa')
 LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);
 EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.sig);
 END LOOP; END $$;
