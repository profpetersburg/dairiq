-- Buyer marketplace wallet and automatic refund handling for paid cancellations.
ALTER TABLE public.marketplace_orders
  ADD COLUMN IF NOT EXISTS wallet_applied_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS balance_due_amount numeric(12,2);

UPDATE public.marketplace_orders
SET balance_due_amount = GREATEST(total_amount - wallet_applied_amount, 0)
WHERE balance_due_amount IS NULL;

ALTER TABLE public.marketplace_refund_cases
  ADD COLUMN IF NOT EXISTS resolution_method text,
  ADD COLUMN IF NOT EXISTS wallet_credited_at timestamptz;

ALTER TABLE public.marketplace_refund_cases DROP CONSTRAINT IF EXISTS marketplace_refund_cases_status_check;
ALTER TABLE public.marketplace_refund_cases ADD CONSTRAINT marketplace_refund_cases_status_check
 CHECK (status IN ('REQUESTED','UNDER_REVIEW','SUPPLIER_RESPONSE_REQUIRED','APPROVED','REJECTED','PROCESSING','PARTIALLY_REFUNDED','REFUNDED','FAILED','CANCELLED','WALLET_CREDITED'));

CREATE TABLE IF NOT EXISTS public.marketplace_wallet_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 buyer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 currency text NOT NULL DEFAULT 'KES' CHECK(currency='KES'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(buyer_user_id,currency)
);

CREATE TABLE IF NOT EXISTS public.marketplace_wallet_transactions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.marketplace_wallet_accounts(id) ON DELETE RESTRICT,
 buyer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 transaction_type text NOT NULL CHECK(transaction_type IN ('CREDIT','DEBIT')),
 amount numeric(12,2) NOT NULL CHECK(amount>0),
 currency text NOT NULL DEFAULT 'KES' CHECK(currency='KES'),
 order_id uuid REFERENCES public.marketplace_orders(id) ON DELETE RESTRICT,
 refund_case_id uuid REFERENCES public.marketplace_refund_cases(id) ON DELETE RESTRICT,
 idempotency_key text NOT NULL UNIQUE,
 description text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_marketplace_wallet_tx_buyer_created
 ON public.marketplace_wallet_transactions(buyer_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_wallet_tx_order
 ON public.marketplace_wallet_transactions(order_id);

ALTER TABLE public.marketplace_wallet_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_wallet_transactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_wallet_accounts,public.marketplace_wallet_transactions FROM anon,authenticated;
GRANT SELECT ON public.marketplace_wallet_accounts,public.marketplace_wallet_transactions TO authenticated;
DROP POLICY IF EXISTS marketplace_wallet_account_owner_read ON public.marketplace_wallet_accounts;
CREATE POLICY marketplace_wallet_account_owner_read ON public.marketplace_wallet_accounts
 FOR SELECT TO authenticated USING (buyer_user_id=(select auth.uid()));
DROP POLICY IF EXISTS marketplace_wallet_transaction_owner_read ON public.marketplace_wallet_transactions;
CREATE POLICY marketplace_wallet_transaction_owner_read ON public.marketplace_wallet_transactions
 FOR SELECT TO authenticated USING (buyer_user_id=(select auth.uid()));

CREATE OR REPLACE FUNCTION public.marketplace_wallet_balance(p_currency text DEFAULT 'KES')
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_balance numeric;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 IF p_currency<>'KES' THEN RAISE EXCEPTION 'Only KES wallet balances are supported' USING ERRCODE='22023'; END IF;
 SELECT COALESCE(sum(CASE WHEN transaction_type='CREDIT' THEN amount ELSE -amount END),0)
 INTO v_balance FROM public.marketplace_wallet_transactions WHERE buyer_user_id=auth.uid() AND currency=p_currency;
 RETURN GREATEST(v_balance,0);
END; $$;

CREATE OR REPLACE FUNCTION public.credit_marketplace_refund_to_wallet(p_case_id uuid)
RETURNS public.marketplace_refund_cases LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases; v_account public.marketplace_wallet_accounts; v_amount numeric;
BEGIN
 SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND OR v_case.buyer_user_id<>auth.uid() THEN RAISE EXCEPTION 'Refund case not found' USING ERRCODE='42501'; END IF;
 IF v_case.status NOT IN ('REQUESTED','UNDER_REVIEW','SUPPLIER_RESPONSE_REQUIRED','FAILED') THEN
  RAISE EXCEPTION 'This refund case cannot be credited to the wallet from status %',v_case.status USING ERRCODE='22023';
 END IF;
 IF v_case.resolution_method IS NOT NULL THEN RAISE EXCEPTION 'A refund resolution has already been selected' USING ERRCODE='23505'; END IF;
 v_amount:=round(v_case.requested_amount,2);
 IF v_amount<=0 THEN RAISE EXCEPTION 'There is no refundable amount' USING ERRCODE='22023'; END IF;
 INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency) VALUES(v_case.buyer_user_id,v_case.currency)
 ON CONFLICT(buyer_user_id,currency) DO NOTHING;
 SELECT * INTO v_account FROM public.marketplace_wallet_accounts
 WHERE buyer_user_id=v_case.buyer_user_id AND currency=v_case.currency FOR UPDATE;
 INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,refund_case_id,idempotency_key,description)
 VALUES(v_account.id,v_case.buyer_user_id,'CREDIT',v_amount,v_case.currency,v_case.order_id,v_case.id,'refund-wallet:'||v_case.id,
  'Wallet credit for cancelled marketplace order');
 UPDATE public.marketplace_refund_cases SET status='WALLET_CREDITED',resolution_method='WALLET',
  approved_amount=v_amount,wallet_credited_at=now(),processed_at=now(),updated_at=now()
 WHERE id=v_case.id RETURNING * INTO v_case;
 INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status,details)
 VALUES(v_case.id,auth.uid(),'BUYER','WALLET_CREDITED',NULL,'WALLET_CREDITED',jsonb_build_object('amount',v_amount,'currency',v_case.currency));
 INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
 VALUES('MARKETPLACE_WALLET_CREDITED','IN_APP',v_case.buyer_user_id,'Refund added to your DairiQ wallet',
  'KSh '||to_char(v_amount,'FM999,999,990.00')||' from your cancelled order has been added to your marketplace wallet.',
  'marketplace_refund_case',v_case.id,v_case.order_id,v_case.supplier_id,'refund:'||v_case.id||':wallet-credit')
 ON CONFLICT(dedupe_key) DO NOTHING;
 RETURN v_case;
