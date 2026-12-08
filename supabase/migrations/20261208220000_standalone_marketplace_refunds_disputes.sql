-- Standalone Refunds & Disputes module
-- All refund approvals remain with DairiQ platform administrators.
CREATE TABLE IF NOT EXISTS public.marketplace_refund_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE RESTRICT,
  buyer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  reason_code text NOT NULL CHECK (reason_code IN ('NOT_DELIVERED','WRONG_ITEMS','DAMAGED','QUALITY','QUANTITY','EXPIRED','SUPPLIER_CANCELLED','OTHER')),
  buyer_description text NOT NULL CHECK (length(btrim(buyer_description)) BETWEEN 10 AND 3000),
  requested_amount numeric(14,2) NOT NULL CHECK (requested_amount > 0),
  approved_amount numeric(14,2),
  currency text NOT NULL DEFAULT 'KES',
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','UNDER_REVIEW','SUPPLIER_RESPONSE_REQUIRED','APPROVED','REJECTED','PROCESSING','PARTIALLY_REFUNDED','REFUNDED','FAILED','CANCELLED')),
  supplier_response text,
  supplier_responded_at timestamptz,
  supplier_response_due_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours'),
  admin_decision text,
  admin_decision_reason text,
  decided_by uuid REFERENCES auth.users(id),
  decided_at timestamptz,
  provider_reference text,
  provider_confirmation text,
  processed_by uuid REFERENCES auth.users(id),
  processed_at timestamptz,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(order_id)
);

CREATE TABLE IF NOT EXISTS public.marketplace_refund_case_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.marketplace_refund_cases(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES auth.users(id),
  actor_role text NOT NULL CHECK (actor_role IN ('BUYER','SUPPLIER','PLATFORM_ADMIN','SYSTEM')),
  event_type text NOT NULL,
  from_status text,
  to_status text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_refund_cases_status_created
  ON public.marketplace_refund_cases(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_refund_cases_supplier
  ON public.marketplace_refund_cases(supplier_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_refund_events_case
  ON public.marketplace_refund_case_events(case_id, created_at);

ALTER TABLE public.marketplace_refund_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_refund_case_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_refund_cases FROM anon, authenticated;
REVOKE ALL ON public.marketplace_refund_case_events FROM anon, authenticated;
GRANT SELECT ON public.marketplace_refund_cases TO authenticated;
GRANT SELECT ON public.marketplace_refund_case_events TO authenticated;

DROP POLICY IF EXISTS "refund_case_participant_read" ON public.marketplace_refund_cases;
CREATE POLICY "refund_case_participant_read" ON public.marketplace_refund_cases
FOR SELECT TO authenticated USING (
  buyer_user_id = (select auth.uid())
  OR supplier_id = public.current_supplier_id()
  OR public.is_platform_admin()
);
DROP POLICY IF EXISTS "refund_case_event_participant_read" ON public.marketplace_refund_case_events;
CREATE POLICY "refund_case_event_participant_read" ON public.marketplace_refund_case_events
FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.marketplace_refund_cases c
    WHERE c.id = case_id AND (
      c.buyer_user_id = (select auth.uid())
      OR c.supplier_id = public.current_supplier_id()
      OR public.is_platform_admin()
    )
  )
);

CREATE OR REPLACE FUNCTION public.create_marketplace_refund_case(
  p_order_id uuid, p_reason_code text, p_description text, p_requested_amount numeric DEFAULT NULL
) RETURNS public.marketplace_refund_cases
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_order public.marketplace_orders; v_case public.marketplace_refund_cases; v_amount numeric;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.buyer_user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE='42501';
  END IF;
  IF v_order.status NOT IN ('PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY','DELIVERED','DISPUTED') THEN
    RAISE EXCEPTION 'This order is not eligible for a refund request' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.marketplace_payments p WHERE p.order_id=p_order_id AND p.status='SUCCEEDED') IS FALSE THEN
    RAISE EXCEPTION 'No successful payment exists for this order' USING ERRCODE='22023';
  END IF;
  IF p_reason_code NOT IN ('NOT_DELIVERED','WRONG_ITEMS','DAMAGED','QUALITY','QUANTITY','EXPIRED','SUPPLIER_CANCELLED','OTHER') THEN
    RAISE EXCEPTION 'Invalid refund reason' USING ERRCODE='22023';
  END IF;
  v_amount := round(coalesce(p_requested_amount,v_order.total_amount),2);
  IF v_amount <= 0 OR v_amount > v_order.total_amount THEN
    RAISE EXCEPTION 'Requested amount must be positive and no greater than the order total' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.marketplace_refund_cases(order_id,buyer_user_id,supplier_id,reason_code,buyer_description,requested_amount,currency)
  VALUES(p_order_id,auth.uid(),v_order.supplier_id,p_reason_code,btrim(p_description),v_amount,v_order.currency)
  RETURNING * INTO v_case;
  IF v_order.status='DELIVERED' THEN
    UPDATE public.marketplace_orders SET status='DISPUTED',dispute_reason=btrim(p_description),disputed_at=now(),updated_at=now() WHERE id=p_order_id;
  END IF;
  INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,to_status,details)
  VALUES(v_case.id,auth.uid(),'BUYER','REQUEST_SUBMITTED',v_case.status,jsonb_build_object('reason_code',p_reason_code,'requested_amount',v_amount));
  RETURN v_case;
