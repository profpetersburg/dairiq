-- Phase 3 remainder: refunds and reconciliation.
--
-- transition_order_status() already allows an administrator to move an order to
-- REFUND_PENDING and then to REFUNDED, but nothing wrote the money side of that move:
-- no ledger entry, no commission reversal, and no reduction of the supplier's payable.
-- This adds the missing money path plus the platform-wide reconciliation view.

ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS refund_amount numeric;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS refunded_at timestamptz;
ALTER TABLE public.marketplace_orders ADD COLUMN IF NOT EXISTS refund_reason text;

CREATE OR REPLACE FUNCTION public.issue_marketplace_refund(
  p_order_id uuid,
  p_amount numeric DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS public.marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.marketplace_orders;
  v_payment_id uuid;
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
    WHERE order_id = p_order_id AND entry_type = 'REFUND'
  ) THEN
    RAISE EXCEPTION 'This order has already been refunded' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_payment_id FROM marketplace_payments
  WHERE order_id = p_order_id AND status = 'SUCCEEDED'
  ORDER BY created_at DESC LIMIT 1;
  IF v_payment_id IS NULL THEN
    RAISE EXCEPTION 'No successful payment exists for this order, so there is nothing to refund'
      USING ERRCODE = '22023';
  END IF;

  v_refund := ROUND(COALESCE(p_amount, v_order.total_amount), 2);
  IF v_refund <= 0 OR v_refund > ROUND(v_order.total_amount, 2) THEN
    RAISE EXCEPTION 'A refund must be greater than zero and no more than the order total of %',
      v_order.total_amount USING ERRCODE = '22023';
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
    v_commission_reversal := ROUND(v_order.commission_amount * (v_refund / v_order.total_amount), 2);
  ELSE
    v_commission_reversal := 0;
  END IF;

  -- The supplier keeps the delivery allocation only in proportion to what was kept.
  v_supplier_reduction := ROUND(v_order.supplier_payable * (v_refund / v_order.total_amount), 2);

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
    refund_amount = v_refund,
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