END; $$;

CREATE OR REPLACE FUNCTION public.apply_marketplace_wallet_to_order(p_order_id uuid)
RETURNS TABLE(wallet_applied numeric,balance_due numeric,wallet_balance numeric,order_paid boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_order public.marketplace_orders; v_account public.marketplace_wallet_accounts;
 v_balance numeric; v_apply numeric; v_due numeric; v_payment public.marketplace_payments;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR v_order.buyer_user_id<>auth.uid() THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='42501'; END IF;
 IF v_order.status<>'PENDING_PAYMENT' THEN RAISE EXCEPTION 'Order is not awaiting payment' USING ERRCODE='22023'; END IF;
 IF v_order.wallet_applied_amount>0 THEN
  SELECT COALESCE(sum(CASE WHEN transaction_type='CREDIT' THEN amount ELSE -amount END),0) INTO v_balance
  FROM public.marketplace_wallet_transactions WHERE buyer_user_id=auth.uid() AND currency=v_order.currency;
  RETURN QUERY SELECT v_order.wallet_applied_amount,COALESCE(v_order.balance_due_amount,v_order.total_amount-v_order.wallet_applied_amount),GREATEST(v_balance,0),
   (COALESCE(v_order.balance_due_amount,v_order.total_amount-v_order.wallet_applied_amount)=0);
  RETURN;
 END IF;
 INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency) VALUES(auth.uid(),v_order.currency)
 ON CONFLICT(buyer_user_id,currency) DO NOTHING;
 SELECT * INTO v_account FROM public.marketplace_wallet_accounts WHERE buyer_user_id=auth.uid() AND currency=v_order.currency FOR UPDATE;
 SELECT COALESCE(sum(CASE WHEN transaction_type='CREDIT' THEN amount ELSE -amount END),0) INTO v_balance
 FROM public.marketplace_wallet_transactions WHERE buyer_user_id=auth.uid() AND currency=v_order.currency;
 v_apply:=LEAST(GREATEST(v_balance,0),v_order.total_amount);
 v_due:=GREATEST(v_order.total_amount-v_apply,0);
 IF v_apply>0 THEN
  INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,idempotency_key,description)
  VALUES(v_account.id,auth.uid(),'DEBIT',v_apply,v_order.currency,v_order.id,'order-wallet:'||v_order.id,
   'Marketplace wallet applied to order '||v_order.order_number);
 END IF;
 UPDATE public.marketplace_orders SET wallet_applied_amount=v_apply,balance_due_amount=v_due,updated_at=now()
 WHERE id=v_order.id RETURNING * INTO v_order;
 IF v_due=0 THEN
  INSERT INTO public.marketplace_payments(order_id,buyer_user_id,supplier_id,amount,currency,method,provider,status,idempotency_key,verified_at,verification_source)
  VALUES(v_order.id,auth.uid(),v_order.supplier_id,v_order.total_amount,v_order.currency,'WALLET','internal','SUCCEEDED',
   'wallet-order:'||v_order.id,now(),'WALLET') RETURNING * INTO v_payment;
  UPDATE public.marketplace_orders SET status='PAID',payment_id=v_payment.id,updated_at=now() WHERE id=v_order.id;
  INSERT INTO public.marketplace_ledger_entries(entry_type,order_id,supplier_id,payment_id,debit_account,credit_account,amount,currency,description)
  VALUES
   ('SALE',v_order.id,v_order.supplier_id,v_payment.id,'BUYER','PLATFORM_COLLECTION',v_order.total_amount,v_order.currency,'Wallet-funded marketplace order '||v_order.order_number),
   ('COMMISSION',v_order.id,v_order.supplier_id,v_payment.id,'PLATFORM_COLLECTION','PLATFORM_COMMISSION',v_order.commission_amount,v_order.currency,'Commission on '||v_order.order_number),
   ('SUPPLIER_PAYABLE',v_order.id,v_order.supplier_id,v_payment.id,'PLATFORM_COLLECTION','SUPPLIER_PAYABLE',v_order.supplier_payable,v_order.currency,'Payable to supplier for '||v_order.order_number),
   ('DELIVERY_ALLOCATION',v_order.id,v_order.supplier_id,v_payment.id,'PLATFORM_COLLECTION','DELIVERY_ALLOCATION',v_order.delivery_fee,v_order.currency,'Delivery fee for '||v_order.order_number);
 END IF;
 SELECT COALESCE(sum(CASE WHEN transaction_type='CREDIT' THEN amount ELSE -amount END),0) INTO v_balance
 FROM public.marketplace_wallet_transactions WHERE buyer_user_id=auth.uid() AND currency=v_order.currency;
 RETURN QUERY SELECT v_apply,v_due,GREATEST(v_balance,0),v_due=0;
