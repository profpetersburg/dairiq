-- Farmer refund decisions are optional until the existing admin review begins.
-- Explicit buyer scoping permits returning only the safe choice metadata, not
-- payment credentials, other users' cases, or platform ledger details.
CREATE OR REPLACE FUNCTION public.get_buyer_cancelled_refund_choices(p_order_id uuid DEFAULT NULL)
RETURNS TABLE(case_id uuid, order_id uuid, order_number text, amount numeric,
 currency text, payment_method text, payment_provider text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
 SELECT c.id, o.id, o.order_number, p.amount, c.currency, p.method, p.provider
 FROM public.marketplace_refund_cases c
 JOIN public.marketplace_orders o ON o.id=c.order_id
 JOIN public.marketplace_payments p ON p.order_id=o.id AND p.status='SUCCEEDED' AND p.method<>'WALLET'
 WHERE auth.uid() IS NOT NULL AND c.buyer_user_id=auth.uid() AND o.buyer_user_id=auth.uid()
   AND (p_order_id IS NULL OR o.id=p_order_id)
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
$$;
REVOKE ALL ON FUNCTION public.get_buyer_cancelled_refund_choices(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_buyer_cancelled_refund_choices(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.credit_marketplace_refund_to_wallet(p_case_id uuid)
 RETURNS marketplace_refund_cases
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE v_case public.marketplace_refund_cases; v_account public.marketplace_wallet_accounts; v_amount numeric; v_email text; v_order_status text; v_order public.marketplace_orders;
BEGIN
 SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND OR auth.uid() IS NULL OR v_case.buyer_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Refund case not found' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=v_case.order_id FOR UPDATE;
 IF v_order.status IS DISTINCT FROM 'CANCELLED' THEN RAISE EXCEPTION 'Wallet self-service credit is only available for cancelled orders; other refunds require platform review' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.get_buyer_cancelled_refund_choices(v_case.order_id) c WHERE c.case_id=v_case.id) THEN
  RAISE EXCEPTION 'This case is no longer eligible for wallet credit; DairiQ will review the original payment' USING ERRCODE='22023';
 END IF;
 IF v_case.resolution_method IS NOT NULL THEN RAISE EXCEPTION 'A refund resolution has already been selected' USING ERRCODE='23505'; END IF;
 v_amount:=round(v_case.requested_amount,2); IF v_amount<=0 THEN RAISE EXCEPTION 'There is no refundable amount' USING ERRCODE='22023'; END IF;
 INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency) VALUES(v_case.buyer_user_id,v_case.currency) ON CONFLICT(buyer_user_id,currency) DO NOTHING;
 SELECT * INTO v_account FROM public.marketplace_wallet_accounts WHERE buyer_user_id=v_case.buyer_user_id AND currency=v_case.currency FOR UPDATE;
 INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,refund_case_id,idempotency_key,description)
 VALUES(v_account.id,v_case.buyer_user_id,'CREDIT',v_amount,v_case.currency,v_case.order_id,v_case.id,'refund-wallet:'||v_case.id,'Wallet credit for cancelled marketplace order');
 PERFORM public.record_marketplace_wallet_refund(v_case.order_id,v_amount,'Wallet refund: buyer wallet credit on '||v_order.order_number);
 UPDATE public.marketplace_refund_cases SET status='WALLET_CREDITED',resolution_method='WALLET',approved_amount=v_amount,wallet_credited_at=now(),processed_at=now(),updated_at=now() WHERE id=v_case.id RETURNING * INTO v_case;
 INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details) VALUES(v_case.id,auth.uid(),'BUYER','WALLET_CREDITED','WALLET_CREDITED',jsonb_build_object('amount',v_amount,'currency',v_case.currency));
 SELECT email INTO v_email FROM auth.users WHERE id=v_case.buyer_user_id;
 INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
 VALUES('MARKETPLACE_WALLET_CREDITED','EMAIL',v_case.buyer_user_id,v_email,'Refund added to your DairiQ wallet',
  'KSh '||to_char(v_amount,'FM999,999,990.00')||' from your cancelled order has been added to your marketplace wallet.',
  'marketplace_refund_case',v_case.id,v_case.order_id,v_case.supplier_id,'refund:'||v_case.id||':wallet-credit')
 ON CONFLICT(dedupe_key) DO NOTHING;
 RETURN v_case;
END; $function$;