END; $$;

CREATE OR REPLACE FUNCTION public.supplier_respond_marketplace_refund_case(p_case_id uuid,p_response text)
RETURNS public.marketplace_refund_cases
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases; v_old text;
BEGIN
  SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
  IF NOT FOUND OR v_case.supplier_id <> public.current_supplier_id() THEN
    RAISE EXCEPTION 'Refund case not found' USING ERRCODE='42501';
  END IF;
  IF v_case.status NOT IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW') THEN
    RAISE EXCEPTION 'This case is no longer awaiting a supplier response' USING ERRCODE='22023';
  END IF;
  IF length(btrim(coalesce(p_response,''))) < 5 OR length(p_response)>3000 THEN
    RAISE EXCEPTION 'Please provide a response between 5 and 3000 characters' USING ERRCODE='22023';
  END IF;
  v_old:=v_case.status;
  UPDATE public.marketplace_refund_cases SET supplier_response=btrim(p_response),supplier_responded_at=now(),status='UNDER_REVIEW',updated_at=now()
  WHERE id=p_case_id RETURNING * INTO v_case;
  INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status,details)
  VALUES(p_case_id,auth.uid(),'SUPPLIER','SUPPLIER_RESPONSE',v_old,'UNDER_REVIEW',jsonb_build_object('response',btrim(p_response)));
  RETURN v_case;
END; $$;

CREATE OR REPLACE FUNCTION public.platform_list_marketplace_refund_cases()
RETURNS TABLE(
  id uuid,order_id uuid,order_number text,buyer_user_id uuid,supplier_id uuid,buyer_name text,supplier_name text,
  reason_code text,buyer_description text,requested_amount numeric,approved_amount numeric,currency text,status text,
  supplier_response text,supplier_responded_at timestamptz,supplier_response_due_at timestamptz,
  admin_decision_reason text,provider_reference text,provider_confirmation text,failure_reason text,created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Only DairiQ platform administrators may view refund cases' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT c.id,c.order_id,o.order_number,c.buyer_user_id,c.supplier_id,
    coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),u.email),
    coalesce(s.trading_name,s.legal_name),c.reason_code,c.buyer_description,c.requested_amount,c.approved_amount,c.currency,c.status,
    c.supplier_response,c.supplier_responded_at,c.supplier_response_due_at,c.admin_decision_reason,c.provider_reference,c.provider_confirmation,c.failure_reason,c.created_at
  FROM public.marketplace_refund_cases c
  JOIN public.marketplace_orders o ON o.id=c.order_id
  LEFT JOIN public.suppliers s ON s.id=c.supplier_id
  LEFT JOIN auth.users u ON u.id=c.buyer_user_id
  ORDER BY CASE WHEN c.status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','PROCESSING','FAILED') THEN 0 ELSE 1 END,c.created_at;
END; $$;

