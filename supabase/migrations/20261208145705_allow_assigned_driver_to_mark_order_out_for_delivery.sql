CREATE OR REPLACE FUNCTION public.transition_order_status(p_order_id uuid, p_new_status text, p_reason text DEFAULT NULL::text)
RETURNS public.marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.marketplace_orders;
  v_is_buyer boolean;
  v_is_supplier boolean;
  v_is_admin boolean;
  v_is_assigned_driver boolean;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_buyer := v_order.buyer_user_id = auth.uid();
  v_is_supplier := v_order.supplier_id = public.current_supplier_id();
  v_is_admin := public.is_platform_admin();
  v_is_assigned_driver := v_order.fulfilment_method = 'DELIVERY' AND EXISTS (
    SELECT 1 FROM public.delivery_assignments da
    WHERE da.order_id = p_order_id
      AND da.driver_id = public.current_driver_id()
      AND da.status = 'IN_TRANSIT'
      AND da.journey_stage = 'TO_BUYER'
  );

  IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin OR v_is_assigned_driver) THEN
    RAISE EXCEPTION 'You do not have access to this order' USING ERRCODE = '42501';
  END IF;

  IF v_order.status = 'PENDING_PAYMENT' AND p_new_status = 'PAID' THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only the payment system may mark an order paid' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PENDING_PAYMENT' AND p_new_status = 'CANCELLED' THEN
    IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PAID' AND p_new_status IN ('ACCEPTED', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may accept or cancel a paid order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'ACCEPTED' AND p_new_status IN ('PREPARING', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PREPARING' AND p_new_status IN ('DISPATCHED', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'DISPATCHED' AND p_new_status = 'OUT_FOR_DELIVERY' THEN
    IF NOT (v_is_supplier OR v_is_admin OR v_is_assigned_driver) THEN
      RAISE EXCEPTION 'Only the supplier or the assigned driver may dispatch this order after collection' USING ERRCODE = '42501';
    END IF;
  ELSIF v_order.status = 'DISPATCHED' AND p_new_status IN ('CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'OUT_FOR_DELIVERY' AND p_new_status IN ('DELIVERED', 'REFUND_PENDING', 'DISPUTED') THEN
    IF p_new_status = 'DELIVERED' AND NOT (v_is_supplier OR v_is_admin) THEN
      RAISE EXCEPTION 'Only the supplier or an administrator may confirm delivery' USING ERRCODE = '42501';
    END IF;
  ELSIF v_order.status = 'DELIVERED' AND p_new_status IN ('REFUND_PENDING', 'DISPUTED') THEN
    IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'REFUND_PENDING' AND p_new_status IN ('REFUNDED', 'DISPUTED') THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only an administrator may complete a refund' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'DISPUTED' AND p_new_status IN ('REFUND_PENDING', 'DELIVERED', 'CANCELLED') THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only an administrator may resolve a dispute' USING ERRCODE = '42501'; END IF;
  ELSE
    RAISE EXCEPTION 'Illegal order transition from % to %', v_order.status, p_new_status USING ERRCODE = '22023';
  END IF;

  IF p_new_status = 'DISPUTED' AND v_is_buyer AND NOT v_is_admin
    AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'Tell us what went wrong so we can look into it' USING ERRCODE = '22023';
  END IF;

  UPDATE public.marketplace_orders SET
    status = p_new_status,
    accepted_at = CASE WHEN p_new_status = 'ACCEPTED' THEN now() ELSE accepted_at END,
    dispatched_at = CASE WHEN p_new_status = 'DISPATCHED' THEN now() ELSE dispatched_at END,
    delivered_at = CASE WHEN p_new_status = 'DELIVERED' THEN now() ELSE delivered_at END,
    cancelled_at = CASE WHEN p_new_status = 'CANCELLED' THEN now() ELSE cancelled_at END,
    cancellation_reason = CASE WHEN p_new_status = 'CANCELLED' THEN p_reason ELSE cancellation_reason END,
    dispute_reason = CASE WHEN p_new_status = 'DISPUTED' THEN p_reason ELSE dispute_reason END,
    disputed_at = CASE WHEN p_new_status = 'DISPUTED' THEN now() ELSE disputed_at END,
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  IF p_new_status = 'CANCELLED' THEN
    PERFORM public.release_order_stock(p_order_id);
  END IF;

  PERFORM public.log_marketplace_audit(
    'ORDER_STATUS_CHANGED', 'marketplace_order', p_order_id, v_order.supplier_id,
    jsonb_build_object('status', NULL),
    jsonb_build_object('status', p_new_status),
    p_reason
  );

  RETURN v_order;
END;
$function$;
