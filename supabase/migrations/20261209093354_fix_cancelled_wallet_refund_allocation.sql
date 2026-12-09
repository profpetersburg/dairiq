CREATE OR REPLACE FUNCTION public.create_refund_case_for_cancelled_paid_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
DECLARE
 v_external_paid numeric:=0;
 v_wallet_return numeric:=0;
 v_case public.marketplace_refund_cases;
 v_account public.marketplace_wallet_accounts;
 v_email text;
 v_description text;
BEGIN
 IF NEW.status='CANCELLED' AND OLD.status IS DISTINCT FROM NEW.status THEN
  SELECT COALESCE(sum(amount),0) INTO v_external_paid
  FROM public.marketplace_payments
  WHERE order_id=NEW.id AND status='SUCCEEDED' AND method<>'WALLET';
  v_wallet_return:=LEAST(COALESCE(NEW.wallet_applied_amount,0),NEW.total_amount);
  v_description:=CASE WHEN length(btrim(COALESCE(NEW.cancellation_reason,'')))>=10
    THEN btrim(NEW.cancellation_reason)
    ELSE 'Paid order cancelled; automatic refund review. Reason: '||COALESCE(NULLIF(NEW.cancellation_reason,''),'not supplied') END;
  IF (v_external_paid>0 OR v_wallet_return>0)
    AND NOT EXISTS(SELECT 1 FROM public.marketplace_refund_cases WHERE order_id=NEW.id AND status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','PROCESSING','FAILED')) THEN

   IF v_wallet_return>0 THEN
    INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency)
    VALUES(NEW.buyer_user_id,NEW.currency) ON CONFLICT(buyer_user_id,currency) DO NOTHING;
    SELECT * INTO v_account FROM public.marketplace_wallet_accounts
    WHERE buyer_user_id=NEW.buyer_user_id AND currency=NEW.currency FOR UPDATE;
    INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,idempotency_key,description)
    VALUES(v_account.id,NEW.buyer_user_id,'CREDIT',v_wallet_return,NEW.currency,NEW.id,'cancel-wallet:'||NEW.id,
      'Return of wallet funds from cancelled marketplace order');
   END IF;

   IF v_external_paid>0 THEN
    INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency)
    VALUES(NEW.id,NEW.buyer_user_id,NEW.supplier_id,'SUPPLIER_CANCELLED',v_description,
      LEAST(NEW.total_amount-v_wallet_return,v_external_paid),NEW.currency)
    RETURNING * INTO v_case;
    INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
    VALUES(v_case.id,NULL,'SYSTEM','AUTO_CASE_CREATED',v_case.status,
      jsonb_build_object('order_number',NEW.order_number,'external_payment_refund',v_case.requested_amount,
       'wallet_returned',v_wallet_return,'source','PAID_ORDER_CANCELLATION'));
   ELSE
    INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency,
      status,resolution_method,approved_amount,wallet_credited_at,processed_at)
    VALUES(NEW.id,NEW.buyer_user_id,NEW.supplier_id,'SUPPLIER_CANCELLED',v_description,v_wallet_return,NEW.currency,
      'WALLET_CREDITED','WALLET',v_wallet_return,now(),now())
    RETURNING * INTO v_case;
    INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
    VALUES(v_case.id,NULL,'SYSTEM','CANCELLATION_WALLET_RETURNED','WALLET_CREDITED',
      jsonb_build_object('order_number',NEW.order_number,'wallet_returned',v_wallet_return,'source','PAID_ORDER_CANCELLATION'));
   END IF;

   SELECT email INTO v_email FROM auth.users WHERE id=NEW.buyer_user_id;
   INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
   VALUES('MARKETPLACE_REFUND_CASE_CREATED','EMAIL',NEW.buyer_user_id,v_email,'Refund update for cancelled order '||NEW.order_number,
    CASE WHEN v_external_paid>0 THEN
      'Your cancelled order has been sent to DairiQ for refund review. '||
      CASE WHEN v_wallet_return>0 THEN 'Your wallet contribution of KSh '||to_char(v_wallet_return,'FM999,999,990.00')||' has already been returned to your wallet. ' ELSE '' END||
      'You can also choose to receive the remaining eligible amount in your DairiQ wallet from the order details page.'
    ELSE 'Your cancelled order was paid using your DairiQ wallet. KSh '||to_char(v_wallet_return,'FM999,999,990.00')||' has been returned to your wallet automatically.' END,
    'marketplace_refund_case',v_case.id,NEW.id,NEW.supplier_id,'refund:'||v_case.id||':buyer-auto-case')
   ON CONFLICT(dedupe_key) DO NOTHING;
  END IF;
 END IF;
 RETURN NEW;
END; $$;