CREATE OR REPLACE FUNCTION public.choose_cancelled_marketplace_refund(p_case_id uuid,p_method text,p_expected_amount numeric)
RETURNS public.marketplace_refund_cases
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE v_case public.marketplace_refund_cases; v_amount numeric;
BEGIN
 SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND OR auth.uid() IS NULL OR v_case.buyer_user_id IS DISTINCT FROM auth.uid() THEN
  RAISE EXCEPTION 'Refund case not found' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.marketplace_orders WHERE id=v_case.order_id FOR UPDATE;
 SELECT amount INTO v_amount FROM public.get_buyer_cancelled_refund_choices(v_case.order_id) WHERE case_id=p_case_id;
 IF v_amount IS NULL OR v_amount IS DISTINCT FROM p_expected_amount THEN
  RAISE EXCEPTION 'Refund eligibility or amount changed. Please refresh your order.' USING ERRCODE='22023';
 END IF;
 IF p_method='WALLET' THEN
  RETURN public.credit_marketplace_refund_to_wallet(p_case_id);
 ELSIF p_method='ORIGINAL_PAYMENT' THEN
  UPDATE public.marketplace_refund_cases SET resolution_method='ORIGINAL_PAYMENT',updated_at=now()
   WHERE id=p_case_id RETURNING * INTO v_case;
  INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status,details)
   VALUES(v_case.id,auth.uid(),'BUYER','REFUND_DESTINATION_SELECTED',v_case.status,v_case.status,
    jsonb_build_object('method',p_method,'amount',v_amount,'currency',v_case.currency));
  RETURN v_case;
 END IF;
 RAISE EXCEPTION 'Unknown refund destination' USING ERRCODE='22023';
END;
$$;

REVOKE ALL ON FUNCTION public.choose_cancelled_marketplace_refund(uuid,text,numeric) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.choose_cancelled_marketplace_refund(uuid,text,numeric) TO authenticated;

DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime')
  AND NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='marketplace_refund_cases') THEN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.marketplace_refund_cases;
 END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_refund_case_for_cancelled_paid_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
 v_external_paid numeric:=0; v_wallet_return numeric:=0; v_case public.marketplace_refund_cases;
 v_account public.marketplace_wallet_accounts; v_email text; v_description text;
