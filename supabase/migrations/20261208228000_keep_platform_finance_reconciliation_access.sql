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
  IF NOT is_platform_admin() THEN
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
GRANT EXECUTE ON FUNCTION public.marketplace_reconciliation(timestamptz,timestamptz) TO authenticated,service_role;