REVOKE ALL ON FUNCTION public.issue_marketplace_refund(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_marketplace_refund(uuid, numeric, text) TO service_role;

-- Reconciliation: what was collected, what was earned, what was returned, what is still
-- owed, and what has actually left the platform. Platform administrators only.
CREATE OR REPLACE FUNCTION public.marketplace_reconciliation(
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL
)
RETURNS TABLE(
  supplier_id uuid,
  supplier_name text,
  orders_count integer,
  collected numeric,
  commission_earned numeric,
  refunded numeric,
  commission_reversed numeric,
  net_payable numeric,
  settled numeric,
  paid_out numeric,
  outstanding numeric,
  currency text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_from timestamptz := COALESCE(p_from, now() - interval '90 days');
  v_to timestamptz := COALESCE(p_to, now());
BEGIN
  IF NOT public.is_marketplace_refund_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may view reconciliation'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH windowed_orders AS (
    SELECT o.*
    FROM marketplace_orders o
    WHERE o.created_at >= v_from AND o.created_at < v_to
  ),
  money AS (
    SELECT
      p.supplier_id,
      SUM(CASE WHEN p.status = 'SUCCEEDED' THEN p.amount ELSE 0 END) AS collected,
      SUM(CASE WHEN p.status = 'SUCCEEDED' THEN 1 ELSE 0 END) AS payments_count
    FROM marketplace_payments p
    WHERE p.created_at >= v_from AND p.created_at < v_to
    GROUP BY p.supplier_id
  ),
  ledger AS (
    SELECT
      l.supplier_id,
      SUM(CASE WHEN l.entry_type = 'REFUND' THEN l.amount ELSE 0 END) AS refunded,
      SUM(CASE WHEN l.entry_type = 'COMMISSION_REVERSAL' THEN l.amount ELSE 0 END) AS commission_reversed
    FROM marketplace_ledger_entries l
    WHERE l.created_at >= v_from AND l.created_at < v_to
    GROUP BY l.supplier_id
  ),
  settlements AS (
    SELECT
      s.supplier_id,
      SUM(CASE WHEN s.status IN ('AVAILABLE', 'PROCESSING', 'PAID') THEN s.net_payable ELSE 0 END) AS settled
    FROM supplier_settlements s
    WHERE s.created_at >= v_from AND s.created_at < v_to
    GROUP BY s.supplier_id
  ),
  payouts AS (
    SELECT
      po.supplier_id,
      SUM(CASE WHEN po.status = 'PAID' THEN po.amount ELSE 0 END) AS paid_out
    FROM supplier_payouts po
    WHERE po.created_at >= v_from AND po.created_at < v_to
    GROUP BY po.supplier_id
  ),
  supplier_ids AS (
    SELECT supplier_id FROM money
    UNION SELECT supplier_id FROM ledger
    UNION SELECT supplier_id FROM settlements
    UNION SELECT supplier_id FROM payouts
    UNION SELECT supplier_id FROM windowed_orders
  )
  SELECT
    si.supplier_id,
    COALESCE(s.trading_name, s.legal_name, 'Unknown supplier'),
    COALESCE(o.orders_count, 0),
    COALESCE(m.collected, 0),
    COALESCE(o.commission_earned, 0),
    COALESCE(l.refunded, 0),
    COALESCE(l.commission_reversed, 0),
    COALESCE(o.net_payable, 0),
    COALESCE(st.settled, 0),
    COALESCE(pa.paid_out, 0),
    COALESCE(o.net_payable, 0) - COALESCE(pa.paid_out, 0),
    COALESCE(o.currency, 'KES')
  FROM supplier_ids si
  LEFT JOIN suppliers s ON s.id = si.supplier_id
  LEFT JOIN money m ON m.supplier_id = si.supplier_id
  LEFT JOIN ledger l ON l.supplier_id = si.supplier_id
  LEFT JOIN settlements st ON st.supplier_id = si.supplier_id
  LEFT JOIN payouts pa ON pa.supplier_id = si.supplier_id
  LEFT JOIN (
    SELECT
      wo.supplier_id,
      COUNT(*) FILTER (WHERE wo.status <> 'PENDING_PAYMENT' AND wo.status <> 'CANCELLED')::integer AS orders_count,
      SUM(CASE WHEN wo.status <> 'PENDING_PAYMENT' AND wo.status <> 'CANCELLED'
               THEN wo.commission_amount ELSE 0 END) AS commission_earned,
      SUM(CASE WHEN wo.status = 'DELIVERED' THEN wo.supplier_payable ELSE 0 END) AS net_payable,
      MAX(wo.currency) AS currency
    FROM windowed_orders wo
    GROUP BY wo.supplier_id
  ) o ON o.supplier_id = si.supplier_id
  ORDER BY COALESCE(o.net_payable, 0) - COALESCE(pa.paid_out, 0) DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.marketplace_reconciliation(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketplace_reconciliation(timestamptz, timestamptz) TO service_role;


-- Dispute outcomes that can send an order into the refund workflow are also super-admin only.
CREATE OR REPLACE FUNCTION public.resolve_order_dispute(
  p_order_id uuid,
  p_outcome text,
  p_resolution text DEFAULT NULL::text
)
RETURNS marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order marketplace_orders;
  v_target text;
BEGIN
  IF NOT public.is_marketplace_refund_admin() THEN
    RAISE EXCEPTION 'Only a DairiQ super administrator may resolve a dispute'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status <> 'DISPUTED' THEN
    RAISE EXCEPTION 'This order is not under dispute; it is currently %', v_order.status
      USING ERRCODE = '22023';
  END IF;

  v_target := upper(coalesce(p_outcome, ''));

  IF v_target NOT IN ('REFUND', 'UPHOLD', 'CANCEL') THEN
    RAISE EXCEPTION 'A dispute outcome must be REFUND, UPHOLD or CANCEL'
      USING ERRCODE = '22023';
  END IF;

  IF v_target = 'REFUND' THEN
    -- Hand off to the refund queue; the refund itself is issued separately so
    -- the amount and commission reversal are decided in one place.
    UPDATE marketplace_orders SET
      status = 'REFUND_PENDING',
      dispute_resolved_at = now(),
      dispute_resolved_by = auth.uid(),
      dispute_resolution = coalesce(nullif(btrim(coalesce(p_resolution, '')), ''),
                                    'Dispute upheld in the buyer''s favour'),
      updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;
  ELSIF v_target = 'UPHOLD' THEN
    -- The supplier was right. Return the order to delivered so it becomes
    -- settleable again on the next settlement run.
    UPDATE marketplace_orders SET
      status = 'DELIVERED',
      dispute_resolved_at = now(),
      dispute_resolved_by = auth.uid(),
      dispute_resolution = coalesce(nullif(btrim(coalesce(p_resolution, '')), ''),
                                    'Dispute reviewed and dismissed'),
      updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;
  ELSE
    UPDATE marketplace_orders SET
      status = 'CANCELLED',
      cancelled_at = now(),
      cancellation_reason = coalesce(nullif(btrim(coalesce(p_resolution, '')), ''),
                                     'Order cancelled while under dispute'),
      dispute_resolved_at = now(),
      dispute_resolved_by = auth.uid(),
      dispute_resolution = coalesce(nullif(btrim(coalesce(p_resolution, '')), ''),
                                    'Dispute closed and order cancelled'),
      updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;

    PERFORM release_order_stock(p_order_id);
  END IF;

  PERFORM log_marketplace_audit(
    'DISPUTE_RESOLVED', 'marketplace_order', p_order_id, v_order.supplier_id,
    jsonb_build_object('status', 'DISPUTED'),
    jsonb_build_object('status', v_order.status, 'outcome', v_target),
    p_resolution
  );

  RETURN v_order;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.issue_marketplace_refund(uuid,numeric,text) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_reconciliation(timestamptz,timestamptz) TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_order_dispute(uuid,text,text) TO authenticated,service_role;
