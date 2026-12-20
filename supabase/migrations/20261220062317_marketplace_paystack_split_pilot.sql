-- Staging-only supplier collection pilot. No existing rows are rewritten.
-- All amounts in KES minor units; this ledger never creates DairiQ withdrawable funds.
CREATE TABLE public.marketplace_paystack_split_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.marketplace_paystack_split_settings(id, enabled) VALUES (true, false);
CREATE TABLE public.marketplace_paystack_split_accounts (
  supplier_id uuid PRIMARY KEY REFERENCES public.suppliers(id),
  subaccount_code text NOT NULL UNIQUE CHECK (subaccount_code ~ '^ACCT_[A-Za-z0-9]+$'),
  provider_account_id text NOT NULL UNIQUE CHECK (provider_account_id ~ '^[0-9]+$'),
  verified_at timestamptz NOT NULL,
  -- Only an operator may provision a verified, synthetic test-mode account.
  enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE public.marketplace_paystack_split_ledger (
  order_id uuid PRIMARY KEY REFERENCES public.marketplace_orders(id),
  payment_id uuid NOT NULL UNIQUE REFERENCES public.marketplace_payments(id),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id),
  reference text NOT NULL UNIQUE,
  subaccount_code text NOT NULL,
  provider_account_id text NOT NULL,
  currency text NOT NULL DEFAULT 'KES' CHECK (currency = 'KES'),
  gross_minor bigint NOT NULL CHECK (gross_minor > 0),
  supplier_minor bigint NOT NULL CHECK (supplier_minor > 0),
  commission_minor bigint NOT NULL CHECK (commission_minor > 0),
  fee_bearer text NOT NULL DEFAULT 'account' CHECK (fee_bearer='account'),
  processing_fee_minor bigint CHECK (processing_fee_minor >= 0),
  dairiq_net_minor bigint GENERATED ALWAYS AS (commission_minor - processing_fee_minor) STORED,
  provider_transaction_id text UNIQUE,
  authorization_url text,
  payment_state text NOT NULL DEFAULT 'INITIALIZING'
    CHECK (payment_state IN ('INITIALIZING','PENDING','FAILED','VERIFIED','REVIEW')),
  settlement_state text NOT NULL DEFAULT 'UNVERIFIED' CHECK (settlement_state='UNVERIFIED'),
  reconciliation_note text,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (gross_minor = supplier_minor + commission_minor),
  CHECK (payment_state <> 'VERIFIED' OR (processing_fee_minor IS NOT NULL AND provider_transaction_id IS NOT NULL AND verified_at IS NOT NULL))
);
ALTER TABLE public.marketplace_paystack_split_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_paystack_split_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_paystack_split_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_paystack_split_settings, public.marketplace_paystack_split_accounts, public.marketplace_paystack_split_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.marketplace_paystack_split_settings TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.marketplace_paystack_split_accounts, public.marketplace_paystack_split_ledger TO service_role;

-- Keep the routing/amount snapshot immutable, even when operational state is updated.
CREATE FUNCTION public.guard_marketplace_split_snapshot() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF (NEW.order_id,NEW.payment_id,NEW.supplier_id,NEW.reference,NEW.subaccount_code,NEW.provider_account_id,
     NEW.currency,NEW.gross_minor,NEW.supplier_minor,NEW.commission_minor,NEW.fee_bearer,NEW.created_at)
   IS DISTINCT FROM
    (OLD.order_id,OLD.payment_id,OLD.supplier_id,OLD.reference,OLD.subaccount_code,OLD.provider_account_id,
     OLD.currency,OLD.gross_minor,OLD.supplier_minor,OLD.commission_minor,OLD.fee_bearer,OLD.created_at)
   OR (OLD.payment_state='VERIFIED' AND
       (NEW.payment_state,NEW.provider_transaction_id,NEW.processing_fee_minor,NEW.verified_at)
       IS DISTINCT FROM (OLD.payment_state,OLD.provider_transaction_id,OLD.processing_fee_minor,OLD.verified_at)) THEN
   RAISE EXCEPTION 'Verified split amount and routing snapshot are immutable' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_marketplace_split_snapshot() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_paystack_split_snapshot BEFORE UPDATE ON public.marketplace_paystack_split_ledger
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_snapshot();

