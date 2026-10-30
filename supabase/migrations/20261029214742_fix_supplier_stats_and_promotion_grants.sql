/*
# Fix supplier dashboard stats and restore promotion write grants

## Problem 1: supplier_dashboard_stats() sums cancelled orders
The function had no exclusion for CANCELLED or PENDING_PAYMENT orders,
so gross_sales, commission_paid, and net_payable were inflated.
It also used non-existent status values ('PENDING','CONFIRMED','PACKING')
for pending_orders count, and ('DELIVERED','COMPLETED','PAID') for
completed_orders — only DELIVERED is the real terminal status.

## Problem 2: supplier_promotions lost write grants
The phase-1 security migration revoked INSERT/UPDATE/DELETE from
authenticated on supplier_promotions, but no SECURITY DEFINER function
was created to replace direct writes. The frontend uses direct
.insert()/.update()/.delete() calls, so all promotion management
silently failed with 42501 permission denied.

## Changes
1. Recreate supplier_dashboard_stats() with correct status filters:
   - Exclude CANCELLED and PENDING_PAYMENT from all money sums
   - Fix pending_orders to count real active statuses
   - Fix completed_orders to count only DELIVERED
2. Restore INSERT, UPDATE, DELETE grants on supplier_promotions to authenticated
   (RLS policies already enforce supplier_id = current_supplier_id())

## Security
- The stats function is SECURITY DEFINER, scoped via current_supplier_id()
- The promotion grants are safe because RLS policies enforce ownership
*/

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
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public
AS $$
  SELECT
    COALESCE(SUM(o.total_amount) FILTER (WHERE o.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')), 0) AS gross_sales,
    COALESCE(SUM(o.commission_amount) FILTER (WHERE o.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')), 0) AS commission_paid,
    COALESCE(SUM(o.supplier_payable) FILTER (WHERE o.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')), 0) AS net_payable,
    COUNT(*)::integer AS total_orders,
    COUNT(*) FILTER (WHERE o.status IN ('PENDING_PAYMENT','PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY'))::integer AS pending_orders,
    COUNT(*) FILTER (WHERE o.status = 'DELIVERED')::integer AS completed_orders,
    COALESCE((SELECT o2.currency FROM marketplace_orders o2
              WHERE o2.supplier_id = current_supplier_id() LIMIT 1), 'KES') AS currency
  FROM marketplace_orders o
  WHERE o.supplier_id = current_supplier_id();
$$;

REVOKE EXECUTE ON FUNCTION supplier_dashboard_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supplier_dashboard_stats() TO authenticated;

GRANT INSERT, UPDATE, DELETE ON supplier_promotions TO authenticated;