BEGIN
 IF NEW.status<>'CANCELLED' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
 SELECT LEAST(COALESCE(sum(amount),0),COALESCE(NEW.wallet_applied_amount,0),NEW.total_amount)
 INTO v_wallet_return FROM public.marketplace_wallet_transactions
 WHERE order_id=NEW.id AND buyer_user_id=NEW.buyer_user_id AND currency=NEW.currency
   AND transaction_type='DEBIT' AND idempotency_key='order-wallet:'||NEW.id;
 IF v_wallet_return>0 THEN
  INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency) VALUES(NEW.buyer_user_id,NEW.currency)
  ON CONFLICT(buyer_user_id,currency) DO NOTHING;
  SELECT * INTO v_account FROM public.marketplace_wallet_accounts
   WHERE buyer_user_id=NEW.buyer_user_id AND currency=NEW.currency FOR UPDATE;
  INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,idempotency_key,description)
  VALUES(v_account.id,NEW.buyer_user_id,'CREDIT',v_wallet_return,NEW.currency,NEW.id,'cancel-wallet:'||NEW.id,
   'Return of wallet funds from cancelled marketplace order') ON CONFLICT(idempotency_key) DO NOTHING;
  IF FOUND AND EXISTS(SELECT 1 FROM public.marketplace_ledger_entries WHERE order_id=NEW.id AND entry_type='SALE') THEN
   PERFORM public.record_marketplace_wallet_refund(NEW.id,v_wallet_return,'Automatic wallet-funded cancellation return on '||NEW.order_number);
  END IF;
 END IF;
 SELECT COALESCE(SUM(amount),0) INTO v_external_paid FROM public.marketplace_payments
  WHERE order_id=NEW.id AND status='SUCCEEDED' AND method<>'WALLET';
 v_description:=CASE WHEN length(btrim(COALESCE(NEW.cancellation_reason,'')))>=10 THEN btrim(NEW.cancellation_reason)
  ELSE 'Paid order cancelled; automatic refund review. Reason: '||COALESCE(NULLIF(NEW.cancellation_reason,''),'not supplied') END;
 IF v_external_paid>0 THEN
  SELECT * INTO v_case FROM public.marketplace_refund_cases
   WHERE order_id=NEW.id AND status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','FAILED')
    AND provider_reference IS NULL AND resolution_method IS NULL
   ORDER BY created_at LIMIT 1 FOR UPDATE;
  IF FOUND THEN
   UPDATE public.marketplace_refund_cases SET reason_code='SUPPLIER_CANCELLED',buyer_description=v_description,
    requested_amount=v_external_paid,approved_amount=NULL,status='REQUESTED',admin_decision=NULL,
    admin_decision_reason=NULL,decided_by=NULL,decided_at=NULL,updated_at=now()
   WHERE id=v_case.id RETURNING * INTO v_case;
   INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status,details)
   VALUES(v_case.id,NULL,'SYSTEM','CANCELLATION_REFUND_EXPANDED',NULL,'REQUESTED',
    jsonb_build_object('external_paid',v_external_paid,'wallet_returned',v_wallet_return,'source','PAID_ORDER_CANCELLATION'));
  ELSE
   IF NOT EXISTS(SELECT 1 FROM public.marketplace_refund_cases WHERE order_id=NEW.id
      AND resolution_method='ORIGINAL_PAYMENT' AND status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','PROCESSING','PARTIALLY_REFUNDED','REFUNDED')) THEN
    INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency)
    VALUES(NEW.id,NEW.buyer_user_id,NEW.supplier_id,'SUPPLIER_CANCELLED',v_description,v_external_paid,NEW.currency)
    RETURNING * INTO v_case;
    INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
    VALUES(v_case.id,NULL,'SYSTEM','AUTO_CASE_CREATED',v_case.status,
     jsonb_build_object('order_number',NEW.order_number,'external_payment_refund',v_external_paid,
      'wallet_returned',v_wallet_return,'source','PAID_ORDER_CANCELLATION'));
   END IF;
  END IF;
 ELSIF v_wallet_return>0 THEN
  SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE order_id=NEW.id ORDER BY created_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
   INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency,
    status,resolution_method,approved_amount,wallet_credited_at,processed_at)
   VALUES(NEW.id,NEW.buyer_user_id,NEW.supplier_id,'SUPPLIER_CANCELLED',v_description,v_wallet_return,NEW.currency,
    'WALLET_CREDITED','WALLET',v_wallet_return,now(),now()) RETURNING * INTO v_case;
   INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
   VALUES(v_case.id,NULL,'SYSTEM','CANCELLATION_WALLET_RETURNED','WALLET_CREDITED',
    jsonb_build_object('order_number',NEW.order_number,'wallet_returned',v_wallet_return));
  END IF;
 END IF;
 IF v_case.id IS NOT NULL THEN
  SELECT email INTO v_email FROM auth.users WHERE id=NEW.buyer_user_id;
  INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,
   entity_type,entity_id,order_id,supplier_id,dedupe_key)
  VALUES('MARKETPLACE_REFUND_CASE_CREATED','EMAIL',NEW.buyer_user_id,v_email,
   'Refund update for cancelled order '||NEW.order_number,
   CASE WHEN v_external_paid>0 THEN 'Your cancelled order has been sent to DairiQ for refund review. '||
    CASE WHEN v_wallet_return>0 THEN 'Your wallet contribution of KSh '||to_char(v_wallet_return,'FM999,999,990.00')||
     ' has already been returned to your wallet. ' ELSE '' END||'The externally paid amount is in the admin refund queue.'
    ELSE 'Your cancelled order was paid using your DairiQ wallet. KSh '||
     to_char(v_wallet_return,'FM999,999,990.00')||' has been returned to your marketplace wallet automatically.' END,
   'marketplace_refund_case',v_case.id,NEW.id,NEW.supplier_id,'refund:'||v_case.id||':buyer-auto-case')
  ON CONFLICT(dedupe_key) DO NOTHING;
 END IF;
 RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.issue_marketplace_refund(p_order_id uuid, p_amount numeric DEFAULT NULL::numeric, p_reason text DEFAULT NULL::text)
 RETURNS marketplace_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.marketplace_orders;
  v_payment_id uuid;
  v_external_paid numeric;
  v_wallet_returned numeric := 0;
  v_prior_refunds numeric := 0;
  v_prior_commission numeric := 0;
  v_prior_supplier numeric := 0;
  v_policy text;
  v_refund numeric;
  v_commission_reversal numeric := 0;
  v_supplier_reduction numeric := 0;
  v_item public.supplier_settlement_items;
  v_settlement public.supplier_settlements;
