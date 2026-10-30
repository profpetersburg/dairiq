/*
# Dispute resolution, and an accurate supplier balance

## 1. Why

Buyers could mark a delivered order as disputed, but nothing then happened:
the reason was never recorded, no administrator could see the queue, and the
order sat in DISPUTED forever with the supplier's money neither settled nor
returned. Separately, the supplier "available to withdraw" figure ignored money
already tied up in a pending payout request, so a supplier could appear to have
more to withdraw than they really did.

## 2. New columns on marketplace_orders

- `dispute_reason` (text) - what the buyer said was wrong.
- `disputed_at` (timestamptz) - when the buyer raised it.
- `dispute_resolved_at` (timestamptz) - when an administrator settled it.
- `dispute_resolved_by` (uuid) - which administrator settled it.
- `dispute_resolution` (text) - a short note on the outcome.

No column is dropped, renamed or retyped, so no existing data is affected.

## 3. New function: resolve_order_dispute

Administrators only. Moves a DISPUTED order to one of three outcomes:
- REFUND_PENDING - the buyer was right; the normal refund queue takes over.
- DELIVERED      - the supplier was right; the order goes back to settled.
- CANCELLED      - the order is voided and reserved stock is released.

Every resolution is written to the marketplace audit log.

## 4. Corrected supplier_available_balance

`available` is now what a supplier can actually still withdraw: settled money
that is AVAILABLE, minus any payout request already pending or processing.
`pending` reports that in-flight amount so the portal can show it. A new
`disputed` figure reports the value of this supplier's orders currently under
dispute, so a supplier can see money that is on hold rather than missing.

## 5. Corrected request_supplier_payout

Now uses the same definition of available as the balance function, and refuses a
request that exceeds it. It also refuses when there is no verified payout
account, so a request cannot be created that could never be paid.

## 6. Security

Both functions stay SECURITY DEFINER with a pinned search_path, are revoked from
anon, and granted to authenticated. `resolve_order_dispute` additionally checks
`is_platform_admin()` before doing anything.
*/

-- ---------------------------------------------------------------------------
-- 1. Dispute columns
-- ---------------------------------------------------------------------------

ALTER TABLE marketplace_orders
  ADD COLUMN IF NOT EXISTS dispute_reason text,
  ADD COLUMN IF NOT EXISTS disputed_at timestamptz,
  ADD COLUMN IF NOT EXISTS dispute_resolved_at timestamptz,
  ADD COLUMN IF NOT EXISTS dispute_resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dispute_resolution text;

COMMENT ON COLUMN marketplace_orders.dispute_reason IS
  'What the buyer reported as wrong with the order.';
COMMENT ON COLUMN marketplace_orders.dispute_resolution IS
  'Administrator note describing how the dispute was settled.';

-- ---------------------------------------------------------------------------
-- 2. Record the reason when a buyer raises a dispute
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.transition_order_status(
  p_order_id uuid,
  p_new_status text,
  p_reason text DEFAULT NULL::text
)
RETURNS marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order marketplace_orders;
  v_is_buyer boolean;
  v_is_supplier boolean;
  v_is_admin boolean;