END; $$;

CREATE OR REPLACE FUNCTION public.create_refund_case_for_cancelled_paid_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
DECLARE v_paid numeric; v_amount numeric; v_case public.marketplace_refund_cases;
BEGIN
 IF NEW.status='CANCELLED' AND OLD.status IS DISTINCT FROM NEW.status THEN
  SELECT COALESCE(sum(amount),0) INTO v_paid FROM public.marketplace_payments
   WHERE order_id=NEW.id AND status='SUCCEEDED';
  v_amount:=LEAST(NEW.total_amount, v_paid + COALESCE(NEW.wallet_applied_amount,0));
  IF v_amount>0 AND NOT EXISTS(SELECT 1 FROM public.marketplace_refund_cases WHERE order_id=NEW.id) THEN
   INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency)
   VALUES(NEW.id,NEW.buyer_user_id,NEW.supplier_id,'SUPPLIER_CANCELLED',
    CASE WHEN length(btrim(COALESCE(NEW.cancellation_reason,'')))>=10 THEN btrim(NEW.cancellation_reason) ELSE 'Paid order cancelled; automatic refund review. Reason: '||COALESCE(NULLIF(NEW.cancellation_reason,''),'not supplied') END,v_amount,NEW.currency)
   RETURNING * INTO v_case;
   INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
   VALUES(v_case.id,NULL,'SYSTEM','AUTO_CASE_CREATED',v_case.status,jsonb_build_object('order_number',NEW.order_number,'amount',v_amount,'source','PAID_ORDER_CANCELLATION'));
   INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
   VALUES('MARKETPLACE_REFUND_CASE_CREATED','IN_APP',NEW.buyer_user_id,'Your cancelled order is eligible for a refund',
    'Choose to receive the eligible amount in your DairiQ wallet for your next order, or leave the case with DairiQ for an original-payment refund review.',
    'marketplace_refund_case',v_case.id,NEW.id,NEW.supplier_id,'refund:'||v_case.id||':buyer-choice')
   ON CONFLICT(dedupe_key) DO NOTHING;
  END IF;
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_marketplace_cancelled_order_refund_case ON public.marketplace_orders;
CREATE TRIGGER trg_marketplace_cancelled_order_refund_case
AFTER UPDATE OF status ON public.marketplace_orders
FOR EACH ROW EXECUTE FUNCTION public.create_refund_case_for_cancelled_paid_order();

-- Backfill only already-cancelled orders with confirmed money collected; failed/unpaid orders remain untouched.
INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency)
SELECT o.id,o.buyer_user_id,o.supplier_id,'SUPPLIER_CANCELLED',
 CASE WHEN length(btrim(COALESCE(o.cancellation_reason,'')))>=10 THEN btrim(o.cancellation_reason) ELSE 'Paid order cancelled; automatic refund review. Reason: '||COALESCE(NULLIF(o.cancellation_reason,''),'not supplied') END,
 LEAST(o.total_amount,COALESCE(p.paid_amount,0)+COALESCE(o.wallet_applied_amount,0)),o.currency