-- Service-only transactional reservation. A fresh order is mandatory: no switching
-- rails or retrying ambiguous provider requests. Existing order commission snapshot
-- is the same server-calculated amount used by ordinary marketplace checkout.
CREATE FUNCTION public.reserve_marketplace_paystack_split(
  p_order_id uuid, p_buyer_id uuid, p_subaccount text, p_provider_account_id text
) RETURNS public.marketplace_paystack_split_ledger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE o public.marketplace_orders; a public.marketplace_paystack_split_accounts;
  p public.marketplace_payments; l public.marketplace_paystack_split_ledger;
  r text; gross bigint; commission bigint; supplier bigint;
BEGIN
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_user_id IS DISTINCT FROM p_buyer_id THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_settings WHERE enabled) THEN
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
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier does not have a verified test settlement account' USING ERRCODE='22023'; END IF;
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
  INSERT INTO public.marketplace_paystack_split_ledger(order_id,payment_id,supplier_id,reference,subaccount_code,provider_account_id,gross_minor,supplier_minor,commission_minor)
    VALUES(o.id,p.id,o.supplier_id,r,a.subaccount_code,a.provider_account_id,gross,supplier,commission) RETURNING * INTO l;
  RETURN l;
END $$;
REVOKE ALL ON FUNCTION public.reserve_marketplace_paystack_split(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_marketplace_paystack_split(uuid,uuid,text,text) TO service_role;

-- The verified ledger must precede any successful legacy payment transition.
-- Serialize other collection payment inserts with reservation on the order lock.
CREATE FUNCTION public.guard_marketplace_split_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.marketplace_paystack_split_ledger; v_order uuid;
BEGIN
  v_order := CASE WHEN TG_OP='DELETE' THEN OLD.order_id ELSE NEW.order_id END;
  IF TG_OP='INSERT' THEN
    PERFORM 1 FROM public.marketplace_orders WHERE id=v_order AND fulfilment_method='COLLECTION' FOR UPDATE;
  END IF;
  SELECT * INTO l FROM public.marketplace_paystack_split_ledger WHERE order_id=v_order;
  IF NOT FOUND THEN
    IF TG_OP='UPDATE' AND OLD.order_id IS DISTINCT FROM NEW.order_id AND
       EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=OLD.order_id) THEN
      RAISE EXCEPTION 'Split payment cannot be reassigned' USING ERRCODE='22023';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP IN ('INSERT','DELETE') THEN
    RAISE EXCEPTION 'Split pilot payment is locked to Paystack; no alternate attempt or deletion' USING ERRCODE='22023';
  END IF;
  IF NEW.id<>l.payment_id OR NEW.order_id<>OLD.order_id OR NEW.provider IS DISTINCT FROM 'paystack'
     OR NEW.method IS DISTINCT FROM OLD.method OR NEW.amount*100<>l.gross_minor OR NEW.currency<>'KES'
     OR NEW.provider_checkout_id IS DISTINCT FROM l.reference OR NEW.idempotency_key IS DISTINCT FROM l.reference
     OR NEW.buyer_user_id<>OLD.buyer_user_id OR NEW.supplier_id<>OLD.supplier_id
     OR (NEW.provider_ref IS NOT NULL AND NEW.provider_ref<>l.reference) THEN
    RAISE EXCEPTION 'Split payment identity is immutable' USING ERRCODE='22023';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND
    NOT ((NEW.status='SUCCEEDED' AND l.payment_state='VERIFIED') OR
         (NEW.status='FAILED' AND l.payment_state='FAILED') OR
         (NEW.status='PROCESSING' AND l.payment_state='PENDING')) THEN
    RAISE EXCEPTION 'Split payment requires provider verification' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_marketplace_split_payment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_paystack_split_payment BEFORE INSERT OR UPDATE OR DELETE ON public.marketplace_payments
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_payment();

