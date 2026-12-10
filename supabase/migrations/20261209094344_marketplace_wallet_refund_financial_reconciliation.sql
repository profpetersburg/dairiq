CREATE OR REPLACE FUNCTION public.record_marketplace_wallet_refund(
 p_order_id uuid,p_amount numeric,p_reason text DEFAULT 'Wallet refund for cancelled marketplace order'
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_order public.marketplace_orders;
 v_policy text:='FULL_REVERSAL';
 v_supplier_reduction numeric:=0;
 v_cumulative numeric:=0;
 v_commission_target numeric:=0;
 v_commission_already numeric:=0;
 v_commission_delta numeric:=0;
 v_item public.supplier_settlement_items;
 v_settlement public.supplier_settlements;
BEGIN
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR p_amount<=0 OR p_amount>v_order.total_amount THEN RAISE EXCEPTION 'Invalid wallet refund amount' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.marketplace_ledger_entries WHERE order_id=p_order_id AND entry_type='REFUND' AND payment_id IS NULL
   AND description=p_reason) THEN RETURN; END IF;

 v_supplier_reduction:=ROUND(v_order.supplier_payable*(p_amount/NULLIF(v_order.total_amount,0)),2);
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
END; $$;

CREATE OR REPLACE FUNCTION public.create_refund_case_for_cancelled_paid_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
DECLARE v_external_paid numeric:=0; v_wallet_return numeric:=0; v_case public.marketplace_refund_cases; v_account public.marketplace_wallet_accounts; v_email text; v_description text;
BEGIN
 IF NEW.status='CANCELLED' AND OLD.status IS DISTINCT FROM NEW.status THEN
  SELECT COALESCE(sum(amount),0) INTO v_external_paid FROM public.marketplace_payments
  WHERE order_id=NEW.id AND status='SUCCEEDED' AND method<>'WALLET';
  v_wallet_return:=LEAST(COALESCE(NEW.wallet_applied_amount,0),NEW.total_amount);
  v_description:=CASE WHEN length(btrim(COALESCE(NEW.cancellation_reason,'')))>=10 THEN btrim(NEW.cancellation_reason)
   ELSE 'Paid order cancelled; automatic refund review. Reason: '||COALESCE(NULLIF(NEW.cancellation_reason,''),'not supplied') END;
  IF (v_external_paid>0 OR v_wallet_return>0) AND NOT EXISTS(
   SELECT 1 FROM public.marketplace_refund_cases WHERE order_id=NEW.id
    AND status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','PROCESSING','FAILED')) THEN
   IF v_wallet_return>0 THEN
    INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency) VALUES(NEW.buyer_user_id,NEW.currency)
     ON CONFLICT(buyer_user_id,currency) DO NOTHING;
    SELECT * INTO v_account FROM public.marketplace_wallet_accounts WHERE buyer_user_id=NEW.buyer_user_id AND currency=NEW.currency FOR UPDATE;
    INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,idempotency_key,description)
     VALUES(v_account.id,NEW.buyer_user_id,'CREDIT',v_wallet_return,NEW.currency,NEW.id,'cancel-wallet:'||NEW.id,'Return of wallet funds from cancelled marketplace order');
    PERFORM public.record_marketplace_wallet_refund(NEW.id,v_wallet_return,'Wallet refund: cancellation return on '||NEW.order_number);
   END IF;
   IF v_external_paid>0 THEN
    INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency)
    VALUES(NEW.id,NEW.buyer_user_id,NEW.supplier_id,'SUPPLIER_CANCELLED',v_description,LEAST(NEW.total_amount-v_wallet_return,v_external_paid),NEW.currency)
    RETURNING * INTO v_case;
    INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
    VALUES(v_case.id,NULL,'SYSTEM','AUTO_CASE_CREATED',v_case.status,jsonb_build_object('order_number',NEW.order_number,'external_payment_refund',v_case.requested_amount,'wallet_returned',v_wallet_return,'source','PAID_ORDER_CANCELLATION'));
   ELSE
    INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency,status,resolution_method,approved_amount,wallet_credited_at,processed_at)
    VALUES(NEW.id,NEW.buyer_user_id,NEW.supplier_id,'SUPPLIER_CANCELLED',v_description,v_wallet_return,NEW.currency,'WALLET_CREDITED','WALLET',v_wallet_return,now(),now())
    RETURNING * INTO v_case;
    INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
    VALUES(v_case.id,NULL,'SYSTEM','CANCELLATION_WALLET_RETURNED','WALLET_CREDITED',jsonb_build_object('order_number',NEW.order_number,'wallet_returned',v_wallet_return,'source','PAID_ORDER_CANCELLATION'));
   END IF;
   SELECT email INTO v_email FROM auth.users WHERE id=NEW.buyer_user_id;
   INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
   VALUES('MARKETPLACE_REFUND_CASE_CREATED','EMAIL',NEW.buyer_user_id,v_email,'Refund update for cancelled order '||NEW.order_number,
    CASE WHEN v_external_paid>0 THEN 'Your cancelled order has been sent to DairiQ for refund review. '||
      CASE WHEN v_wallet_return>0 THEN 'Your wallet contribution of KSh '||to_char(v_wallet_return,'FM999,999,990.00')||' has already been returned to your wallet. ' ELSE '' END||
      'You can also choose to receive the remaining eligible amount in your DairiQ wallet from the order details page.'
    ELSE 'Your cancelled order was paid using your DairiQ wallet. KSh '||to_char(v_wallet_return,'FM999,999,990.00')||' has been returned to your wallet automatically.' END,
    'marketplace_refund_case',v_case.id,NEW.id,NEW.supplier_id,'refund:'||v_case.id||':buyer-auto-case')
   ON CONFLICT(dedupe_key) DO NOTHING;
  END IF;
 END IF;
 RETURN NEW;