CREATE OR REPLACE FUNCTION public.platform_decide_marketplace_refund_case(
  p_case_id uuid,p_decision text,p_approved_amount numeric DEFAULT NULL,p_reason text DEFAULT NULL
) RETURNS public.marketplace_refund_cases
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases; v_old text; v_amount numeric;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Only DairiQ platform administrators may decide refunds' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund case not found' USING ERRCODE='P0002'; END IF;
  IF v_case.status NOT IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','FAILED') THEN
    RAISE EXCEPTION 'Case cannot be decided from status %',v_case.status USING ERRCODE='22023';
  END IF;
  IF length(btrim(coalesce(p_reason,''))) < 5 THEN RAISE EXCEPTION 'A decision reason of at least 5 characters is required' USING ERRCODE='22023'; END IF;
  v_old:=v_case.status;
  IF upper(p_decision)='APPROVE' THEN
    v_amount:=round(coalesce(p_approved_amount,v_case.requested_amount),2);
    IF v_amount<=0 OR v_amount>v_case.requested_amount THEN RAISE EXCEPTION 'Approved amount must be positive and no greater than the requested amount' USING ERRCODE='22023'; END IF;
    UPDATE public.marketplace_orders SET status='REFUND_PENDING',updated_at=now() WHERE id=v_case.order_id AND status IN ('PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY','DELIVERED','DISPUTED');
    UPDATE public.marketplace_refund_cases SET status='APPROVED',approved_amount=v_amount,admin_decision='APPROVE',admin_decision_reason=btrim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now()
    WHERE id=p_case_id RETURNING * INTO v_case;
  ELSIF upper(p_decision)='REJECT' THEN
    UPDATE public.marketplace_refund_cases SET status='REJECTED',admin_decision='REJECT',admin_decision_reason=btrim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now()
    WHERE id=p_case_id RETURNING * INTO v_case;
    UPDATE public.marketplace_orders SET status=CASE WHEN status='DISPUTED' THEN 'DELIVERED' ELSE status END,
      dispute_resolved_at=now(),dispute_resolved_by=auth.uid(),dispute_resolution=btrim(p_reason),updated_at=now()
    WHERE id=v_case.order_id;
  ELSE RAISE EXCEPTION 'Decision must be APPROVE or REJECT' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status,details)
  VALUES(p_case_id,auth.uid(),'PLATFORM_ADMIN','ADMIN_DECISION',v_old,v_case.status,jsonb_build_object('decision',upper(p_decision),'approved_amount',v_case.approved_amount,'reason',btrim(p_reason)));
  RETURN v_case;
END; $$;

CREATE OR REPLACE FUNCTION public.platform_confirm_marketplace_refund(
  p_case_id uuid,p_provider_reference text,p_provider_confirmation text DEFAULT NULL
) RETURNS public.marketplace_refund_cases
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases; v_order public.marketplace_orders; v_old text;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Only DairiQ platform administrators may confirm refunds' USING ERRCODE='42501'; END IF;
  IF length(btrim(coalesce(p_provider_reference,''))) < 4 THEN RAISE EXCEPTION 'Provider refund reference is required' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_case FROM public.marketplace_refund_cases WHERE id=p_case_id FOR UPDATE;
  IF NOT FOUND OR v_case.status NOT IN ('APPROVED','PROCESSING') THEN RAISE EXCEPTION 'Only an approved refund can be confirmed' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.marketplace_refund_cases WHERE provider_reference=btrim(p_provider_reference) AND id<>p_case_id) THEN
    RAISE EXCEPTION 'This provider reference has already been used' USING ERRCODE='23505';
  END IF;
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
RETURNS public.marketplace_refund_cases
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_case public.marketplace_refund_cases;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Only DairiQ platform administrators may process refunds' USING ERRCODE='42501'; END IF;
  UPDATE public.marketplace_refund_cases SET status='PROCESSING',updated_at=now()
  WHERE id=p_case_id AND status='APPROVED' RETURNING * INTO v_case;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only approved cases can be marked as processing' USING ERRCODE='22023'; END IF;
  INSERT INTO public.marketplace_refund_case_events(case_id,actor_user_id,actor_role,event_type,from_status,to_status)
  VALUES(p_case_id,auth.uid(),'PLATFORM_ADMIN','REFUND_PROCESSING','APPROVED','PROCESSING');
  RETURN v_case;
END; $$;

REVOKE ALL ON FUNCTION public.create_marketplace_refund_case(uuid,text,text,numeric) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.supplier_respond_marketplace_refund_case(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.platform_list_marketplace_refund_cases() FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.platform_decide_marketplace_refund_case(uuid,text,numeric,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.platform_confirm_marketplace_refund(uuid,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.platform_mark_marketplace_refund_processing(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_marketplace_refund_case(uuid,text,text,numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_respond_marketplace_refund_case(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_list_marketplace_refund_cases() TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_decide_marketplace_refund_case(uuid,text,numeric,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_confirm_marketplace_refund(uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_mark_marketplace_refund_processing(uuid) TO authenticated;