BEGIN
  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_buyer := v_order.buyer_user_id = auth.uid();
  v_is_supplier := v_order.supplier_id = current_supplier_id();
  v_is_admin := is_platform_admin();

  IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN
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
  ELSIF v_order.status = 'DISPATCHED' AND p_new_status IN ('OUT_FOR_DELIVERY', 'CANCELLED', 'REFUND_PENDING') THEN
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
    RAISE EXCEPTION 'Illegal order transition from % to %', v_order.status, p_new_status
      USING ERRCODE = '22023';
  END IF;

  -- A dispute raised by the buyer must carry a reason so the reviewer has
  -- something to work from. Administrators may set DISPUTED without one.
  IF p_new_status = 'DISPUTED' AND v_is_buyer AND NOT v_is_admin
     AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'Tell us what went wrong so we can look into it'
      USING ERRCODE = '22023';
  END IF;

  UPDATE marketplace_orders SET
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
    PERFORM release_order_stock(p_order_id);
  END IF;

  PERFORM log_marketplace_audit(
    'ORDER_STATUS_CHANGED', 'marketplace_order', p_order_id, v_order.supplier_id,
    jsonb_build_object('status', NULL),
    jsonb_build_object('status', p_new_status),
    p_reason
  );

  RETURN v_order;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.transition_order_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_order_status(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Administrator dispute resolution
-- ---------------------------------------------------------------------------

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
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may resolve a dispute'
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

REVOKE EXECUTE ON FUNCTION public.resolve_order_dispute(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_order_dispute(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Supplier available balance, net of pending requests and disputes
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.supplier_available_balance();

CREATE FUNCTION public.supplier_available_balance()
RETURNS TABLE(
  available numeric,
  pending numeric,
  disputed numeric,
  settled_total numeric,
  currency text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH me AS (
    SELECT current_supplier_id() AS supplier_id
  ),
  settled AS (
    SELECT
      COALESCE(SUM(s.net_payable) FILTER (WHERE s.status = 'AVAILABLE'), 0) AS avail,
      COALESCE(SUM(s.net_payable) FILTER (WHERE s.status IN ('AVAILABLE', 'PENDING', 'HELD', 'PAID')), 0) AS total
    FROM supplier_settlements s, me
    WHERE s.supplier_id = me.supplier_id
  ),
  curr AS (
    SELECT COALESCE((SELECT s2.currency FROM supplier_settlements s2
                     WHERE s2.supplier_id = me.supplier_id LIMIT 1), 'KES') AS currency
    FROM me
  ),
  requested AS (
    SELECT COALESCE(SUM(p.amount) FILTER (WHERE p.status IN ('PENDING', 'PROCESSING')), 0) AS in_flight
    FROM supplier_payouts p, me
    WHERE p.supplier_id = me.supplier_id
  ),
  held AS (
    -- Orders that arrived but are under dispute: money neither settled nor lost.
    SELECT COALESCE(SUM(o.supplier_payable), 0) AS amount
    FROM marketplace_orders o, me
    WHERE o.supplier_id = me.supplier_id
      AND o.status = 'DISPUTED'
  )
  SELECT
    GREATEST(settled.avail - requested.in_flight, 0) AS available,
    requested.in_flight AS pending,
    held.amount AS disputed,
    settled.total AS settled_total,
    curr.currency AS currency
  FROM settled, requested, held, curr;
$function$;

REVOKE EXECUTE ON FUNCTION public.supplier_available_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_available_balance() TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Payout requests that respect the same definition of available
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.request_supplier_payout(
  p_amount numeric,
  p_payout_account_id uuid DEFAULT NULL::uuid
)
RETURNS supplier_payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_supplier_id uuid;
  v_available numeric;
  v_pending numeric;
  v_currency text;
  v_account_id uuid;
  v_method text;
  v_account_status text;
  v_payout supplier_payouts;
BEGIN
  v_supplier_id := current_supplier_id();
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'No supplier profile found' USING ERRCODE = 'P0002';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payout amount must be greater than zero' USING ERRCODE = '22023';
  END IF;

  SELECT b.available, b.pending, b.currency
    INTO v_available, v_pending, v_currency
  FROM supplier_available_balance() b;

  IF p_amount > COALESCE(v_available, 0) THEN
    RAISE EXCEPTION 'Requested amount exceeds available balance. Available: %, already requested: %',
      COALESCE(v_available, 0), COALESCE(v_pending, 0)
      USING ERRCODE = '22023';
  END IF;

  IF p_payout_account_id IS NOT NULL THEN
    SELECT id, method, status INTO v_account_id, v_method, v_account_status
    FROM supplier_payout_accounts
    WHERE id = p_payout_account_id AND supplier_id = v_supplier_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payout account not found' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    SELECT id, method, status INTO v_account_id, v_method, v_account_status
    FROM supplier_payout_accounts
    WHERE supplier_id = v_supplier_id AND is_default = true
    LIMIT 1;
    IF NOT FOUND THEN
      SELECT id, method, status INTO v_account_id, v_method, v_account_status
      FROM supplier_payout_accounts
      WHERE supplier_id = v_supplier_id
      ORDER BY created_at LIMIT 1;
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No payout account on file. Add a payout account first.'
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  -- A request against an unverified account could never be paid, so it is
  -- refused up front rather than left sitting in the queue.
  IF v_account_status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'Your payout account must be verified before you can request a payout'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO supplier_payouts (
    supplier_id, payout_account_id, amount, currency, method, status, requested_by
  ) VALUES (
    v_supplier_id, v_account_id, p_amount, COALESCE(v_currency, 'KES'), v_method,
    'PENDING', auth.uid()
  ) RETURNING * INTO v_payout;

  PERFORM log_marketplace_audit(
    'SUPPLIER_PAYOUT_REQUEST', 'supplier_payout', v_payout.id,
    v_supplier_id, NULL,
    jsonb_build_object('amount', p_amount, 'method', v_method), NULL
  );

  RETURN v_payout;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.request_supplier_payout(numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_supplier_payout(numeric, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Settlement excludes anything under dispute
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.compute_settlement(
  p_supplier_id uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
)
RETURNS supplier_settlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hold integer;
  v_settlement supplier_settlements;
  v_order record;
  v_gross numeric := 0;
  v_commission numeric := 0;
  v_refund numeric := 0;
  v_net numeric := 0;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may compute settlements'
      USING ERRCODE = '42501';
  END IF;

  IF NOT supplier_is_approved(p_supplier_id) THEN
    RAISE EXCEPTION 'Supplier is not approved for settlement' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(settlement_hold_days, 3) INTO v_hold
  FROM marketplace_commission_configs
  WHERE supplier_id = p_supplier_id
    AND effective_from <= now() AND (effective_to IS NULL OR effective_to > now())
  ORDER BY effective_from DESC LIMIT 1;

  IF v_hold IS NULL THEN
    SELECT COALESCE(settlement_hold_days, 3) INTO v_hold
    FROM marketplace_commission_configs
    WHERE supplier_id IS NULL
      AND effective_from <= now() AND (effective_to IS NULL OR effective_to > now())
    ORDER BY effective_from DESC LIMIT 1;
  END IF;
  v_hold := COALESCE(v_hold, 3);

  INSERT INTO supplier_settlements (supplier_id, period_start, period_end, status, created_by)
  VALUES (p_supplier_id, p_period_start, p_period_end, 'PENDING', auth.uid())
  RETURNING * INTO v_settlement;

  -- Only orders that are delivered and out of their hold window are settled.
  -- A DISPUTED order is deliberately not DELIVERED, so it is excluded until an
  -- administrator resolves it one way or the other.
  FOR v_order IN
    SELECT o.* FROM marketplace_orders o
    JOIN marketplace_payments p ON p.id = o.payment_id AND p.status = 'SUCCEEDED'
    WHERE o.supplier_id = p_supplier_id
      AND o.status = 'DELIVERED'
      AND o.delivered_at IS NOT NULL
      AND o.delivered_at >= p_period_start
      AND o.delivered_at < p_period_end
      AND o.delivered_at + make_interval(days => v_hold) <= now()
      AND NOT EXISTS (
        SELECT 1 FROM supplier_settlement_items si WHERE si.order_id = o.id
      )
    ORDER BY o.delivered_at
  LOOP
    INSERT INTO supplier_settlement_items (
      settlement_id, order_id, supplier_payable, commission_amount, refund_amount
    ) VALUES (
      v_settlement.id, v_order.id, v_order.supplier_payable, v_order.commission_amount, 0
    );

    v_gross := v_gross + v_order.subtotal;
    v_commission := v_commission + v_order.commission_amount;
    v_net := v_net + v_order.supplier_payable;
  END LOOP;

  UPDATE supplier_settlements SET
    gross_sales = v_gross,
    commission_total = v_commission,
    refund_total = v_refund,
    net_payable = v_net,
    status = CASE WHEN v_net > 0 THEN 'AVAILABLE' ELSE 'PENDING' END,
    updated_at = now()
  WHERE id = v_settlement.id
  RETURNING * INTO v_settlement;

  PERFORM log_marketplace_audit(
    'SETTLEMENT_COMPUTED', 'supplier_settlement', v_settlement.id, p_supplier_id,
    NULL,
    jsonb_build_object('net_payable', v_net, 'orders', v_net > 0),
    NULL
  );

  RETURN v_settlement;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.compute_settlement(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_settlement(uuid, timestamptz, timestamptz) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Index for the administrator dispute queue
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_marketplace_orders_disputed
  ON marketplace_orders (disputed_at DESC)
  WHERE status = 'DISPUTED';