BEGIN
  -- Money leaves the platform here, so this is platform-administrator only. A supplier
  -- or buyer JWT cannot reach it, and EXECUTE is revoked from anon below.
  IF NOT public.is_marketplace_refund_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may issue a refund' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status <> 'REFUND_PENDING' THEN
    RAISE EXCEPTION 'Mark the order refund pending first; it is currently %', v_order.status
      USING ERRCODE = '22023';
  END IF;

  -- Idempotency: the ledger is the record of what actually moved, so a second call
  -- cannot refund the same order twice.
  IF EXISTS (
    SELECT 1 FROM marketplace_ledger_entries
    WHERE order_id = p_order_id AND entry_type = 'REFUND' AND payment_id IS NOT NULL
  ) OR EXISTS (
    SELECT 1 FROM public.marketplace_wallet_transactions
    WHERE order_id=p_order_id AND transaction_type='CREDIT' AND idempotency_key LIKE 'refund-wallet:%'
  ) THEN
    RAISE EXCEPTION 'This order has already been refunded' USING ERRCODE = '22023';
  END IF;

  SELECT id, amount INTO v_payment_id, v_external_paid FROM marketplace_payments
  WHERE order_id = p_order_id AND status = 'SUCCEEDED' AND method<>'WALLET' AND currency=v_order.currency
  ORDER BY created_at DESC LIMIT 1;
  IF v_payment_id IS NULL THEN
    RAISE EXCEPTION 'No successful payment exists for this order, so there is nothing to refund'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(sum(amount),0) INTO v_wallet_returned FROM public.marketplace_wallet_transactions
   WHERE order_id=p_order_id AND transaction_type='CREDIT' AND idempotency_key='cancel-wallet:'||p_order_id;
  SELECT COALESCE(sum(amount),0) INTO v_prior_refunds FROM public.marketplace_ledger_entries
   WHERE order_id=p_order_id AND entry_type='REFUND';
  v_refund := ROUND(COALESCE(p_amount, v_external_paid), 2);
  IF v_refund <= 0 OR v_refund > v_external_paid OR v_refund + GREATEST(v_prior_refunds,v_wallet_returned) > ROUND(v_order.total_amount, 2) THEN
    RAISE EXCEPTION 'Refund exceeds the externally paid amount or remaining unrefunded balance of order %',
      v_order.order_number USING ERRCODE = '22023';
  END IF;

  -- Which part of the commission is given back follows the policy that was in force for
  -- this supplier, falling back to the platform default.
  SELECT refund_commission_policy INTO v_policy
  FROM marketplace_commission_configs
  WHERE supplier_id = v_order.supplier_id
    AND effective_from <= COALESCE(v_order.created_at, now())
    AND (effective_to IS NULL OR effective_to > COALESCE(v_order.created_at, now()))
  ORDER BY effective_from DESC LIMIT 1;

  IF v_policy IS NULL THEN
    SELECT refund_commission_policy INTO v_policy
    FROM marketplace_commission_configs
    WHERE supplier_id IS NULL
      AND effective_from <= COALESCE(v_order.created_at, now())
      AND (effective_to IS NULL OR effective_to > COALESCE(v_order.created_at, now()))
    ORDER BY effective_from DESC LIMIT 1;
  END IF;
  v_policy := COALESCE(v_policy, 'FULL_REVERSAL');

  IF v_policy = 'FULL_REVERSAL' THEN
    v_commission_reversal := ROUND(v_order.commission_amount, 2);
  ELSIF v_policy = 'PRO_RATA' AND v_order.total_amount > 0 THEN
    v_commission_reversal := ROUND(v_order.commission_amount * ((v_prior_refunds+v_refund) / v_order.total_amount), 2);
  ELSE
    v_commission_reversal := 0;
  END IF;

  SELECT COALESCE(sum(amount),0) INTO v_prior_commission FROM public.marketplace_ledger_entries
   WHERE order_id=p_order_id AND entry_type='COMMISSION_REVERSAL';
  v_commission_reversal:=GREATEST(v_commission_reversal-v_prior_commission,0);
  SELECT COALESCE(sum(amount),0) INTO v_prior_supplier FROM public.marketplace_ledger_entries
   WHERE order_id=p_order_id AND entry_type='ADJUSTMENT' AND debit_account='SUPPLIER_PAYABLE'
    AND payment_id IS NULL AND description LIKE 'Supplier payable reduction for wallet refund on %';
  -- The supplier keeps the delivery allocation only in proportion to what was kept.
  v_supplier_reduction := GREATEST(ROUND(v_order.supplier_payable * ((v_prior_refunds+v_refund) / v_order.total_amount), 2)-v_prior_supplier,0);

  -- Buyer gets their money back, drawn from what the platform collected.
  INSERT INTO marketplace_ledger_entries (
    entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
    amount, currency, description, created_by
  ) VALUES (
    'REFUND', p_order_id, v_order.supplier_id, v_payment_id,
    'PLATFORM_COLLECTION', 'BUYER', v_refund, v_order.currency,
    'Refund on ' || v_order.order_number, auth.uid()
  );

  IF v_commission_reversal > 0 THEN
    INSERT INTO marketplace_ledger_entries (
      entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
      amount, currency, description, created_by
    ) VALUES (
      'COMMISSION_REVERSAL', p_order_id, v_order.supplier_id, v_payment_id,
      'PLATFORM_COMMISSION', 'PLATFORM_COLLECTION', v_commission_reversal, v_order.currency,
      'Commission reversed on ' || v_order.order_number || ' (' || v_policy || ')', auth.uid()
    );
  END IF;

  IF v_supplier_reduction > 0 THEN
    INSERT INTO marketplace_ledger_entries (
      entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
      amount, currency, description, created_by
    ) VALUES (
      'ADJUSTMENT', p_order_id, v_order.supplier_id, v_payment_id,
      'SUPPLIER_PAYABLE', 'PLATFORM_COLLECTION', v_supplier_reduction, v_order.currency,
      'Supplier payable reduced by refund on ' || v_order.order_number, auth.uid()
    );
  END IF;

  UPDATE marketplace_orders SET
    status = 'REFUNDED',
    refund_amount = GREATEST(v_prior_refunds,v_wallet_returned)+v_refund,
    refunded_at = now(),
    refund_reason = p_reason,
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  -- If the order had already been rolled into a settlement, correct that settlement so a
  -- supplier is never paid out on money that was returned to the buyer.
  SELECT * INTO v_item FROM supplier_settlement_items WHERE order_id = p_order_id FOR UPDATE;
  IF FOUND THEN
    UPDATE supplier_settlement_items SET
      refund_amount = refund_amount + v_refund,
      commission_amount = GREATEST(commission_amount - v_commission_reversal, 0),
      supplier_payable = GREATEST(supplier_payable - v_supplier_reduction, 0)
    WHERE id = v_item.id;

    SELECT * INTO v_settlement FROM supplier_settlements WHERE id = v_item.settlement_id FOR UPDATE;

    UPDATE supplier_settlements SET
      refund_total = refund_total + v_refund,
      commission_total = GREATEST(commission_total - v_commission_reversal, 0),
      net_payable = GREATEST(net_payable - v_supplier_reduction, 0),
      -- A settlement already paid out stays paid; the recovery shows up in reconciliation
      -- as a negative carry rather than by rewriting history.
      status = CASE
        WHEN v_settlement.status = 'PAID' THEN 'PAID'
        WHEN v_settlement.status = 'AVAILABLE' THEN 'HELD'
        ELSE v_settlement.status
      END,
      hold_reason = CASE
        WHEN v_settlement.status = 'AVAILABLE' THEN 'A refund was issued against a settled order'
        ELSE hold_reason
      END,
      updated_at = now()
    WHERE id = v_item.settlement_id;
  END IF;

  PERFORM log_marketplace_audit(
    'ORDER_REFUNDED', 'marketplace_order', p_order_id, v_order.supplier_id,
    jsonb_build_object('status', 'REFUND_PENDING'),
    jsonb_build_object(
      'status', 'REFUNDED',
      'refund_amount', v_refund,
      'commission_reversal', v_commission_reversal,
      'policy', v_policy
    ),
    p_reason
  );

  RETURN v_order;
