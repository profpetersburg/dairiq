ALTER TABLE public.marketplace_refund_cases DROP CONSTRAINT IF EXISTS marketplace_refund_cases_order_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_marketplace_refund_case_active_order
 ON public.marketplace_refund_cases(order_id)
 WHERE status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','PROCESSING','FAILED');

CREATE OR REPLACE FUNCTION public.create_marketplace_refund_case(
 p_order_id uuid,p_reason_code text,p_description text,p_requested_amount numeric DEFAULT NULL
) RETURNS public.marketplace_refund_cases
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_order public.marketplace_orders; v_case public.marketplace_refund_cases; v_amount numeric;
BEGIN
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR v_order.buyer_user_id<>auth.uid() THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='42501'; END IF;
 IF v_order.status NOT IN ('PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY','DELIVERED','DISPUTED','CANCELLED') THEN
  RAISE EXCEPTION 'This order is not eligible for a refund request' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.marketplace_payments p WHERE p.order_id=p_order_id AND p.status='SUCCEEDED') THEN
  RAISE EXCEPTION 'No successful payment exists for this order' USING ERRCODE='22023';
 END IF;
 IF p_reason_code NOT IN ('NOT_DELIVERED','WRONG_ITEMS','DAMAGED','QUALITY','QUANTITY','EXPIRED','SUPPLIER_CANCELLED','OTHER') THEN
  RAISE EXCEPTION 'Invalid refund reason' USING ERRCODE='22023';
 END IF;
 v_amount:=round(coalesce(p_requested_amount,v_order.total_amount),2);
 IF v_amount<=0 OR v_amount>v_order.total_amount THEN RAISE EXCEPTION 'Requested amount must be positive and no greater than the order total' USING ERRCODE='22023'; END IF;
 INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency)
 VALUES(p_order_id,auth.uid(),v_order.supplier_id,p_reason_code,btrim(p_description),v_amount,v_order.currency) RETURNING * INTO v_case;
 IF v_order.status='DELIVERED' THEN
  UPDATE public.marketplace_orders SET status='DISPUTED',dispute_reason=btrim(p_description),disputed_at=now(),updated_at=now() WHERE id=p_order_id;
 END IF;
 INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
 VALUES(v_case.id,auth.uid(),'BUYER','REQUEST_SUBMITTED',v_case.status,jsonb_build_object('reason_code',p_reason_code,'requested_amount',v_amount));
 RETURN v_case;
END; $$;
REVOKE ALL ON FUNCTION public.create_marketplace_refund_case(uuid,text,text,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_marketplace_refund_case(uuid,text,text,numeric) TO authenticated;
