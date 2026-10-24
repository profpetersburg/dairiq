-- Correction to marketplace_refunds_and_reconciliation.
--
-- I revoked EXECUTE from authenticated, which would have made these functions
-- unreachable from the platform admin screen. Every other platform-only function in this
-- codebase (compute_settlement, verify_payout_account, set_commission_config) is granted
-- to authenticated and authorises the caller inside the function with is_platform_admin().
-- Follow that same shape: the guard, not the grant, is what keeps a supplier out.
REVOKE ALL ON FUNCTION public.issue_marketplace_refund(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_marketplace_refund(uuid, numeric, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.marketplace_reconciliation(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketplace_reconciliation(timestamptz, timestamptz) TO authenticated, service_role;

-- Orders awaiting a refund are the queue the admin screen reads. The existing select
-- policy already scopes marketplace_orders to the buyer, the supplier or a platform
-- administrator, so no new policy is needed here.
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_refund_pending
  ON public.marketplace_orders (created_at DESC)
  WHERE status = 'REFUND_PENDING';