END;
$function$;

CREATE OR REPLACE FUNCTION public.platform_confirm_marketplace_refund(p_case_id uuid, p_provider_reference text, p_provider_confirmation text DEFAULT NULL::text)
 RETURNS marketplace_refund_cases
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_case public.marketplace_refund_cases; v_order public.marketplace_orders; v_old text;
BEGIN
 IF NOT public.is_marketplace_refund_admin() THEN RAISE EXCEPTION 'Only DairiQ super administrators may confirm refunds' USING ERRCODE='42501'; END IF;
 IF length(btrim(coalesce(p_provider_reference,'')))<4 THEN RAISE EXCEPTION 'Provider refund reference is required' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND OR v_case.status NOT IN ('APPROVED','PROCESSING') THEN RAISE EXCEPTION 'Only an approved refund can be confirmed' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.marketplace_refund_cases WHERE provider_reference=btrim(p_provider_reference) AND id<>p_case_id) THEN RAISE EXCEPTION 'This provider reference has already been used' USING ERRCODE='23505'; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=v_case.order_id FOR UPDATE;
 IF v_order.status<>'REFUND_PENDING' THEN RAISE EXCEPTION 'Order is not awaiting refund' USING ERRCODE='22023'; END IF;
 v_old:=v_case.status;
 PERFORM public.issue_marketplace_refund(v_order.id,v_case.approved_amount,v_case.admin_decision_reason);
 UPDATE public.marketplace_refund_cases SET status=CASE WHEN approved_amount<requested_amount THEN 'PARTIALLY_REFUNDED' ELSE 'REFUNDED' END,
  resolution_method='ORIGINAL_PAYMENT',provider_reference=btrim(p_provider_reference),provider_confirmation=p_provider_confirmation,processed_by=auth.uid(),processed_at=now(),updated_at=now()
  WHERE id=p_case_id RETURNING * INTO v_case;
 INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status,details)
 VALUES(p_case_id,auth.uid(),'PLATFORM_ADMIN','PROVIDER_REFUND_CONFIRMED',v_old,v_case.status,jsonb_build_object('provider_reference',btrim(p_provider_reference),'confirmation',p_provider_confirmation,'amount',v_case.approved_amount));
 RETURN v_case;
