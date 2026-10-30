/*
# Fix payout queues: driver payouts were invisible to admins, and supplier
#   withdrawals were never deducted from the available balance

## Plain-English explanation

Three separate problems made the payouts screens wrong.

1. **The marketplace payouts screen never showed anything.** Every staff-only
   database function that acts on driver payouts checked a role stored on the
   user's login record — a role that does not exist on any account in this
   system. The real list of staff lives in a different table. Because of that,
   the checks always said "not an administrator", so the queue came back empty
   and a decision could never be saved, even for a genuine super admin. This is
   why driver payout requests appeared to vanish.

2. **There was nowhere for a supplier withdrawal to be reviewed.** A supplier
   could ask to withdraw money and a record was created, but no staff-only
   function existed to list those requests or to approve, mark paid, or reject
   them. There was also no screen for it. The supplier request went into the
   system and stopped there.

3. **The amount a supplier could withdraw did not go down after requesting.**
   The available figure counted only one kind of outstanding request and ignored
   the other. A supplier could therefore ask to withdraw the same money twice,
   or several times over.

The rest of this header describes each change precisely.

## What changes

### 1. Staff checks on payout functions now use the real staff table

The following functions previously tested `auth.users.raw_app_meta_data->>'role'`
against the values `PLATFORM_ADMIN` and `PLATFORM_OWNER`. No account in the
system carries that claim (verified: all 13 accounts have no `role` key at all),
so these functions returned nothing or refused every caller:

- `admin_driver_payout_queue()` — now returns the driver payout queue.
- `process_driver_payout(p_request_id, p_status, p_admin_notes)` — now records
  the decision.
- `driver_payout_history(p_limit)` — the driver's own history.

They now use `public.is_platform_admin()`, which reads the real
`public.platform_users` table and is the same check used by every other
marketplace staff function.

### 2. New staff-only supplier payout queue

Two new functions, modelled on the driver equivalents:

- `admin_supplier_payout_queue()` — every supplier withdrawal request with the
  supplier's name, contact details, the destination account (masked), and the
  amount. Staff-only.
- `process_supplier_payout(p_payout_id, p_status, p_admin_notes)` — records a
  decision of APPROVED, PAID, FAILED or REJECTED, writes who decided and when,
  and records the change in the marketplace audit log. Staff-only.

### 3. `supplier_available_balance()` now holds back money already requested

The function now subtracts every withdrawal request that is still open
(`PENDING`, `PROCESSING` or `APPROVED`) from the settled amount, not just some
of them. It also reports, separately, how much has been paid out to date.

## Tables and columns

No table is created, dropped, or altered. No column is added, removed, or
retyped. Existing data is untouched.

The functions read and write these existing tables:
- `driver_payout_requests`, `delivery_drivers` — driver withdrawals.
- `supplier_payouts`, `supplier_payout_accounts`, `suppliers` — supplier
  withdrawals and the destination accounts.
- `supplier_settlements`, `marketplace_orders` — the settled amount a supplier
  is drawing on.
- `platform_users` — the authoritative list of platform staff.
- `platform_admin_audit_log` (via `log_marketplace_audit`) — the audit trail.

## Security changes

- All five functions keep `SECURITY DEFINER` with an explicit `search_path` set
  to `public`, matching their previous definitions.
- The two new functions are staff-only: the caller must satisfy
  `public.is_platform_admin()`. Non-staff callers receive
  `42501 insufficient_privilege`.
- The new functions return a new return shape, so they are dropped before being
  created (a function's return type cannot be changed in place).
- `EXECUTE` is revoked from `anon` on both new functions and granted only to
  `authenticated` and `service_role`, consistent with the existing payout
  functions. A signed-in supplier or driver cannot reach the staff queue.
- No row level security policy is changed. The statement that guards the
  supplier withdrawal history, `select_own_payouts`, requires that the caller
  owns the supplier account or is platform staff, and is left exactly as it is.
- The driver payout request table's policies are also left unchanged. They
  currently test the same non-existent role claim, which means staff can no
  longer read that table directly; this is safe because all staff access goes
  through the functions above, and it is deliberately not touched here.

## Notes

1. `is_platform_admin()` accepts the five platform roles. That is the correct
   level for reviewing payouts, which is an operational task, as opposed to
   the platform pricing and settings writes, which were restricted to super
   admins in an earlier change.
2. The new queue function deliberately does not return the payout account's
   stored secret or raw account number; it returns only the masked value the
   account table already holds, plus the supplier's contact details, so staff
   can reach the supplier to confirm the destination before paying.
3. When a decision of PAID is recorded, the supplier withdrawal is stamped with
   the decision time. No funds move and no payment is sent by this function; it
   records a decision that staff have already executed outside the system,
   which matches how the driver queue already works.
4. This migration is safe to re-run: every function is dropped or replaced
   before use, and no statement depends on prior state.
5. `authenticated` (not `anon`) is the audience for all five functions. An
   anonymous visitor has no role in `platform_users`, so the admin gate also
   refuses them; the grant simply narrows the surface further.
*/

