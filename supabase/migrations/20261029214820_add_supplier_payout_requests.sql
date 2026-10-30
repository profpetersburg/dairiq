/*
# Add supplier payout request functionality

## Problem
Suppliers had no way to request payout of their earnings. The supplier_payouts
table existed but was only used for platform-initiated payouts. Suppliers could
see settlements but couldn't request money.

## Changes
1. Add `request_supplier_payout()` RPC:
   - Supplier calls with an amount and optional payout_account_id
   - Function checks the supplier has enough AVAILABLE settlement balance
   - Creates a supplier_payouts row with status='PENDING' and requested_by=auth.uid()
   - Returns the created payout row
2. Add `supplier_available_balance()` RPC:
   - Returns available (AVAILABLE settlements), pending (PENDING/PROCESSING payouts)
   - So the UI can show available, pending, and total
3. Add SELECT policy on supplier_payouts so suppliers can see their own payouts
4. Grant SELECT on supplier_payouts to authenticated (was missing)

## Security
- request_supplier_payout is SECURITY DEFINER, validates ownership via current_supplier_id()
- Validates amount > 0 and <= available balance minus pending requests
- REVOKE EXECUTE from PUBLIC, anon; GRANT to authenticated
- supplier_available_balance is SECURITY DEFINER, scoped via current_supplier_id()
- RLS on supplier_payouts restricts SELECT to owning supplier or platform admin
*/

-- Add SELECT policy on supplier_payouts for suppliers
DROP POLICY IF EXISTS "select_own_payouts" ON supplier_payouts;
CREATE POLICY "select_own_payouts"
ON supplier_payouts FOR SELECT
TO authenticated
USING (supplier_id = current_supplier_id() OR is_platform_admin());

-- Grant SELECT on supplier_payouts to authenticated
GRANT SELECT ON supplier_payouts TO authenticated;

-- Function to get supplier's available balance
CREATE OR REPLACE FUNCTION supplier_available_balance()
RETURNS TABLE(available numeric, pending numeric, currency text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public
AS $$
  WITH bal AS (
    SELECT COALESCE(SUM(net_payable) FILTER (WHERE status = 'AVAILABLE'), 0) AS avail,
           COALESCE((SELECT currency FROM supplier_settlements WHERE supplier_id = current_supplier_id() LIMIT 1), 'KES') AS curr
    FROM supplier_settlements
    WHERE supplier_id = current_supplier_id()
  ),
  pend AS (
    SELECT COALESCE(SUM(amount) FILTER (WHERE status IN ('PENDING', 'PROCESSING')), 0) AS pend
    FROM supplier_payouts
    WHERE supplier_id = current_supplier_id()
  )
  SELECT bal.avail, pend.pend, bal.curr FROM bal, pend;
$$;

REVOKE EXECUTE ON FUNCTION supplier_available_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION supplier_available_balance() TO authenticated;

-- Function to request a payout
CREATE OR REPLACE FUNCTION request_supplier_payout(p_amount numeric, p_payout_account_id uuid DEFAULT NULL)
RETURNS supplier_payouts
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public
AS $$
DECLARE
  v_supplier_id uuid;
  v_available numeric;
  v_pending numeric;
  v_currency text;
  v_account_id uuid;
  v_method text;
  v_payout supplier_payouts;
BEGIN
  v_supplier_id := current_supplier_id();
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'No supplier profile found' USING ERRCODE = 'P0002';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payout amount must be greater than zero' USING ERRCODE = '22023';
  END IF;

  -- Get available balance from settlements
  SELECT COALESCE(SUM(net_payable) FILTER (WHERE status = 'AVAILABLE'), 0)
  INTO v_available
  FROM supplier_settlements
  WHERE supplier_id = v_supplier_id;

  -- Get pending payout requests
  SELECT COALESCE(SUM(amount) FILTER (WHERE status IN ('PENDING', 'PROCESSING')), 0)
  INTO v_pending
  FROM supplier_payouts
  WHERE supplier_id = v_supplier_id;

  -- Get currency
  SELECT COALESCE((SELECT currency FROM supplier_settlements WHERE supplier_id = v_supplier_id LIMIT 1), 'KES')
  INTO v_currency;

  IF p_amount > (v_available - v_pending) THEN
    RAISE EXCEPTION 'Requested amount exceeds available balance. Available: %, Pending requests: %',
      v_available, v_pending USING ERRCODE = '22023';
  END IF;

  -- Get the payout account
  IF p_payout_account_id IS NOT NULL THEN
    SELECT id, method INTO v_account_id, v_method
    FROM supplier_payout_accounts
    WHERE id = p_payout_account_id AND supplier_id = v_supplier_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payout account not found' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    SELECT id, method INTO v_account_id, v_method
    FROM supplier_payout_accounts
    WHERE supplier_id = v_supplier_id AND is_default = true
    LIMIT 1;
    IF NOT FOUND THEN
      SELECT id, method INTO v_account_id, v_method
      FROM supplier_payout_accounts
      WHERE supplier_id = v_supplier_id
      ORDER BY created_at LIMIT 1;
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No payout account on file. Add a payout account first.' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  INSERT INTO supplier_payouts (
    supplier_id, payout_account_id, amount, currency, method,
    status, requested_by
  ) VALUES (
    v_supplier_id, v_account_id, p_amount, v_currency, v_method,
    'PENDING', auth.uid()
  ) RETURNING * INTO v_payout;

  PERFORM log_marketplace_audit(
    'SUPPLIER_PAYOUT_REQUEST', 'supplier_payout', v_payout.id,
    v_supplier_id, NULL,
    jsonb_build_object('amount', p_amount, 'method', v_method), NULL
  );

  RETURN v_payout;
END;
$$;

REVOKE EXECUTE ON FUNCTION request_supplier_payout(numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION request_supplier_payout(numeric, uuid) TO authenticated;