FROM public.marketplace_orders o
JOIN LATERAL(SELECT sum(amount) paid_amount FROM public.marketplace_payments WHERE order_id=o.id AND status='SUCCEEDED') p ON true
WHERE o.status='CANCELLED' AND COALESCE(p.paid_amount,0)+COALESCE(o.wallet_applied_amount,0)>0
 AND NOT EXISTS(SELECT 1 FROM public.marketplace_refund_cases c WHERE c.order_id=o.id)
;

-- Keep wallet transaction writes server-side only.
REVOKE ALL ON FUNCTION public.marketplace_wallet_balance(text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.credit_marketplace_refund_to_wallet(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.apply_marketplace_wallet_to_order(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.marketplace_wallet_balance(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.credit_marketplace_refund_to_wallet(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_marketplace_wallet_to_order(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.create_refund_case_for_cancelled_paid_order() FROM PUBLIC,anon,authenticated;

-- Payment confirmation reconciles the external remainder; wallet-funded value is already in the wallet ledger.
CREATE OR REPLACE FUNCTION public.confirm_marketplace_payment(p_payment_id uuid,p_provider_ref text,p_raw_callback jsonb DEFAULT NULL)
RETURNS public.marketplace_payments LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_payment public.marketplace_payments; v_order public.marketplace_orders; v_updated public.marketplace_payments;
BEGIN
 IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Payments may only be confirmed by the payment service' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_payment FROM public.marketplace_payments WHERE id=p_payment_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found' USING ERRCODE='P0002'; END IF;
 IF v_payment.status='SUCCEEDED' THEN RETURN v_payment; END IF;
 IF v_payment.status NOT IN ('PENDING','PROCESSING') THEN RAISE EXCEPTION 'Payment cannot be confirmed from status %',v_payment.status USING ERRCODE='22023'; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=v_payment.order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order not found for payment' USING ERRCODE='P0002'; END IF;
 IF round(v_payment.amount,2)<>round(COALESCE(v_order.balance_due_amount,v_order.total_amount-v_order.wallet_applied_amount),2) THEN
  RAISE EXCEPTION 'Payment amount does not match outstanding order balance' USING ERRCODE='22023';
 END IF;
 UPDATE public.marketplace_payments SET status='SUCCEEDED',provider_ref=COALESCE(p_provider_ref,provider_ref),
  raw_callback=COALESCE(p_raw_callback,raw_callback),verified_at=now(),verification_source='CALLBACK',updated_at=now()
 WHERE id=p_payment_id AND status IN ('PENDING','PROCESSING') RETURNING * INTO v_updated;
 IF NOT FOUND THEN SELECT * INTO v_payment FROM public.marketplace_payments WHERE id=p_payment_id; RETURN v_payment; END IF;
 UPDATE public.marketplace_orders SET status='PAID',payment_id=v_updated.id,updated_at=now()
 WHERE id=v_order.id AND status='PENDING_PAYMENT' RETURNING * INTO v_order;
 IF FOUND THEN
  IF v_order.wallet_applied_amount>0 THEN
   INSERT INTO public.marketplace_ledger_entries(entry_type,order_id,supplier_id,payment_id,debit_account,credit_account,amount,currency,description)
   VALUES('SALE',v_order.id,v_order.supplier_id,NULL,'BUYER','PLATFORM_COLLECTION',v_order.wallet_applied_amount,v_order.currency,'Wallet contribution to '||v_order.order_number);
  END IF;
  INSERT INTO public.marketplace_ledger_entries(entry_type,order_id,supplier_id,payment_id,debit_account,credit_account,amount,currency,description)
  VALUES
   ('SALE',v_order.id,v_order.supplier_id,v_updated.id,'BUYER','PLATFORM_COLLECTION',v_updated.amount,v_order.currency,'External payment for '||v_order.order_number),
   ('COMMISSION',v_order.id,v_order.supplier_id,v_updated.id,'PLATFORM_COLLECTION','PLATFORM_COMMISSION',v_order.commission_amount,v_order.currency,'Commission on '||v_order.order_number),
   ('SUPPLIER_PAYABLE',v_order.id,v_order.supplier_id,v_updated.id,'PLATFORM_COLLECTION','SUPPLIER_PAYABLE',v_order.supplier_payable,v_order.currency,'Payable to supplier for '||v_order.order_number),
   ('DELIVERY_ALLOCATION',v_order.id,v_order.supplier_id,v_updated.id,'PLATFORM_COLLECTION','DELIVERY_ALLOCATION',v_order.delivery_fee,v_order.currency,'Delivery fee for '||v_order.order_number);
 END IF;
 RETURN v_updated;
END; $$;
