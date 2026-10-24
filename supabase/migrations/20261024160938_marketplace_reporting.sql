-- Phase 5: marketplace reporting and operational monitoring.
--
-- One function returning the platform-wide operating picture in a single round trip:
-- order funnel, GMV, commission, refunds, delivery performance, supplier health and the
-- notification outbox backlog. Platform administrators only, enforced inside the function
-- so the grant to authenticated is not itself the control.

CREATE OR REPLACE FUNCTION public.marketplace_report(
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_from timestamptz := COALESCE(p_from, now() - interval '30 days');
  v_to timestamptz := COALESCE(p_to, now());
  v_result jsonb;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may view marketplace reporting'
      USING ERRCODE = '42501';
  END IF;

  IF v_to <= v_from THEN
    RAISE EXCEPTION 'The end of the period must be after its start' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
    'period', jsonb_build_object('from', v_from, 'to', v_to),

    -- Order funnel. Counted from orders created in the window, whatever happened to them
    -- afterwards, so the funnel adds up to the number of orders placed.
    'funnel', (
      SELECT jsonb_build_object(
        'placed', COUNT(*),
        'paid', COUNT(*) FILTER (WHERE status <> 'PENDING_PAYMENT' AND status <> 'CANCELLED'),
        'accepted', COUNT(*) FILTER (WHERE accepted_at IS NOT NULL),
        'dispatched', COUNT(*) FILTER (WHERE dispatched_at IS NOT NULL),
        'delivered', COUNT(*) FILTER (WHERE delivered_at IS NOT NULL),
        'cancelled', COUNT(*) FILTER (WHERE status = 'CANCELLED'),
        'refunded', COUNT(*) FILTER (WHERE status = 'REFUNDED'),
        'disputed', COUNT(*) FILTER (WHERE status = 'DISPUTED')
      )
      FROM marketplace_orders
      WHERE created_at >= v_from AND created_at < v_to
    ),

    -- Money. Cancelled and unpaid orders never contributed revenue.
    'money', (
      SELECT jsonb_build_object(
        'gmv', COALESCE(SUM(total_amount) FILTER (
          WHERE status <> 'PENDING_PAYMENT' AND status <> 'CANCELLED'), 0),
        'product_revenue', COALESCE(SUM(subtotal) FILTER (
          WHERE status <> 'PENDING_PAYMENT' AND status <> 'CANCELLED'), 0),
        'discounts_given', COALESCE(SUM(discount_total) FILTER (
          WHERE status <> 'PENDING_PAYMENT' AND status <> 'CANCELLED'), 0),
        'delivery_fees', COALESCE(SUM(delivery_fee) FILTER (
          WHERE status <> 'PENDING_PAYMENT' AND status <> 'CANCELLED'), 0),
        'commission', COALESCE(SUM(commission_amount) FILTER (
          WHERE status <> 'PENDING_PAYMENT' AND status <> 'CANCELLED'), 0),
        'supplier_payable', COALESCE(SUM(supplier_payable) FILTER (
          WHERE status = 'DELIVERED'), 0),
        'refunded', COALESCE(SUM(refund_amount) FILTER (WHERE refunded_at IS NOT NULL), 0),
        'average_order_value', COALESCE(ROUND(AVG(total_amount) FILTER (
          WHERE status <> 'PENDING_PAYMENT' AND status <> 'CANCELLED'), 2), 0),
        'currency', COALESCE(MAX(currency), 'KES')
      )
      FROM marketplace_orders
      WHERE created_at >= v_from AND created_at < v_to
    ),

    -- Delivery performance, measured only on orders that actually reached the customer.
    'delivery', (
      SELECT jsonb_build_object(
        'delivered_count', COUNT(*),
        'average_hours_to_deliver', COALESCE(ROUND(AVG(
          EXTRACT(EPOCH FROM (delivered_at - COALESCE(accepted_at, created_at))) / 3600
        )::numeric, 1), 0),
        'average_hours_supplier_accept', COALESCE(ROUND(AVG(
          EXTRACT(EPOCH FROM (accepted_at - created_at)) / 3600
        )::numeric, 1), 0),
        'on_time_hint', COUNT(*) FILTER (WHERE delivered_at - COALESCE(accepted_at, created_at) <= interval '72 hours')
      )
      FROM marketplace_orders
      WHERE delivered_at IS NOT NULL
        AND delivered_at >= v_from AND delivered_at < v_to
    ),

    -- Supplier health.
    'suppliers', (
      SELECT jsonb_build_object(
        'total', COUNT(*),
        'approved', COUNT(*) FILTER (WHERE status = 'APPROVED'),
        'pending_verification', COUNT(*) FILTER (WHERE status = 'PENDING_VERIFICATION'),
        'suspended', COUNT(*) FILTER (WHERE status = 'SUSPENDED'),
        'expired', COUNT(*) FILTER (WHERE status = 'EXPIRED'),
        'awaiting_payout_account', COUNT(*) FILTER (
          WHERE NOT EXISTS (
            SELECT 1 FROM supplier_payout_accounts a
            WHERE a.supplier_id = suppliers.id AND a.status = 'VERIFIED'
          )
        )
      )
      FROM suppliers
    ),

    'catalogue', (
      SELECT jsonb_build_object(
        'published', COUNT(*) FILTER (WHERE is_published AND is_active),
        'out_of_stock', COUNT(*) FILTER (WHERE is_published AND is_active
          AND greatest(stock_on_hand - stock_reserved, 0) <= 0),
        'low_stock', COUNT(*) FILTER (WHERE is_published AND is_active
          AND low_stock_threshold IS NOT NULL
          AND greatest(stock_on_hand - stock_reserved, 0) > 0
          AND greatest(stock_on_hand - stock_reserved, 0) <= low_stock_threshold)
      )
      FROM supplier_products
    ),

    -- Service health: is anything silently stuck?
    'health', jsonb_build_object(
      'notification_backlog', (
        SELECT COUNT(*) FROM marketplace_notifications WHERE status = 'PENDING'
      ),
      'notification_failed', (
        SELECT COUNT(*) FROM marketplace_notifications WHERE status = 'FAILED'
      ),
      'notification_oldest_pending', (
        SELECT MIN(scheduled_for) FROM marketplace_notifications WHERE status = 'PENDING'
      ),
      'orders_stuck_paid', (
        SELECT COUNT(*) FROM marketplace_orders
        WHERE status = 'PAID' AND created_at < now() - interval '48 hours'
      ),
      'orders_stuck_dispatched', (
        SELECT COUNT(*) FROM marketplace_orders
        WHERE status IN ('DISPATCHED', 'OUT_FOR_DELIVERY') AND dispatched_at < now() - interval '7 days'
      ),
      'refunds_awaiting_decision', (
        SELECT COUNT(*) FROM marketplace_orders WHERE status = 'REFUND_PENDING'
      ),
      'payout_accounts_pending', (
        SELECT COUNT(*) FROM supplier_payout_accounts WHERE status = 'PENDING_VERIFICATION'
      ),
      'unanswered_low_ratings', (
        SELECT COUNT(*) FROM order_ratings
        WHERE NOT is_hidden AND rating <= 3 AND supplier_reply IS NULL
      )
    ),

    -- The busiest suppliers in the window, for a quick read on concentration.
    'top_suppliers', COALESCE((
      SELECT jsonb_agg(t ORDER BY t.orders DESC)
      FROM (
        SELECT
          o.supplier_id,
          COALESCE(s.trading_name, s.legal_name, 'Unknown supplier') AS supplier_name,
          COUNT(*) AS orders,
          COALESCE(SUM(o.total_amount), 0) AS gmv,
          COALESCE(SUM(o.commission_amount), 0) AS commission
        FROM marketplace_orders o
        LEFT JOIN suppliers s ON s.id = o.supplier_id
        WHERE o.created_at >= v_from AND o.created_at < v_to
          AND o.status <> 'PENDING_PAYMENT' AND o.status <> 'CANCELLED'
        GROUP BY o.supplier_id, s.trading_name, s.legal_name
        ORDER BY COUNT(*) DESC
        LIMIT 5
      ) t
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.marketplace_report(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketplace_report(timestamptz, timestamptz) TO authenticated, service_role;