CREATE FUNCTION public.guard_marketplace_split_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.marketplace_paystack_split_ledger;
BEGIN
 SELECT * INTO l FROM public.marketplace_paystack_split_ledger WHERE order_id=OLD.id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF NEW.subtotal IS DISTINCT FROM OLD.subtotal OR NEW.discount_total IS DISTINCT FROM OLD.discount_total
    OR NEW.tax_total IS DISTINCT FROM OLD.tax_total OR NEW.commission_pct IS DISTINCT FROM OLD.commission_pct
    OR NEW.commission_basis IS DISTINCT FROM OLD.commission_basis
    OR NEW.total_amount*100<>l.gross_minor OR NEW.commission_amount*100<>l.commission_minor
    OR NEW.supplier_payable*100<>l.supplier_minor OR NEW.supplier_id<>l.supplier_id
    OR NEW.buyer_user_id<>OLD.buyer_user_id OR NEW.fulfilment_method<>'COLLECTION'
    OR NEW.delivery_fee<>0 OR NEW.wallet_applied_amount<>0 OR NEW.currency<>'KES'
    OR coalesce(NEW.balance_due_amount,NEW.total_amount)<>NEW.total_amount
    OR NEW.selected_driver_id IS NOT NULL OR (NEW.payment_id IS NOT NULL AND NEW.payment_id<>l.payment_id) THEN
   RAISE EXCEPTION 'Split pilot order amounts and payment rail are locked' USING ERRCODE='22023';
 END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND
    (NEW.status='REFUNDED' OR (l.payment_state<>'VERIFIED' AND NEW.status<>'CANCELLED')) THEN
   RAISE EXCEPTION 'Split pilot order needs provider reconciliation' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_marketplace_split_order() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_paystack_split_order BEFORE UPDATE ON public.marketplace_orders
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_order();

-- No ordinary collection, supplier settlement, wallet credit or manual reversal
-- for provider-settled pilot orders, including if an older RPC is called directly.
CREATE FUNCTION public.guard_marketplace_split_legacy_ledger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.order_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=NEW.order_id) THEN
   RAISE EXCEPTION 'Paystack split order is excluded from DairiQ settlement, wallet and legacy refund ledgers' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_marketplace_split_legacy_ledger() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_paystack_split_ledger BEFORE INSERT OR UPDATE ON public.marketplace_ledger_entries
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_legacy_ledger();
CREATE TRIGGER guard_paystack_split_settlement BEFORE INSERT OR UPDATE ON public.supplier_settlement_items
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_legacy_ledger();
CREATE TRIGGER guard_paystack_split_wallet BEFORE INSERT OR UPDATE ON public.marketplace_wallet_transactions
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_legacy_ledger();

CREATE FUNCTION public.guard_marketplace_split_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=NEW.order_id)
   AND (NEW.resolution_method='WALLET' OR NEW.status IN ('PROCESSING','REFUNDED','PARTIALLY_REFUNDED','WALLET_CREDITED')) THEN
   RAISE EXCEPTION 'Split refund is held for provider-funded reversal and partner recovery confirmation' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_marketplace_split_refund() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_paystack_split_refund BEFORE INSERT OR UPDATE ON public.marketplace_refund_cases
FOR EACH ROW EXECUTE FUNCTION public.guard_marketplace_split_refund();

-- Service-only provider verification finalizer: atomically persist actual fee,
-- transaction ID and charge verification and invoke existing order lifecycle
-- (including late-cancelled-payment review). No settlement is asserted.
CREATE FUNCTION public.confirm_marketplace_paystack_split(p_reference text,p_transaction_id text,p_amount_minor bigint,
  p_currency text,p_domain text,p_provider_account_id text,p_fee_minor bigint,p_channel text)
