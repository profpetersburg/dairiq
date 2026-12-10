-- Refund approvals and provider confirmation are restricted to SUPER_ADMIN/SYSTEM_ADMIN.
CREATE OR REPLACE FUNCTION public.is_marketplace_refund_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_users
    WHERE user_id = auth.uid()
      AND platform_role IN ('SUPER_ADMIN','SYSTEM_ADMIN')
  );
$$;
REVOKE ALL ON FUNCTION public.is_marketplace_refund_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_marketplace_refund_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_list_marketplace_refund_cases()
RETURNS TABLE(
 id uuid,order_id uuid,order_number text,buyer_user_id uuid,supplier_id uuid,buyer_name text,supplier_name text,
 reason_code text,buyer_description text,requested_amount numeric,approved_amount numeric,currency text,status text,
 supplier_response text,supplier_responded_at timestamptz,supplier_response_due_at timestamptz,
 admin_decision_reason text,provider_reference text,provider_confirmation text,failure_reason text,created_at timestamptz
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT public.is_marketplace_refund_admin() THEN RAISE EXCEPTION 'Only DairiQ super administrators may view refund cases' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT c.id,c.order_id,o.order_number,c.buyer_user_id,c.supplier_id,
  coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),u.email),coalesce(s.trading_name,s.legal_name),
  c.reason_code,c.buyer_description,c.requested_amount,c.approved_amount,c.currency,c.status,c.supplier_response,
  c.supplier_responded_at,c.supplier_response_due_at,c.admin_decision_reason,c.provider_reference,c.provider_confirmation,c.failure_reason,c.created_at
 FROM public.marketplace_refund_cases c JOIN public.marketplace_orders o ON o.id=c.order_id
 LEFT JOIN public.suppliers s ON s.id=c.supplier_id LEFT JOIN auth.users u ON u.id=c.buyer_user_id
 ORDER BY CASE WHEN c.status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','PROCESSING','FAILED') THEN 0 ELSE 1 END,c.created_at;
END; $$;

CREATE OR REPLACE FUNCTION public.platform_decide_marketplace_refund_case(
 p_case_id uuid,p_decision text,p_approved_amount numeric DEFAULT NULL,p_reason text DEFAULT NULL
) RETURNS public.marketplace_refund_cases LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases; v_old text; v_amount numeric;
BEGIN
 IF NOT public.is_marketplace_refund_admin() THEN RAISE EXCEPTION 'Only DairiQ super administrators may decide refunds' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Refund case not found' USING ERRCODE='P0002'; END IF;
 IF v_case.status NOT IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','FAILED') THEN RAISE EXCEPTION 'Case cannot be decided from status %',v_case.status USING ERRCODE='22023'; END IF;
 IF length(btrim(coalesce(p_reason,'')))<5 THEN RAISE EXCEPTION 'A decision reason of at least 5 characters is required' USING ERRCODE='22023'; END IF;
 v_old:=v_case.status;
 IF upper(p_decision)='APPROVE' THEN
  v_amount:=round(coalesce(p_approved_amount,v_case.requested_amount),2);
  IF v_amount<=0 OR v_amount>v_case.requested_amount THEN RAISE EXCEPTION 'Approved amount must be positive and no greater than the requested amount' USING ERRCODE='22023'; END IF;
  UPDATE public.marketplace_orders SET status='REFUND_PENDING',updated_at=now()
   WHERE id=v_case.order_id AND status IN ('PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY','DELIVERED','DISPUTED');
  UPDATE public.marketplace_refund_cases SET status='APPROVED',approved_amount=v_amount,admin_decision='APPROVE',
   admin_decision_reason=btrim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now()
   WHERE id=p_case_id RETURNING * INTO v_case;
 ELSIF upper(p_decision)='REJECT' THEN
  UPDATE public.marketplace_refund_cases SET status='REJECTED',admin_decision='REJECT',admin_decision_reason=btrim(p_reason),
   decided_by=auth.uid(),decided_at=now(),updated_at=now() WHERE id=p_case_id RETURNING * INTO v_case;
  UPDATE public.marketplace_orders SET status=CASE WHEN status='DISPUTED' THEN 'DELIVERED' ELSE status END,
   dispute_resolved_at=now(),dispute_resolved_by=auth.uid(),dispute_resolution=btrim(p_reason),updated_at=now() WHERE id=v_case.order_id;
 ELSE RAISE EXCEPTION 'Decision must be APPROVE or REJECT' USING ERRCODE='22023';
 END IF;
 INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status,details)
 VALUES(p_case_id,auth.uid(),'PLATFORM_ADMIN','ADMIN_DECISION',v_old,v_case.status,jsonb_build_object('decision',upper(p_decision),'approved_amount',v_case.approved_amount,'reason',btrim(p_reason)));
 RETURN v_case;
END; $$;

CREATE OR REPLACE FUNCTION public.platform_confirm_marketplace_refund(
 p_case_id uuid,p_provider_reference text,p_provider_confirmation text DEFAULT NULL
) RETURNS public.marketplace_refund_cases LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
  provider_reference=btrim(p_provider_reference),provider_confirmation=p_provider_confirmation,processed_by=auth.uid(),processed_at=now(),updated_at=now()
  WHERE id=p_case_id RETURNING * INTO v_case;
 INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status,details)
 VALUES(p_case_id,auth.uid(),'PLATFORM_ADMIN','PROVIDER_REFUND_CONFIRMED',v_old,v_case.status,jsonb_build_object('provider_reference',btrim(p_provider_reference),'confirmation',p_provider_confirmation,'amount',v_case.approved_amount));
 RETURN v_case;
END; $$;

CREATE OR REPLACE FUNCTION public.platform_mark_marketplace_refund_processing(p_case_id uuid)
RETURNS public.marketplace_refund_cases LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases;
BEGIN
 IF NOT public.is_marketplace_refund_admin() THEN RAISE EXCEPTION 'Only DairiQ super administrators may process refunds' USING ERRCODE='42501'; END IF;
 UPDATE public.marketplace_refund_cases SET status='PROCESSING',updated_at=now() WHERE id=p_case_id AND status='APPROVED' RETURNING * INTO v_case;
 IF NOT FOUND THEN RAISE EXCEPTION 'Only approved cases can be marked as processing' USING ERRCODE='22023'; END IF;
 INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status)
 VALUES(p_case_id,auth.uid(),'PLATFORM_ADMIN','REFUND_PROCESSING','APPROVED','PROCESSING');
 RETURN v_case;
END; $$;