END; $function$;

CREATE OR REPLACE FUNCTION public.enqueue_marketplace_refund_case_notifications()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
 v_order_number text;
 v_buyer_email text;
 v_supplier_email text;
 v_subject text;
 v_body text;
BEGIN
 SELECT order_number INTO v_order_number FROM public.marketplace_orders WHERE id=NEW.order_id;
 SELECT email INTO v_buyer_email FROM auth.users WHERE id=NEW.buyer_user_id;
 SELECT contact_email INTO v_supplier_email FROM public.suppliers WHERE id=NEW.supplier_id;

 IF TG_OP='INSERT' THEN
  IF NEW.status='WALLET_CREDITED' THEN RETURN NEW; END IF;
  v_subject := 'New DairiQ refund request — order ' || coalesce(v_order_number,'');
  v_body := 'A buyer has submitted a refund request for order ' || coalesce(v_order_number,'') ||
    '. Reason: ' || NEW.reason_code || '. Requested amount: ' || NEW.requested_amount || ' ' || NEW.currency ||
    '. Please open your supplier order in DairiQ and respond within 48 hours.';
  INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
  VALUES('MARKETPLACE_REFUND_REQUESTED','EMAIL',NULL,v_supplier_email,v_subject,v_body,
    'marketplace_refund_case',NEW.id,NEW.order_id,NEW.supplier_id,'refund:'||NEW.id||':requested:supplier')
  ON CONFLICT(dedupe_key) DO NOTHING;
 ELSIF NEW.supplier_response IS DISTINCT FROM OLD.supplier_response AND NEW.supplier_response IS NOT NULL THEN
  v_subject := 'Supplier response received — order ' || coalesce(v_order_number,'');
  v_body := 'The supplier has responded to your DairiQ refund request for order ' || coalesce(v_order_number,'') ||
    '. DairiQ will review the response and update your case.';
  INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
  VALUES('MARKETPLACE_REFUND_SUPPLIER_RESPONSE','EMAIL',NEW.buyer_user_id,v_buyer_email,v_subject,v_body,
    'marketplace_refund_case',NEW.id,NEW.order_id,NEW.supplier_id,'refund:'||NEW.id||':supplier-response:'||coalesce(NEW.supplier_responded_at::text,''))
  ON CONFLICT(dedupe_key) DO NOTHING;
 ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('APPROVED','PROCESSING','REJECTED','REFUNDED','PARTIALLY_REFUNDED','FAILED') THEN
  v_subject := CASE WHEN NEW.status IN ('REFUNDED','PARTIALLY_REFUNDED') THEN 'Your DairiQ refund has been processed — order '
    ELSE 'DairiQ refund case update — order ' END || coalesce(v_order_number,'');
  v_body := CASE NEW.status
    WHEN 'APPROVED' THEN 'DairiQ has approved your refund request. The return of funds is awaiting confirmation.'
    WHEN 'PROCESSING' THEN 'Your refund is in progress. The return of funds has not yet been confirmed.'
    WHEN 'REJECTED' THEN 'DairiQ has reviewed your refund request and declined it. Reason: ' || coalesce(NEW.admin_decision_reason,'Please contact DairiQ support.')
    WHEN 'REFUNDED' THEN 'Your refund has been confirmed. Amount: ' || coalesce(NEW.approved_amount,0) || ' ' || NEW.currency || '.'
    WHEN 'PARTIALLY_REFUNDED' THEN 'A partial refund has been confirmed. Amount: ' || coalesce(NEW.approved_amount,0) || ' ' || NEW.currency || '.'
    ELSE 'Your refund request needs further attention. DairiQ will contact you with the next steps.'
  END;
  INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
  VALUES('MARKETPLACE_REFUND_'||NEW.status,'EMAIL',NEW.buyer_user_id,v_buyer_email,v_subject,v_body,
    'marketplace_refund_case',NEW.id,NEW.order_id,NEW.supplier_id,'refund:'||NEW.id||':status:'||NEW.status||':'||coalesce(NEW.updated_at::text,''))
  ON CONFLICT(dedupe_key) DO NOTHING;
 END IF;
 RETURN NEW;
