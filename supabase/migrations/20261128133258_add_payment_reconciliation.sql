-- Reconciliation function for stale marketplace payments.
-- Marks PENDING/PROCESSING payments older than the staleness threshold as FAILED
-- so the order can be retried. Callable by:
--   - service_role (automated reconciliation / edge function)
--   - authenticated users (for their own orders only)

CREATE OR REPLACE FUNCTION reconcile_stale_marketplace_payments(
  p_stale_minutes integer DEFAULT 5,
  p_order_id uuid DEFAULT NULL
) RETURNS TABLE(
  payment_id uuid,
  order_id uuid,
  order_number text,
  old_status text,
  amount numeric,
  currency text,
  method text,
  provider text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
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
      AND p.created_at < now() - (p_stale_minutes || ' minutes')::interval
      AND (p_order_id IS NULL OR p.order_id = p_order_id)
    RETURNING
      p.id, p.order_id, o.order_number, p.status, p.amount, p.currency, p.method, p.provider;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION reconcile_stale_marketplace_payments(integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION reconcile_stale_marketplace_payments(integer, uuid) TO authenticated, service_role;