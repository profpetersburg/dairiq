CREATE OR REPLACE FUNCTION public.credit_marketplace_refund_to_wallet(p_case_id uuid)
RETURNS public.marketplace_refund_cases LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases; v_account public.marketplace_wallet_accounts; v_amount numeric; v_email text; v_order_status text;
BEGIN
 SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND OR v_case.buyer_user_id<>auth.uid() THEN RAISE EXCEPTION 'Refund case not found' USING ERRCODE='42501'; END IF;
 SELECT status INTO v_order_status FROM public.marketplace_orders WHERE id=v_case.order_id FOR UPDATE;
 IF v_order_status IS DISTINCT FROM 'CANCELLED' THEN RAISE EXCEPTION 'Wallet self-service credit is only available for cancelled orders; other refunds require platform review' USING ERRCODE='42501'; END IF;
 IF v_case.status NOT IN ('REQUESTED','UNDER_REVIEW','SUPPLIER_RESPONSE_REQUIRED','FAILED') THEN RAISE EXCEPTION 'This refund case cannot be credited to the wallet from status %',v_case.status USING ERRCODE='22023'; END IF;
 IF v_case.resolution_method IS NOT NULL THEN RAISE EXCEPTION 'A refund resolution has already been selected' USING ERRCODE='23505'; END IF;
 v_amount:=round(v_case.requested_amount,2); IF v_amount<=0 THEN RAISE EXCEPTION 'There is no refundable amount' USING ERRCODE='22023'; END IF;
 INSERT INTO public.marketplace_wallet_accounts(buyer_user_id,currency) VALUES(v_case.buyer_user_id,v_case.currency) ON CONFLICT(buyer_user_id,currency) DO NOTHING;
 SELECT * INTO v_account FROM public.marketplace_wallet_accounts WHERE buyer_user_id=v_case.buyer_user_id AND currency=v_case.currency FOR UPDATE;
 INSERT INTO public.marketplace_wallet_transactions(account_id,buyer_user_id,transaction_type,amount,currency,order_id,refund_case_id,idempotency_key,description)
 VALUES(v_account.id,v_case.buyer_user_id,'CREDIT',v_amount,v_case.currency,v_case.order_id,v_case.id,'refund-wallet:'||v_case.id,'Wallet credit for cancelled marketplace order');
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