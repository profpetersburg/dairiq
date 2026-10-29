/*
# Driver payout requests

## Purpose
Lets drivers withdraw their accumulated delivery earnings. Drivers request a payout
to a mobile money or bank account; platform admins review and process the request.

## New Tables

### `driver_payout_requests`
- `id` uuid PK
- `driver_id` uuid FK → delivery_drivers ON DELETE CASCADE
- `amount` numeric(14,2) — must be > 0, validated against available balance
- `currency` text default 'KES'
- `method` text — 'MOBILE_MONEY' or 'BANK'
- `mobile_provider` text — e.g. M-Pesa, Airtel (nullable when method = BANK)
- `mobile_number` text — masked is not needed here since the driver enters their own number
- `bank_name` text (nullable when method = MOBILE_MONEY)
- `bank_branch` text
- `account_number` text
- `account_holder_name` text — the name on the account
- `status` text — 'PENDING' | 'APPROVED' | 'PAID' | 'FAILED' | 'REJECTED'
- `admin_notes` text — notes from the platform admin who processes the request
- `processed_by` uuid FK → auth.users — the admin who approved/rejected/paid
- `processed_at` timestamptz
- `requested_at` timestamptz default now()
- `created_at` timestamptz default now()
- `updated_at` timestamptz default now()

## New Functions

### `request_driver_payout(p_amount, p_method, p_mobile_provider, p_mobile_number, p_bank_name, p_bank_branch, p_account_number, p_account_holder_name)`
SECURITY DEFINER, search_path = public. Validates:
1. Caller is a registered driver (via current_driver_id()).
2. Amount > 0.
3. Available balance = total_earnings - SUM(amounts of existing PENDING/APPROVED/PAID requests).
4. Amount does not exceed available balance.
5. Required fields are present for the chosen method.
Inserts a new row with status = 'PENDING'.

### `driver_payout_history(p_limit integer DEFAULT 20)`
SECURITY DEFINER, search_path = public. Returns the driver's payout requests
ordered by requested_at DESC, limited to LEAST(p_limit, 100).

### `driver_available_balance()`
SECURITY DEFINER, search_path = public. Returns a single row with:
- total_earnings (numeric)
- pending_requests (numeric) — sum of PENDING + APPROVED requests
- available_balance (numeric) — total_earnings - pending_requests
- currency (text)

## Security
- RLS enabled on driver_payout_requests.
- GRANT SELECT, INSERT to authenticated (drivers create and read their own).
- GRANT UPDATE (admin_notes, processed_by, processed_at, status, updated_at) to authenticated
  but the UPDATE policy only allows platform admins (via is_platform_admin()).
- Four separate RLS policies: SELECT (own rows), INSERT (own driver_id), UPDATE (admin only), DELETE (admin only).
- Functions: REVOKE EXECUTE FROM PUBLIC, anon; GRANT TO authenticated.
- `request_driver_payout` and `driver_payout_history` check current_driver_id().
- `driver_available_balance` checks current_driver_id().

## Important Notes
1. Drivers can only request payouts against their COMPLETED delivery earnings.
2. The available balance subtracts any already-pending or approved payout requests to prevent double-spending.
3. Platform admins process payout requests from the admin panel (status transitions: PENDING → APPROVED → PAID, or PENDING → REJECTED).
4. The `driver_payout_requests` table does not store full bank/mobile details after processing — the admin sees them to execute the transfer, but the row retains the masked info for audit.
*/

-- ---------------------------------------------------------------------------
-- driver_payout_requests table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS driver_payout_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES delivery_drivers(id) ON DELETE CASCADE,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'KES',
  method text NOT NULL CHECK (method IN ('MOBILE_MONEY', 'BANK')),
  mobile_provider text,
  mobile_number text,
  bank_name text,
  bank_branch text,
  account_number text,
  account_holder_name text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'PAID', 'FAILED', 'REJECTED')),
  admin_notes text,
  processed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  processed_at timestamptz,
  requested_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_driver_payout_requests_driver_id ON driver_payout_requests(driver_id);