RETURNS public.marketplace_paystack_split_ledger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.marketplace_paystack_split_ledger;
BEGIN
 SELECT * INTO l FROM public.marketplace_paystack_split_ledger WHERE reference=p_reference FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown split reference' USING ERRCODE='22023'; END IF;
 IF p_transaction_id IS NULL OR p_transaction_id !~ '^[0-9]+$'
    OR p_amount_minor IS DISTINCT FROM l.gross_minor OR p_currency IS DISTINCT FROM 'KES'
    OR p_domain IS DISTINCT FROM 'test' OR p_provider_account_id IS DISTINCT FROM l.provider_account_id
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
REVOKE ALL ON FUNCTION public.confirm_marketplace_paystack_split(text,text,bigint,text,text,text,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_marketplace_paystack_split(text,text,bigint,text,text,text,bigint,text) TO service_role;

CREATE FUNCTION public.fail_marketplace_paystack_split(p_reference text,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.marketplace_paystack_split_ledger;
BEGIN
 SELECT * INTO l FROM public.marketplace_paystack_split_ledger WHERE reference=p_reference FOR UPDATE;
 IF NOT FOUND OR l.payment_state IN ('VERIFIED','FAILED') THEN RETURN; END IF;
 UPDATE public.marketplace_paystack_split_ledger SET payment_state='FAILED',reconciliation_note=left(p_reason,500) WHERE order_id=l.order_id;
 PERFORM public.fail_marketplace_payment(l.payment_id,left(p_reason,500));
END $$;
REVOKE ALL ON FUNCTION public.fail_marketplace_paystack_split(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fail_marketplace_paystack_split(text,text) TO service_role;

-- Minimal presentation RPC. No bank details, authorization URLs or other supplier data.
CREATE FUNCTION public.my_marketplace_paystack_split_sales()
RETURNS TABLE(order_number text,gross_minor bigint,supplier_minor bigint,commission_minor bigint,
  processing_fee_minor bigint,fee_bearer text,payment_state text,settlement_state text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT o.order_number,l.gross_minor,l.supplier_minor,l.commission_minor,l.processing_fee_minor,l.fee_bearer,l.payment_state,l.settlement_state,l.created_at
 FROM public.marketplace_paystack_split_ledger l JOIN public.marketplace_orders o ON o.id=l.order_id
 WHERE auth.uid() IS NOT NULL AND l.supplier_id=public.current_supplier_id()
 ORDER BY l.created_at DESC LIMIT 100
$$;
REVOKE ALL ON FUNCTION public.my_marketplace_paystack_split_sales() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.my_marketplace_paystack_split_sales() TO authenticated;

-- Keep the ordinary confirmation and cancellation paths intact; bypass legacy ledger only for pilot orders.
CREATE OR REPLACE FUNCTION public.confirm_marketplace_payment(p_payment_id uuid, p_provider_ref text, p_raw_callback jsonb DEFAULT NULL::jsonb)
 RETURNS marketplace_payments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_payment public.marketplace_payments;
  v_order public.marketplace_orders;
  v_updated public.marketplace_payments;
  v_case public.marketplace_refund_cases;
  v_external_paid numeric := 0;
  v_description text;
  v_email text;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Payments may only be confirmed by the payment service' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_payment FROM public.marketplace_payments
  WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002'; END IF;
  IF v_payment.status = 'SUCCEEDED' THEN RETURN v_payment; END IF;
  IF v_payment.status NOT IN ('PENDING','PROCESSING') THEN
    RAISE EXCEPTION 'Payment cannot be confirmed from status %', v_payment.status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM public.marketplace_orders
  WHERE id = v_payment.order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found for payment' USING ERRCODE = 'P0002'; END IF;

  IF round(v_payment.amount, 2) <>
     round(COALESCE(v_order.balance_due_amount,
       v_order.total_amount - COALESCE(v_order.wallet_applied_amount, 0)), 2) THEN
    RAISE EXCEPTION 'Payment amount does not match outstanding order balance' USING ERRCODE = '22023';
  END IF;

  UPDATE public.marketplace_payments
  SET status = 'SUCCEEDED',
      provider_ref = COALESCE(p_provider_ref, provider_ref),
      raw_callback = COALESCE(p_raw_callback, raw_callback),
      verified_at = now(),
      verification_source = 'CALLBACK',
      updated_at = now()
  WHERE id = p_payment_id AND status IN ('PENDING','PROCESSING')
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    SELECT * INTO v_payment FROM public.marketplace_payments WHERE id = p_payment_id;
    RETURN v_payment;
  END IF;

  IF v_order.status = 'CANCELLED' THEN
    -- The money arrived after cancellation. Do not resurrect the order or write a sale;
    -- create/expand the external refund case instead.
    SELECT COALESCE(SUM(amount), 0) INTO v_external_paid
    FROM public.marketplace_payments
    WHERE order_id = v_order.id AND status = 'SUCCEEDED' AND method <> 'WALLET';

    v_description := CASE
      WHEN length(btrim(COALESCE(v_order.cancellation_reason, ''))) >= 10
        THEN btrim(v_order.cancellation_reason)
      ELSE 'Paid order cancelled before payment confirmation; automatic refund review.'
    END;

    SELECT * INTO v_case
    FROM public.marketplace_refund_cases
    WHERE order_id = v_order.id
      AND status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','FAILED')
      AND provider_reference IS NULL
      AND resolution_method IS NULL
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.marketplace_refund_cases
      SET reason_code = 'SUPPLIER_CANCELLED',
          buyer_description = v_description,
          requested_amount = v_external_paid,
          approved_amount = NULL,
          status = 'REQUESTED',
          admin_decision = NULL,
          admin_decision_reason = NULL,
          decided_by = NULL,
          decided_at = NULL,
          updated_at = now()
      WHERE id = v_case.id
      RETURNING * INTO v_case;
    ELSE
      INSERT INTO public.marketplace_refund_cases(
        order_id, buyer_user_id, supplier_id, reason_code,
        buyer_description, requested_amount, currency
      )
      VALUES (
        v_order.id, v_order.buyer_user_id, v_order.supplier_id,
        'SUPPLIER_CANCELLED', v_description, v_external_paid, v_order.currency
      )
      RETURNING * INTO v_case;
    END IF;

    INSERT INTO public.marketplace_refund_case_events(
      case_id, actor_user_id, actor_role, event_type, to_status, details
    )
    VALUES (
      v_case.id, NULL, 'SYSTEM', 'LATE_PAYMENT_REFUND_CASE_CREATED', v_case.status,
      jsonb_build_object(
        'payment_id', v_updated.id,
        'external_paid', v_external_paid,
        'order_status', 'CANCELLED'
      )
    );

    SELECT email INTO v_email FROM auth.users WHERE id = v_order.buyer_user_id;
    INSERT INTO public.marketplace_notifications(
      event_type, channel, recipient_user_id, recipient_address, subject, body,
      entity_type, entity_id, order_id, supplier_id, dedupe_key
    )
    VALUES (
      'MARKETPLACE_REFUND_CASE_CREATED', 'EMAIL', v_order.buyer_user_id, v_email,
      'Payment received for cancelled order ' || v_order.order_number,
      'A payment was confirmed after this order was cancelled. The externally paid amount has been placed in DairiQ''s refund queue.',
      'marketplace_refund_case', v_case.id, v_order.id, v_order.supplier_id,
      'refund:' || v_case.id || ':late-payment'
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    RETURN v_updated;
  END IF;

  IF v_order.status <> 'PENDING_PAYMENT' THEN
    RAISE EXCEPTION 'Order cannot be settled from status %', v_order.status USING ERRCODE = '22023';
  END IF;

  UPDATE public.marketplace_orders
  SET status = 'PAID', payment_id = v_updated.id, updated_at = now()
  WHERE id = v_order.id AND status = 'PENDING_PAYMENT'
  RETURNING * INTO v_order;

  IF FOUND THEN
    -- The provider-managed split ledger is the financial record for these orders.
    IF EXISTS (SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=v_order.id) THEN
      RETURN v_updated;
    END IF;
    IF COALESCE(v_order.wallet_applied_amount, 0) > 0 THEN
      INSERT INTO public.marketplace_ledger_entries(
        entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
        amount, currency, description
      )
      VALUES (
        'SALE', v_order.id, v_order.supplier_id, NULL, 'BUYER', 'PLATFORM_COLLECTION',
        v_order.wallet_applied_amount, v_order.currency,
        'Wallet contribution to ' || v_order.order_number
      );
    END IF;

    INSERT INTO public.marketplace_ledger_entries(
      entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
      amount, currency, description
    )
    VALUES
      ('SALE', v_order.id, v_order.supplier_id, v_updated.id, 'BUYER', 'PLATFORM_COLLECTION',
       v_updated.amount, v_order.currency, 'External payment for ' || v_order.order_number),
      ('COMMISSION', v_order.id, v_order.supplier_id, v_updated.id, 'PLATFORM_COLLECTION', 'PLATFORM_COMMISSION',
       v_order.commission_amount, v_order.currency, 'Commission on ' || v_order.order_number),
      ('SUPPLIER_PAYABLE', v_order.id, v_order.supplier_id, v_updated.id, 'PLATFORM_COLLECTION', 'SUPPLIER_PAYABLE',
       v_order.supplier_payable, v_order.currency, 'Payable to supplier for ' || v_order.order_number),
      ('DELIVERY_ALLOCATION', v_order.id, v_order.supplier_id, v_updated.id, 'PLATFORM_COLLECTION', 'DELIVERY_ALLOCATION',
       v_order.delivery_fee, v_order.currency, 'Delivery fee for ' || v_order.order_number);
  END IF;

  RETURN v_updated;
END;
$function$

;

CREATE OR REPLACE FUNCTION public.compute_settlement(p_supplier_id uuid, p_period_start timestamp with time zone, p_period_end timestamp with time zone)
 RETURNS supplier_settlements
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hold integer;
  v_settlement public.supplier_settlements;
  v_order record;
  v_gross numeric := 0;
  v_commission numeric := 0;
  v_refund numeric := 0;
  v_net numeric := 0;
BEGIN
  -- Allow trusted database maintenance/scheduler sessions, while retaining
  -- the platform-admin requirement for application callers.
  IF session_user NOT IN ('postgres', 'supabase_admin') AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may compute settlements'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.supplier_is_approved(p_supplier_id) THEN
    RAISE EXCEPTION 'Supplier is not approved for settlement' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(settlement_hold_days, 3) INTO v_hold
  FROM public.marketplace_commission_configs
  WHERE supplier_id = p_supplier_id
    AND effective_from <= now()
    AND (effective_to IS NULL OR effective_to > now())
  ORDER BY effective_from DESC LIMIT 1;

  IF v_hold IS NULL THEN
    SELECT COALESCE(settlement_hold_days, 3) INTO v_hold
    FROM public.marketplace_commission_configs
    WHERE supplier_id IS NULL
      AND effective_from <= now()
      AND (effective_to IS NULL OR effective_to > now())
    ORDER BY effective_from DESC LIMIT 1;
  END IF;
  v_hold := COALESCE(v_hold, 3);

  INSERT INTO public.supplier_settlements
    (supplier_id, period_start, period_end, status, created_by)
  VALUES
    (p_supplier_id, p_period_start, p_period_end, 'PENDING', auth.uid())
  RETURNING * INTO v_settlement;

  FOR v_order IN
    SELECT o.*
    FROM public.marketplace_orders o
    JOIN public.marketplace_payments p
      ON p.id = o.payment_id AND p.status = 'SUCCEEDED'
    WHERE o.supplier_id = p_supplier_id
      AND o.status = 'DELIVERED'
      AND o.delivered_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.order_id=o.id)
      AND o.delivered_at >= p_period_start
      AND o.delivered_at < p_period_end
      AND o.delivered_at + make_interval(days => v_hold) <= now()
      AND NOT EXISTS (
        SELECT 1 FROM public.supplier_settlement_items si
        WHERE si.order_id = o.id
      )
    ORDER BY o.delivered_at
  LOOP
    INSERT INTO public.supplier_settlement_items
      (settlement_id, order_id, supplier_payable, commission_amount, refund_amount)
    VALUES
      (v_settlement.id, v_order.id, v_order.supplier_payable, v_order.commission_amount, 0)
    ON CONFLICT (order_id) DO NOTHING;

    IF FOUND THEN
      v_gross := v_gross + v_order.subtotal;
      v_commission := v_commission + v_order.commission_amount;
      v_net := v_net + v_order.supplier_payable;
    END IF;
  END LOOP;

  UPDATE public.supplier_settlements
  SET gross_sales = v_gross,
      commission_total = v_commission,
      refund_total = v_refund,
      net_payable = v_net,
      status = CASE WHEN v_net > 0 THEN 'AVAILABLE' ELSE 'PENDING' END,
      updated_at = now()
  WHERE id = v_settlement.id
  RETURNING * INTO v_settlement;

  IF v_net > 0 THEN
    PERFORM public.log_marketplace_audit(
      'SETTLEMENT_COMPUTED', 'supplier_settlement', v_settlement.id,
      p_supplier_id, NULL,
      jsonb_build_object('net_payable', v_net, 'orders', v_net > 0),
      NULL
    );
  END IF;

  RETURN v_settlement;
END;
$function$;

CREATE OR REPLACE FUNCTION public.run_supplier_settlement_cycle()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_supplier record;
  v_processed integer := 0;
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Settlement cycle is restricted to trusted database scheduler sessions'
      USING ERRCODE = '42501';
  END IF;

  IF NOT pg_try_advisory_xact_lock(hashtext('dairiq_supplier_settlement_cycle')) THEN
    RETURN 0;
  END IF;

  FOR v_supplier IN
    SELECT DISTINCT o.supplier_id
    FROM public.marketplace_orders o
    JOIN public.marketplace_payments p
      ON p.id = o.payment_id AND p.status = 'SUCCEEDED'
    JOIN public.suppliers s
      ON s.id = o.supplier_id AND s.status = 'APPROVED'
    WHERE o.status = 'DELIVERED'
      AND o.delivered_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.order_id=o.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.supplier_settlement_items si
        WHERE si.order_id = o.id
      )
      AND o.delivered_at + make_interval(days => COALESCE(
        (
          SELECT c.settlement_hold_days
          FROM public.marketplace_commission_configs c
          WHERE c.supplier_id = o.supplier_id
            AND c.effective_from <= now()
            AND (c.effective_to IS NULL OR c.effective_to > now())
          ORDER BY c.effective_from DESC LIMIT 1
        ),
        (
          SELECT c.settlement_hold_days
          FROM public.marketplace_commission_configs c
          WHERE c.supplier_id IS NULL
            AND c.effective_from <= now()
            AND (c.effective_to IS NULL OR c.effective_to > now())
          ORDER BY c.effective_from DESC LIMIT 1
        ),
        3
      )) <= now()
  LOOP
    PERFORM public.compute_settlement(
      v_supplier.supplier_id,
      '2000-01-01 00:00:00+00'::timestamptz,
      now() + interval '1 second'
    );
    v_processed := v_processed + 1;
  END LOOP;

  RETURN v_processed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.supplier_available_balance()
 RETURNS TABLE(available numeric, pending numeric, disputed numeric, settled_total numeric, paid_total numeric, currency text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH me AS (
  SELECT current_supplier_id() AS supplier_id
),
settled AS (
  SELECT
    COALESCE(SUM(s.net_payable) FILTER (WHERE s.status = 'AVAILABLE'), 0) AS avail,
    COALESCE(SUM(s.net_payable) FILTER (
      WHERE s.status IN ('AVAILABLE', 'PENDING', 'HELD', 'PAID')
    ), 0) AS total
  FROM supplier_settlements s, me
  WHERE s.supplier_id = me.supplier_id
),
requested AS (
  SELECT
    COALESCE(SUM(p.amount) FILTER (
      WHERE p.status IN ('PENDING', 'PROCESSING', 'APPROVED')
    ), 0) AS in_flight,
    COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'PAID'), 0) AS paid
  FROM supplier_payouts p, me
  WHERE p.supplier_id = me.supplier_id
),
held AS (
  SELECT COALESCE(SUM(o.supplier_payable), 0) AS amount
  FROM marketplace_orders o, me
  WHERE o.supplier_id = me.supplier_id
    AND o.status = 'DISPUTED'
    AND NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.order_id=o.id)
),
curr AS (
  SELECT COALESCE((
    SELECT s2.currency
    FROM supplier_settlements s2
    WHERE s2.supplier_id = me.supplier_id
    LIMIT 1
  ), 'KES') AS currency
  FROM me
)
SELECT
  GREATEST(settled.avail - requested.in_flight - requested.paid, 0) AS available,
  requested.in_flight AS pending,
  held.amount AS disputed,
  settled.total AS settled_total,
  requested.paid AS paid_total,
  curr.currency AS currency
FROM settled, requested, held, curr;
$function$;

CREATE OR REPLACE FUNCTION public.get_buyer_cancelled_refund_choices(p_order_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(case_id uuid, order_id uuid, order_number text, amount numeric, currency text, payment_method text, payment_provider text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT c.id, o.id, o.order_number, p.amount, c.currency, p.method, p.provider
 FROM public.marketplace_refund_cases c
 JOIN public.marketplace_orders o ON o.id=c.order_id
 JOIN public.marketplace_payments p ON p.order_id=o.id AND p.status='SUCCEEDED' AND p.method<>'WALLET'
 WHERE auth.uid() IS NOT NULL AND c.buyer_user_id=auth.uid() AND o.buyer_user_id=auth.uid()
   AND (p_order_id IS NULL OR o.id=p_order_id)
   AND NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.order_id=o.id)
   AND o.status='CANCELLED' AND c.reason_code='SUPPLIER_CANCELLED'
   AND c.status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW')
   AND c.resolution_method IS NULL AND c.provider_reference IS NULL
   AND p.currency=c.currency AND c.currency=o.currency
   AND p.amount=c.requested_amount AND p.amount>0
   AND p.amount<=o.total_amount-COALESCE(o.wallet_applied_amount,0)
   AND (SELECT count(*) FROM public.marketplace_payments p2
        WHERE p2.order_id=o.id AND p2.method<>'WALLET' AND p2.status='SUCCEEDED')=1
   AND NOT EXISTS (SELECT 1 FROM public.marketplace_ledger_entries l
         WHERE l.order_id=o.id AND l.entry_type='REFUND' AND l.payment_id IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM public.marketplace_wallet_transactions w
         WHERE w.order_id=o.id AND w.transaction_type='CREDIT' AND w.idempotency_key LIKE 'refund-wallet:%')
   AND NOT EXISTS (SELECT 1 FROM public.marketplace_refund_cases other
         WHERE other.order_id=o.id AND other.id<>c.id
           AND (other.provider_reference IS NOT NULL OR other.status IN ('APPROVED','PROCESSING','REFUNDED','PARTIALLY_REFUNDED')))
 ORDER BY c.created_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_stale_marketplace_payments(p_stale_minutes integer DEFAULT 5, p_order_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(payment_id uuid, order_id uuid, order_number text, old_status text, amount numeric, currency text, method text, provider text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_is_service_role boolean := false;
BEGIN
-- Determine if the caller is service_role (no auth.uid) or an authenticated user
v_is_service_role := (auth.uid() IS NULL);

-- If an authenticated (non-service) user is calling, restrict to their own orders
-- and only reconcile payments on orders they own.
IF NOT v_is_service_role THEN
RETURN QUERY
UPDATE marketplace_payments p
SET
status = 'FAILED',
failure_reason = 'Reconciled: payment timed out after ' || p_stale_minutes || ' minutes',
updated_at = now()
FROM marketplace_orders o
WHERE p.order_id = o.id
AND p.status IN ('PENDING', 'PROCESSING')
AND NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.payment_id=p.id)
AND p.created_at < now() - (p_stale_minutes || ' minutes')::interval
AND (p_order_id IS NULL OR p.order_id = p_order_id)
AND o.buyer_user_id = auth.uid()
RETURNING
p.id, p.order_id, o.order_number, p.status, p.amount, p.currency, p.method, p.provider;

-- service_role can reconcile all stale payments
ELSE
RETURN QUERY
UPDATE marketplace_payments p
SET
status = 'FAILED',
failure_reason = 'Reconciled: payment timed out after ' || p_stale_minutes || ' minutes',
updated_at = now()
FROM marketplace_orders o
WHERE p.order_id = o.id
AND p.status IN ('PENDING', 'PROCESSING')
AND NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.payment_id=p.id)
AND p.created_at < now() - (p_stale_minutes || ' minutes')::interval
AND (p_order_id IS NULL OR p.order_id = p_order_id)
RETURNING
p.id, p.order_id, o.order_number, p.status, p.amount, p.currency, p.method, p.provider;
END IF;
END;
$function$

;
