-- Bind bank split routing to a single provider domain. Existing synthetic records remain test-mode.
-- Production selects live explicitly while disabled; no payment or payout is enabled by this migration.
ALTER TABLE public.marketplace_paystack_split_settings
  ADD COLUMN provider_domain text NOT NULL DEFAULT 'test' CHECK (provider_domain IN ('test','live'));
ALTER TABLE public.marketplace_paystack_split_ledger
  ADD COLUMN provider_domain text NOT NULL DEFAULT 'test' CHECK (provider_domain IN ('test','live')),
  ADD CONSTRAINT marketplace_paystack_mpesa_test_only CHECK(route='BANK_SPLIT' OR provider_domain='test');

CREATE FUNCTION public.guard_marketplace_split_domain() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF OLD.provider_domain IS DISTINCT FROM NEW.provider_domain AND
    (OLD.enabled OR NEW.enabled OR EXISTS(SELECT 1 FROM public.marketplace_paystack_split_destinations)
     OR EXISTS(SELECT 1 FROM public.marketplace_paystack_split_accounts)
     OR EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE route='BANK_SPLIT')) THEN
   RAISE EXCEPTION 'Cannot change provider domain with an enabled or existing bank settlement route' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_marketplace_split_domain() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_marketplace_split_domain BEFORE UPDATE OF provider_domain ON public.marketplace_paystack_split_settings
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_domain();

CREATE FUNCTION public.guard_marketplace_split_ledger_domain() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE mode text;
BEGIN
 IF NEW.route='BANK_SPLIT' THEN
  SELECT provider_domain INTO mode FROM public.marketplace_paystack_split_settings WHERE enabled FOR SHARE;
  IF NOT FOUND OR NEW.provider_domain IS DISTINCT FROM mode THEN
    RAISE EXCEPTION 'Bank split requires an enabled matching provider domain' USING ERRCODE='22023';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_marketplace_split_ledger_domain() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_marketplace_split_ledger_domain BEFORE INSERT ON public.marketplace_paystack_split_ledger
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_ledger_domain();

CREATE OR REPLACE FUNCTION public.guard_marketplace_split_snapshot() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF (NEW.order_id,NEW.payment_id,NEW.supplier_id,NEW.reference,NEW.subaccount_code,NEW.provider_account_id,
     NEW.currency,NEW.gross_minor,NEW.supplier_minor,NEW.commission_minor,NEW.fee_bearer,NEW.created_at,NEW.provider_domain)
   IS DISTINCT FROM
    (OLD.order_id,OLD.payment_id,OLD.supplier_id,OLD.reference,OLD.subaccount_code,OLD.provider_account_id,
     OLD.currency,OLD.gross_minor,OLD.supplier_minor,OLD.commission_minor,OLD.fee_bearer,OLD.created_at,OLD.provider_domain)
   OR (OLD.payment_state='VERIFIED' AND
       (NEW.payment_state,NEW.provider_transaction_id,NEW.processing_fee_minor,NEW.verified_at)
       IS DISTINCT FROM (OLD.payment_state,OLD.provider_transaction_id,OLD.processing_fee_minor,OLD.verified_at)) THEN
   RAISE EXCEPTION 'Verified split amount and routing snapshot are immutable' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.reserve_marketplace_paystack_split(
  p_order_id uuid, p_buyer_id uuid, p_subaccount text, p_provider_account_id text
) RETURNS public.marketplace_paystack_split_ledger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE o public.marketplace_orders; a public.marketplace_paystack_split_accounts;
  p public.marketplace_payments; l public.marketplace_paystack_split_ledger;
  r text; mode text; gross bigint; commission bigint; supplier bigint;
BEGIN
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_user_id IS DISTINCT FROM p_buyer_id THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE='42501';
  END IF;
  SELECT provider_domain INTO mode FROM public.marketplace_paystack_split_settings WHERE enabled FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Split pilot is disabled' USING ERRCODE='22023';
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
  SELECT * INTO a FROM public.marketplace_paystack_split_accounts
   WHERE supplier_id=o.supplier_id AND enabled AND subaccount_code=p_subaccount AND provider_account_id=p_provider_account_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier does not have a verified settlement account' USING ERRCODE='22023'; END IF;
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
  r := 'mkt-split-'||gen_random_uuid()::text;
  INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,idempotency_key,provider_checkout_id)
    VALUES(o.id,o.buyer_user_id,o.supplier_id,o.total_amount,'KES','CARD','paystack','PENDING',r,r) RETURNING * INTO p;
  INSERT INTO public.marketplace_paystack_split_ledger(order_id,payment_id,supplier_id,reference,subaccount_code,provider_account_id,gross_minor,supplier_minor,commission_minor,provider_domain)
    VALUES(o.id,p.id,o.supplier_id,r,a.subaccount_code,a.provider_account_id,gross,supplier,commission,mode) RETURNING * INTO l;
  RETURN l;
END $$;

CREATE OR REPLACE FUNCTION public.confirm_marketplace_paystack_split(p_reference text,p_transaction_id text,p_amount_minor bigint,
  p_currency text,p_domain text,p_provider_account_id text,p_fee_minor bigint,p_channel text)
RETURNS public.marketplace_paystack_split_ledger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.marketplace_paystack_split_ledger;
BEGIN
 SELECT * INTO l FROM public.marketplace_paystack_split_ledger WHERE reference=p_reference FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown split reference' USING ERRCODE='22023'; END IF;
 IF p_transaction_id IS NULL OR p_transaction_id !~ '^[0-9]+$'
    OR p_amount_minor IS DISTINCT FROM l.gross_minor OR p_currency IS DISTINCT FROM 'KES'
    OR p_domain IS DISTINCT FROM l.provider_domain OR p_provider_account_id IS DISTINCT FROM l.provider_account_id
    OR p_fee_minor IS NULL OR p_fee_minor<0 OR p_channel IS NULL OR p_channel NOT IN ('card','mobile_money') THEN
   RAISE EXCEPTION 'Paystack verification does not match the frozen split' USING ERRCODE='22023';
 END IF;
 IF l.payment_state='VERIFIED' THEN
   IF l.provider_transaction_id IS DISTINCT FROM p_transaction_id OR l.processing_fee_minor IS DISTINCT FROM p_fee_minor THEN
     RAISE EXCEPTION 'Duplicate verification conflicts with recorded transaction' USING ERRCODE='22023';
   END IF;
   RETURN l;
 END IF;
 IF l.payment_state='FAILED' THEN RAISE EXCEPTION 'Late success after terminal failure requires reconciliation' USING ERRCODE='22023'; END IF;
 UPDATE public.marketplace_paystack_split_ledger SET payment_state='VERIFIED',provider_transaction_id=p_transaction_id,
   processing_fee_minor=p_fee_minor,verified_at=now(),reconciliation_note=
   CASE WHEN p_fee_minor>commission_minor THEN 'Fee exceeds DairiQ commission: review provider fee treatment' ELSE NULL END
   WHERE order_id=l.order_id RETURNING * INTO l;
 PERFORM public.confirm_marketplace_payment(l.payment_id,l.reference,
   jsonb_build_object('id',p_transaction_id,'reference',l.reference,'amount',p_amount_minor,'currency',p_currency,
     'domain',p_domain,'fees',p_fee_minor,'channel',p_channel,'status','success','subaccount_id',p_provider_account_id));
 RETURN l;
END $$;