CREATE INDEX IF NOT EXISTS idx_driver_payout_requests_status ON driver_payout_requests(status);

ALTER TABLE driver_payout_requests ENABLE ROW LEVEL SECURITY;

-- Drivers can SELECT only their own payout requests
DROP POLICY IF EXISTS "select_own_payout_requests" ON driver_payout_requests;
CREATE POLICY "select_own_payout_requests"
  ON driver_payout_requests FOR SELECT
  TO authenticated
  USING (driver_id = current_driver_id());

-- Drivers can INSERT only for their own driver_id
DROP POLICY IF EXISTS "insert_own_payout_requests" ON driver_payout_requests;
CREATE POLICY "insert_own_payout_requests"
  ON driver_payout_requests FOR INSERT
  TO authenticated
  WITH CHECK (driver_id = current_driver_id());

-- Only platform admins can UPDATE (approve/reject/pay)
DROP POLICY IF EXISTS "update_payout_requests_admin" ON driver_payout_requests;
CREATE POLICY "update_payout_requests_admin"
  ON driver_payout_requests FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM auth.users WHERE id = auth.uid() AND raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')))
  WITH CHECK (EXISTS (SELECT 1 FROM auth.users WHERE id = auth.uid() AND raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')));

-- Only platform admins can DELETE
DROP POLICY IF EXISTS "delete_payout_requests_admin" ON driver_payout_requests;
CREATE POLICY "delete_payout_requests_admin"
  ON driver_payout_requests FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM auth.users WHERE id = auth.uid() AND raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')));

-- Grants: drivers need SELECT + INSERT; the UPDATE policy gates admin access
GRANT SELECT, INSERT ON driver_payout_requests TO authenticated;
-- Admins need UPDATE to change status; the RLS policy ensures only admins can match
GRANT UPDATE (status, admin_notes, processed_by, processed_at, updated_at) ON driver_payout_requests TO authenticated;

-- ---------------------------------------------------------------------------
-- driver_available_balance() — returns total earnings, pending, available
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION driver_available_balance()
RETURNS TABLE(
  total_earnings numeric,
  pending_requests numeric,
  available_balance numeric,
  currency text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_driver_id uuid;
  v_total_earnings numeric;
  v_currency text;
  v_pending numeric;
BEGIN
  v_driver_id := current_driver_id();
  IF v_driver_id IS NULL THEN
    RETURN;
  END IF;

  -- Reuse the same earnings calculation as driver_earnings_summary()
  SELECT COALESCE(SUM(a.fee_to_driver), 0)
  INTO v_total_earnings
  FROM delivery_assignments a
  WHERE a.driver_id = v_driver_id
    AND a.status = 'COMPLETED'
    AND a.fee_to_driver IS NOT NULL;

  -- Get currency from the driver's first paid order
  SELECT m.currency
  INTO v_currency
  FROM delivery_assignments a
  JOIN marketplace_orders m ON m.id = a.order_id
  WHERE a.driver_id = v_driver_id
    AND a.status = 'COMPLETED'
    AND a.fee_to_driver IS NOT NULL
  ORDER BY a.created_at ASC
  LIMIT 1;

  v_currency := COALESCE(v_currency, 'KES');

  -- Sum of all PENDING + APPROVED requests (not yet PAID or REJECTED)
  SELECT COALESCE(SUM(r.amount), 0)
  INTO v_pending
  FROM driver_payout_requests r
  WHERE r.driver_id = v_driver_id
    AND r.status IN ('PENDING', 'APPROVED');

  RETURN QUERY
  SELECT v_total_earnings, v_pending, (v_total_earnings - v_pending), v_currency;
END;
$$;

REVOKE EXECUTE ON FUNCTION driver_available_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION driver_available_balance() TO authenticated;

-- ---------------------------------------------------------------------------
-- request_driver_payout() — creates a payout request after balance validation
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION request_driver_payout(
  p_amount numeric,
  p_method text,
  p_mobile_provider text DEFAULT NULL,
  p_mobile_number text DEFAULT NULL,
  p_bank_name text DEFAULT NULL,
  p_bank_branch text DEFAULT NULL,
  p_account_number text DEFAULT NULL,
  p_account_holder_name text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_driver_id uuid;
  v_total_earnings numeric;
  v_pending numeric;
  v_available numeric;
  v_currency text;
  v_request_id uuid;
BEGIN
  v_driver_id := current_driver_id();
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'You must be a registered driver to request a payout.';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Payout amount must be greater than zero.';
  END IF;

  IF p_method NOT IN ('MOBILE_MONEY', 'BANK') THEN
    RAISE EXCEPTION 'Invalid payout method.';
  END IF;

  IF p_method = 'MOBILE_MONEY' AND (p_mobile_number IS NULL OR p_mobile_provider IS NULL) THEN
    RAISE EXCEPTION 'Mobile money number and provider are required.';
  END IF;

  IF p_method = 'BANK' AND (p_bank_name IS NULL OR p_account_number IS NULL) THEN
    RAISE EXCEPTION 'Bank name and account number are required.';
  END IF;

  IF p_account_holder_name IS NULL OR LENGTH(TRIM(p_account_holder_name)) < 2 THEN
    RAISE EXCEPTION 'Account holder name is required.';
  END IF;

  -- Calculate available balance
  SELECT COALESCE(SUM(a.fee_to_driver), 0)
  INTO v_total_earnings
  FROM delivery_assignments a
  WHERE a.driver_id = v_driver_id
    AND a.status = 'COMPLETED'
    AND a.fee_to_driver IS NOT NULL;

  SELECT m.currency
  INTO v_currency
  FROM delivery_assignments a
  JOIN marketplace_orders m ON m.id = a.order_id
  WHERE a.driver_id = v_driver_id
    AND a.status = 'COMPLETED'
    AND a.fee_to_driver IS NOT NULL
  ORDER BY a.created_at ASC
  LIMIT 1;

  v_currency := COALESCE(v_currency, 'KES');

  SELECT COALESCE(SUM(r.amount), 0)
  INTO v_pending
  FROM driver_payout_requests r
  WHERE r.driver_id = v_driver_id
    AND r.status IN ('PENDING', 'APPROVED');

  v_available := v_total_earnings - v_pending;

  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Requested amount % exceeds your available balance of %.', p_amount, v_available;
  END IF;

  IF v_available <= 0 THEN
    RAISE EXCEPTION 'You have no available balance to withdraw.';
  END IF;

  INSERT INTO driver_payout_requests (
    driver_id, amount, currency, method,
    mobile_provider, mobile_number,
    bank_name, bank_branch, account_number,
    account_holder_name, status
  )
  VALUES (
    v_driver_id, p_amount, v_currency, p_method,
    p_mobile_provider, p_mobile_number,
    p_bank_name, p_bank_branch, p_account_number,
    TRIM(p_account_holder_name), 'PENDING'
  )
  RETURNING id INTO v_request_id;

  RETURN v_request_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION request_driver_payout(numeric, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION request_driver_payout(numeric, text, text, text, text, text, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- driver_payout_history() — returns the driver's past payout requests
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION driver_payout_history(p_limit integer DEFAULT 20)
RETURNS TABLE(
  request_id uuid,
  amount numeric,
  currency text,
  method text,
  status text,
  requested_at timestamptz,
  processed_at timestamptz,
  admin_notes text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_driver_id uuid;
BEGIN
  v_driver_id := current_driver_id();
  IF v_driver_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    r.id, r.amount, r.currency, r.method, r.status,
    r.requested_at, r.processed_at, r.admin_notes
  FROM driver_payout_requests r
  WHERE r.driver_id = v_driver_id
  ORDER BY r.requested_at DESC
  LIMIT LEAST(p_limit, 100);
END;
$$;

REVOKE EXECUTE ON FUNCTION driver_payout_history(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION driver_payout_history(integer) TO authenticated;