-- ---------------------------------------------------------------------------
-- 1. Driver payout history: staff check corrected
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.driver_payout_history(integer);

CREATE FUNCTION public.driver_payout_history(p_limit integer DEFAULT 20)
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
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver_id uuid;
  v_limit integer;
BEGIN
  v_driver_id := current_driver_id();
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'You must be a registered driver to view payout history.'
      USING ERRCODE = '42501';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);

  RETURN QUERY
  SELECT r.id, r.amount, r.currency, r.method, r.status,
         r.requested_at, r.processed_at, r.admin_notes
  FROM driver_payout_requests r
  WHERE r.driver_id = v_driver_id
  ORDER BY r.requested_at DESC
  LIMIT v_limit;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2. Admin driver payout queue: staff check corrected
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.admin_driver_payout_queue();

CREATE FUNCTION public.admin_driver_payout_queue()
RETURNS TABLE(
  request_id uuid,
  driver_id uuid,
  driver_name text,
  driver_phone text,
  amount numeric,
  currency text,
  method text,
  status text,
  account_holder_name text,
  mobile_provider text,
  mobile_number text,
  bank_name text,
  bank_branch text,
  account_number text,
  requested_at timestamptz,
  processed_at timestamptz,
  admin_notes text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform staff may view the payout queue.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT r.id, r.driver_id, d.full_name, d.phone,
         r.amount, r.currency, r.method, r.status,
         r.account_holder_name, r.mobile_provider, r.mobile_number,
         r.bank_name, r.bank_branch, r.account_number,
         r.requested_at, r.processed_at, r.admin_notes
  FROM driver_payout_requests r
  JOIN delivery_drivers d ON d.id = r.driver_id
  ORDER BY
    CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END,
    r.requested_at DESC;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Process driver payout: staff check corrected
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.process_driver_payout(uuid, text, text);

CREATE FUNCTION public.process_driver_payout(
  p_request_id uuid,
  p_status text,
  p_admin_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_request driver_payout_requests%ROWTYPE;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform staff may process payout requests.'
      USING ERRCODE = '42501';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('APPROVED', 'PAID', 'FAILED', 'REJECTED') THEN
    RAISE EXCEPTION 'Invalid payout status.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_request FROM driver_payout_requests WHERE id = p_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout request not found.' USING ERRCODE = 'P0002';
  END IF;

  -- A request already paid or rejected is final; re-deciding it would allow a
  -- rejected payout to be quietly marked paid later.
  IF v_request.status IN ('PAID', 'REJECTED') THEN
    RAISE EXCEPTION 'This payout request has already been % and cannot be changed.',
      lower(v_request.status) USING ERRCODE = '22023';
  END IF;

  UPDATE driver_payout_requests
  SET status = p_status,
      admin_notes = COALESCE(p_admin_notes, admin_notes),
      processed_by = auth.uid(),
      processed_at = now(),
      updated_at = now()
  WHERE id = p_request_id;

  PERFORM log_marketplace_audit(
    'DRIVER_PAYOUT_' || p_status,
    'driver_payout_request',
    p_request_id,
    v_request.driver_id,
    to_jsonb(v_request),
    jsonb_build_object('status', p_status, 'admin_notes', p_admin_notes),
    NULL
  );

  RETURN p_request_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. New: admin supplier payout queue
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.admin_supplier_payout_queue();

CREATE FUNCTION public.admin_supplier_payout_queue()
RETURNS TABLE(
  payout_id uuid,
  supplier_id uuid,
  supplier_name text,
  supplier_town text,
  supplier_county text,
  supplier_phone text,
  supplier_email text,
  amount numeric,
  currency text,
  method text,
  status text,
  account_holder_name text,
  account_status text,
  bank_name text,
  bank_branch text,
  account_number_masked text,
  mobile_provider text,
  mobile_number_masked text,
  requested_at timestamptz,
  approved_at timestamptz,
  paid_at timestamptz,
  failure_reason text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform staff may view the payout queue.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    sp.id,
    sp.supplier_id,
    COALESCE(NULLIF(s.trading_name, ''), s.legal_name) AS supplier_name,
    s.town,
    s.county,
    s.contact_phone,
    s.contact_email,
    sp.amount,
    sp.currency,
    sp.method,
    sp.status,
    acc.account_holder_name,
    acc.status,
    acc.bank_name,
    acc.bank_branch,
    acc.account_number_masked,
    acc.mobile_provider,
    acc.mobile_number_masked,
    sp.created_at,
    sp.approved_at,
    sp.paid_at,
    sp.failure_reason
  FROM supplier_payouts sp
  JOIN suppliers s ON s.id = sp.supplier_id
  LEFT JOIN supplier_payout_accounts acc ON acc.id = sp.payout_account_id
  ORDER BY
    CASE WHEN sp.status = 'PENDING' THEN 0 WHEN sp.status = 'PROCESSING' THEN 1 ELSE 2 END,
    sp.created_at DESC;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. New: process a supplier payout request
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.process_supplier_payout(uuid, text, text);

CREATE FUNCTION public.process_supplier_payout(
  p_payout_id uuid,
  p_status text,
  p_admin_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_before supplier_payouts%ROWTYPE;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform staff may process payout requests.'
      USING ERRCODE = '42501';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('APPROVED', 'PAID', 'FAILED', 'REJECTED') THEN
    RAISE EXCEPTION 'Invalid payout status.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM supplier_payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout request not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_before.status IN ('PAID', 'FAILED', 'REJECTED', 'REVERSED') THEN
    RAISE EXCEPTION 'This payout request has already been % and cannot be changed.',
      lower(v_before.status) USING ERRCODE = '22023';
  END IF;

  IF v_before.status = 'APPROVED' AND p_status = 'APPROVED' THEN
    RAISE EXCEPTION 'This payout request has already been approved.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE supplier_payouts
  SET status = p_status,
      failure_reason = CASE WHEN p_status IN ('FAILED', 'REJECTED')
                            THEN COALESCE(p_admin_notes, failure_reason)
                            ELSE failure_reason END,
      approved_by = CASE WHEN p_status IN ('APPROVED', 'PAID') THEN auth.uid() ELSE approved_by END,
      approved_at = CASE WHEN p_status IN ('APPROVED', 'PAID')
                         THEN COALESCE(approved_at, now()) ELSE approved_at END,
      paid_at = CASE WHEN p_status = 'PAID' THEN now() ELSE paid_at END,
      updated_at = now()
  WHERE id = p_payout_id;

  PERFORM log_marketplace_audit(
    'SUPPLIER_PAYOUT_' || p_status,
    'supplier_payout',
    p_payout_id,
    v_before.supplier_id,
    to_jsonb(v_before),
    jsonb_build_object('status', p_status, 'admin_notes', p_admin_notes),
    NULL
  );

  RETURN p_payout_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Supplier available balance: open withdrawals now reduce the balance
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.supplier_available_balance();

CREATE FUNCTION public.supplier_available_balance()
RETURNS TABLE(
  available numeric,
  pending numeric,
  disputed numeric,
  settled_total numeric,
  paid_total numeric,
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
requested AS (
  -- Every withdrawal that is not finished holds its money back, so a supplier
  -- cannot request the same balance twice.
  SELECT
    COALESCE(SUM(p.amount) FILTER (WHERE p.status IN ('PENDING', 'PROCESSING', 'APPROVED')), 0) AS in_flight,
    COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'PAID'), 0) AS paid
  FROM supplier_payouts p, me
  WHERE p.supplier_id = me.supplier_id
),
held AS (
  -- Orders that arrived but are under dispute: money neither settled nor lost.
  SELECT COALESCE(SUM(o.supplier_payable), 0) AS amount
  FROM marketplace_orders o, me
  WHERE o.supplier_id = me.supplier_id
    AND o.status = 'DISPUTED'
),
curr AS (
  SELECT COALESCE((SELECT s2.currency FROM supplier_settlements s2
                   WHERE s2.supplier_id = me.supplier_id LIMIT 1), 'KES') AS currency
  FROM me
)
SELECT
  GREATEST(settled.avail - requested.in_flight, 0) AS available,
  requested.in_flight AS pending,
  held.amount AS disputed,
  settled.total AS settled_total,
  requested.paid AS paid_total,
  curr.currency AS currency
FROM settled, requested, held, curr;
$function$;

-- ---------------------------------------------------------------------------
-- 7. Privileges
-- ---------------------------------------------------------------------------

REVOKE EXECUTE ON FUNCTION public.driver_payout_history(integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_driver_payout_queue() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.process_driver_payout(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_supplier_payout_queue() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.process_supplier_payout(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.supplier_available_balance() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.driver_payout_history(integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_driver_payout_queue() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.process_driver_payout(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_supplier_payout_queue() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.process_supplier_payout(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.supplier_available_balance() TO authenticated, service_role;