END; $$;

-- Apply matching finance entries to the already credited staging test order exactly once.
SELECT public.record_marketplace_wallet_refund(c.order_id,c.requested_amount,'Wallet refund: buyer wallet credit on '||o.order_number)
FROM public.marketplace_refund_cases c
JOIN public.marketplace_orders o ON o.id=c.order_id
WHERE c.status='WALLET_CREDITED'
 AND NOT EXISTS(SELECT 1 FROM public.marketplace_ledger_entries l WHERE l.order_id=c.order_id AND l.entry_type='REFUND' AND l.payment_id IS NULL
  AND l.description='Wallet refund: buyer wallet credit on '||o.order_number);

CREATE OR REPLACE FUNCTION public.credit_marketplace_refund_to_wallet(p_case_id uuid)
RETURNS public.marketplace_refund_cases LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases; v_account public.marketplace_wallet_accounts; v_amount numeric; v_email text; v_order_status text; v_order public.marketplace_orders;
BEGIN
 SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND OR v_case.buyer_user_id<>auth.uid() THEN RAISE EXCEPTION 'Refund case not found' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=v_case.order_id FOR UPDATE;
 IF v_order.status IS DISTINCT FROM 'CANCELLED' THEN RAISE EXCEPTION 'Wallet self-service credit is only available for cancelled orders; other refunds require platform review' USING ERRCODE='42501'; END IF;
 IF v_case.status NOT IN ('REQUESTED','UNDER_REVIEW','SUPPLIER_RESPONSE_REQUIRED','FAILED') THEN RAISE EXCEPTION 'This refund case cannot be credited to the wallet from status %',v_case.status USING ERRCODE='22023'; END IF;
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
END; $$;
REVOKE ALL ON FUNCTION public.record_marketplace_wallet_refund(uuid,numeric,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.create_refund_case_for_cancelled_paid_order() FROM PUBLIC,anon,authenticated;