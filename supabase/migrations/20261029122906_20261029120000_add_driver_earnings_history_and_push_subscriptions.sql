/*
# Driver earnings, delivery history, and push notification subscriptions

## Purpose
This migration adds three things the app currently lacks:
1. A way for drivers to see their total earnings and a delivery history log.
2. A way for the app to store web push notification subscriptions per user.
3. A supplier dashboard stats function so the supplier portal can show
   aggregated earnings without computing them client-side.

## Changes

### 1. New function: `driver_earnings_summary`
Returns a single row with the driver's total earnings (sum of fee_to_driver
on completed assignments), completed count, average rating, rating count,
and the currency. Read-only, scoped to the calling driver via current_driver_id().

### 2. New function: `driver_delivery_history`
Returns the driver's completed, failed, cancelled and declined deliveries
(up to 100 most recent) with order number, supplier name, status, fee,
completed date, and whether proof was recorded. Read-only, scoped to the
calling driver.

### 3. New table: `push_subscriptions`
Stores web push notification subscriptions. Each row links a user to a
Push API endpoint and the P-256 public key + auth secret needed to send
encrypted pushes. A unique constraint on (user_id, endpoint) prevents
duplicate subscriptions when the same browser re-subscribes.

### 4. New function: `supplier_dashboard_stats`
Returns gross sales, commission, net payable, and order counts for a
supplier in a single RPC call. Scoped to the calling supplier via
current_supplier_id().

## Security
- push_subscriptions: RLS enabled, only the owning user can CRUD their
  own subscriptions. Grants to authenticated and service_role.
- All new functions are SECURITY DEFINER with search_path = public,
  with EXECUTE revoked from PUBLIC/anon and granted to authenticated.
*/

-- ---------------------------------------------------------------------------
-- 1. Driver earnings summary
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION driver_earnings_summary()
RETURNS TABLE(
  total_earnings numeric,
  completed_count integer,
  avg_rating numeric,
  rating_count integer,
  currency text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $$
  SELECT
    COALESCE(SUM(a.fee_to_driver), 0) AS total_earnings,
    COUNT(*) FILTER (WHERE a.status = 'COMPLETED')::integer AS completed_count,
    d.rating_avg,
    d.rating_count,
    COALESCE(
      (SELECT o.currency FROM delivery_assignments a2
       JOIN marketplace_orders o ON o.id = a2.order_id
       WHERE a2.driver_id = d.id AND a2.fee_to_driver IS NOT NULL
       LIMIT 1),
      'KES'
    ) AS currency
  FROM delivery_drivers d
  LEFT JOIN delivery_assignments a ON a.driver_id = d.id
    AND a.status = 'COMPLETED'
    AND a.fee_to_driver IS NOT NULL
  WHERE d.id = current_driver_id()
  GROUP BY d.id, d.rating_avg, d.rating_count;
$$;

REVOKE EXECUTE ON FUNCTION driver_earnings_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION driver_earnings_summary() TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Driver delivery history
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION driver_delivery_history(
  p_limit integer DEFAULT 50
)
RETURNS TABLE(
  assignment_id uuid,
  order_id uuid,
  order_number text,
  supplier_name text,
  assignment_status text,
  fee_to_driver numeric,
  currency text,
  delivery_address text,
  has_proof boolean,
  completed_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $$
  SELECT
    a.id,
    o.id,
    o.order_number,
    COALESCE(s.trading_name, s.legal_name),
    a.status,
    a.fee_to_driver,
    o.currency,
    o.delivery_address,
    EXISTS (SELECT 1 FROM delivery_proof p WHERE p.assignment_id = a.id),
    a.completed_at,
    a.created_at
  FROM delivery_assignments a
  JOIN marketplace_orders o ON o.id = a.order_id
  JOIN suppliers s ON s.id = a.supplier_id
  WHERE a.driver_id = current_driver_id()
    AND a.status IN ('COMPLETED', 'FAILED', 'CANCELLED', 'DECLINED')
  ORDER BY a.created_at DESC
  LIMIT LEAST(p_limit, 100);
$$;

REVOKE EXECUTE ON FUNCTION driver_delivery_history(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION driver_delivery_history(integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Push subscriptions table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh_key text NOT NULL,
  auth_secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_endpoint_uq
  ON push_subscriptions (user_id, endpoint);

GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO service_role;

DROP POLICY IF EXISTS "select_own_push_subs" ON push_subscriptions;
CREATE POLICY "select_own_push_subs"
  ON push_subscriptions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_push_subs" ON push_subscriptions;
CREATE POLICY "insert_own_push_subs"
  ON push_subscriptions FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_push_subs" ON push_subscriptions;
CREATE POLICY "update_own_push_subs"
  ON push_subscriptions FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_push_subs" ON push_subscriptions;
CREATE POLICY "delete_own_push_subs"
  ON push_subscriptions FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 4. Supplier dashboard stats
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION supplier_dashboard_stats()
RETURNS TABLE(
  gross_sales numeric,
  commission_paid numeric,
  net_payable numeric,
  total_orders integer,
  pending_orders integer,
  completed_orders integer,
  currency text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $$
  SELECT
    COALESCE(SUM(o.total_amount), 0) AS gross_sales,
    COALESCE(SUM(o.commission_amount), 0) AS commission_paid,
    COALESCE(SUM(o.supplier_payable), 0) AS net_payable,
    COUNT(*)::integer AS total_orders,
    COUNT(*) FILTER (WHERE o.status IN ('PENDING', 'CONFIRMED', 'PACKING'))::integer AS pending_orders,
    COUNT(*) FILTER (WHERE o.status IN ('DELIVERED', 'COMPLETED', 'PAID'))::integer AS completed_orders,
    COALESCE((SELECT o2.currency FROM marketplace_orders o2 WHERE o2.supplier_id = current_supplier_id() LIMIT 1), 'KES') AS currency
  FROM marketplace_orders o
  WHERE o.supplier_id = current_supplier_id();
$$;

REVOKE EXECUTE ON FUNCTION supplier_dashboard_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supplier_dashboard_stats() TO authenticated;