END; $function$;


-- Lease new outbox claims; SENT/SKIPPED rows are never requeued.
CREATE OR REPLACE FUNCTION public.claim_marketplace_notifications(p_limit integer DEFAULT 50)
 RETURNS SETOF marketplace_notifications
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_batch integer := least(greatest(coalesce(p_limit, 50), 1), 200);
BEGIN
IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501';
END IF;

RETURN QUERY
UPDATE marketplace_notifications n SET
status = 'PENDING',
attempts = n.attempts + 1,
scheduled_for = now() + interval '10 minutes'
WHERE n.id IN (
SELECT id FROM marketplace_notifications
WHERE status IN ('PENDING', 'FAILED')
AND scheduled_for <= now()
AND attempts < 5
ORDER BY scheduled_for
LIMIT v_batch
FOR UPDATE SKIP LOCKED
)
RETURNING n.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_marketplace_notification(p_id uuid, p_status text, p_provider_ref text DEFAULT NULL::text, p_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501';
END IF;

IF p_status NOT IN ('SENT', 'SKIPPED', 'FAILED') THEN
RAISE EXCEPTION 'Unknown completion status' USING ERRCODE = '22023';
END IF;

UPDATE marketplace_notifications SET
status = p_status,
provider_ref = COALESCE(p_provider_ref, provider_ref),
last_error = CASE WHEN p_status = 'SENT' THEN NULL ELSE p_error END,
sent_at = CASE WHEN p_status = 'SENT' THEN now() ELSE sent_at END,
scheduled_for = CASE
WHEN p_status = 'FAILED' AND attempts < 5
THEN now() + (attempts * interval '5 minutes')
ELSE scheduled_for
END
WHERE id = p_id AND status IN ('PENDING','FAILED');
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_marketplace_wallet_refund(p_order_id uuid, p_amount numeric, p_reason text DEFAULT 'Wallet refund for cancelled marketplace order'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
 v_order public.marketplace_orders;
 v_policy text:='FULL_REVERSAL';
 v_supplier_reduction numeric:=0;
 v_cumulative numeric:=0;
 v_commission_target numeric:=0;
 v_commission_already numeric:=0;
 v_commission_delta numeric:=0;
 v_supplier_already numeric:=0;
 v_item public.supplier_settlement_items;
 v_settlement public.supplier_settlements;
BEGIN
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR p_amount<=0 OR p_amount>v_order.total_amount THEN RAISE EXCEPTION 'Invalid wallet refund amount' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.marketplace_ledger_entries WHERE order_id=p_order_id AND entry_type='REFUND' AND payment_id IS NULL
   AND description=p_reason) THEN RETURN; END IF;

 SELECT refund_commission_policy INTO v_policy
 FROM public.marketplace_commission_configs
 WHERE supplier_id=v_order.supplier_id AND effective_from<=COALESCE(v_order.created_at,now())
  AND (effective_to IS NULL OR effective_to>COALESCE(v_order.created_at,now()))
 ORDER BY effective_from DESC LIMIT 1;
 IF v_policy IS NULL THEN
  SELECT refund_commission_policy INTO v_policy FROM public.marketplace_commission_configs
  WHERE supplier_id IS NULL AND effective_from<=COALESCE(v_order.created_at,now())
   AND (effective_to IS NULL OR effective_to>COALESCE(v_order.created_at,now()))
  ORDER BY effective_from DESC LIMIT 1;
 END IF;
 v_policy:=COALESCE(v_policy,'FULL_REVERSAL');

 SELECT COALESCE(sum(amount),0) INTO v_cumulative FROM public.marketplace_ledger_entries
 WHERE order_id=p_order_id AND entry_type='REFUND' AND payment_id IS NULL;
 v_cumulative:=v_cumulative+p_amount;
 IF v_cumulative>v_order.total_amount THEN RAISE EXCEPTION 'Wallet refunds exceed order total' USING ERRCODE='22023'; END IF;
 SELECT COALESCE(sum(amount),0) INTO v_supplier_already FROM public.marketplace_ledger_entries
 WHERE order_id=p_order_id AND entry_type='ADJUSTMENT' AND payment_id IS NULL
   AND debit_account='SUPPLIER_PAYABLE' AND description LIKE 'Supplier payable reduction for wallet refund on %';
 v_supplier_reduction:=GREATEST(ROUND(v_order.supplier_payable*(v_cumulative/NULLIF(v_order.total_amount,0)),2)-v_supplier_already,0);
 IF v_policy='FULL_REVERSAL' THEN
  v_commission_target:=CASE WHEN v_cumulative>=v_order.total_amount THEN ROUND(v_order.commission_amount,2) ELSE 0 END;
 ELSIF v_policy='PRO_RATA' THEN
  v_commission_target:=ROUND(v_order.commission_amount*(v_cumulative/v_order.total_amount),2);
 END IF;
 SELECT COALESCE(sum(amount),0) INTO v_commission_already FROM public.marketplace_ledger_entries
 WHERE order_id=p_order_id AND entry_type='COMMISSION_REVERSAL' AND payment_id IS NULL;
 v_commission_delta:=GREATEST(v_commission_target-v_commission_already,0);

 INSERT INTO public.marketplace_ledger_entries(entry_type,order_id,supplier_id,debit_account,credit_account,amount,currency,description)
 VALUES('REFUND',p_order_id,v_order.supplier_id,'PLATFORM_COLLECTION','BUYER_WALLET',p_amount,v_order.currency,p_reason);
 IF v_supplier_reduction>0 THEN
  INSERT INTO public.marketplace_ledger_entries(entry_type,order_id,supplier_id,debit_account,credit_account,amount,currency,description)
  VALUES('ADJUSTMENT',p_order_id,v_order.supplier_id,'SUPPLIER_PAYABLE','PLATFORM_COLLECTION',v_supplier_reduction,v_order.currency,
   'Supplier payable reduction for wallet refund on '||v_order.order_number);
 END IF;
 IF v_commission_delta>0 THEN
  INSERT INTO public.marketplace_ledger_entries(entry_type,order_id,supplier_id,debit_account,credit_account,amount,currency,description)
  VALUES('COMMISSION_REVERSAL',p_order_id,v_order.supplier_id,'PLATFORM_COMMISSION','PLATFORM_COLLECTION',v_commission_delta,v_order.currency,
   'Commission reversed for wallet refund on '||v_order.order_number);
 END IF;

 SELECT * INTO v_item FROM public.supplier_settlement_items WHERE order_id=p_order_id FOR UPDATE;
 IF FOUND THEN
  UPDATE public.supplier_settlement_items SET
   refund_amount=COALESCE(refund_amount,0)+p_amount,
   commission_amount=GREATEST(COALESCE(commission_amount,0)-v_commission_delta,0),
   supplier_payable=GREATEST(COALESCE(supplier_payable,0)-v_supplier_reduction,0)
  WHERE id=v_item.id;
  SELECT * INTO v_settlement FROM public.supplier_settlements WHERE id=v_item.settlement_id FOR UPDATE;
  UPDATE public.supplier_settlements SET
   refund_total=COALESCE(refund_total,0)+p_amount,
   commission_total=GREATEST(COALESCE(commission_total,0)-v_commission_delta,0),
   net_payable=GREATEST(COALESCE(net_payable,0)-v_supplier_reduction,0),
   status=CASE WHEN v_settlement.status='AVAILABLE' THEN 'HELD' ELSE v_settlement.status END,
   hold_reason=CASE WHEN v_settlement.status='AVAILABLE' THEN 'A wallet refund was issued against a settled order' ELSE v_settlement.hold_reason END,
   updated_at=now()
  WHERE id=v_item.settlement_id;
 END IF;
END; $function$;
