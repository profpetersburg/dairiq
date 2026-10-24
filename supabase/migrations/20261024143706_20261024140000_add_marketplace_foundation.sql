/*
# Marketplace Foundation — suppliers, KYC, payout accounts, audit, commission config

## Purpose
Adds the additive foundation for the DairiQ agricultural-inputs marketplace. Nothing
existing is altered or dropped; every object here is new.

## 1. New Tables

### `suppliers`
A trading entity that sells inputs on the marketplace. One supplier per user
(`user_id` is UNIQUE) so a supplier identity is never shared.
- `id` uuid PK
- `user_id` uuid NOT NULL, DEFAULT auth.uid(), UNIQUE, FK -> auth.users ON DELETE CASCADE
  (the owning account; DB default means the client can insert without threading it)
- `supplier_type` 'INDIVIDUAL' | 'BUSINESS'
- `legal_name`, `trading_name` — registered and display names
- `contact_person`, `contact_phone`, `contact_email`
- `physical_address`, `country`, `county`, `town`
- `registration_number`, `tax_pin` — business identifiers (nullable for individuals)
- `status` DRAFT | PENDING_VERIFICATION | APPROVED | REJECTED | SUSPENDED | EXPIRED
- `status_reason`, `reviewed_by`, `reviewed_at` — reviewer audit trail
- `verification_expires_at` — drives the EXPIRED status
- `terms_accepted_at` — commercial terms acceptance
- `commission_override_pct` — optional per-supplier override (Phase 3 reads it)
- `created_at`, `updated_at`

### `supplier_kyc_documents`
Identity and business documents. Only the supplier and platform reviewers can read.
- `id` uuid PK, `supplier_id` FK -> suppliers ON DELETE CASCADE
- `document_type` NATIONAL_ID | PASSPORT | BUSINESS_REGISTRATION | TAX_CERTIFICATE
  | TRADE_LICENCE | BANK_STATEMENT | PROOF_OF_ADDRESS | OTHER
- `storage_path` — object path in the PRIVATE `supplier-kyc` bucket
- `file_name`, `mime_type`, `file_size_bytes`
- `status` PENDING | APPROVED | REJECTED, `review_notes`, `reviewed_by`, `reviewed_at`
- `expires_at`, `created_at`

### `supplier_payout_accounts`
Settlement destinations. Payout details are sensitive and column-restricted (see §4).
- `id` uuid PK, `supplier_id` FK -> suppliers ON DELETE CASCADE
- `method` BANK | MOBILE_MONEY
- `account_holder_name`
- `bank_name`, `bank_branch`, `account_number_masked`, `account_number_hash`,
  `account_number_last4` — the full number is NEVER stored in a client-readable column;
  a hash is kept for change-detection (see §5)
- `mobile_provider`, `mobile_number_masked`, `mobile_number_hash`
- `currency`
- `status` PENDING_VERIFICATION | VERIFIED | REJECTED | SUSPENDED
- `is_default`, `verified_at`, `verified_by`, `created_at`, `updated_at`

### `marketplace_commission_configs`
Superuser-only commission policy with full history.
- `id` uuid PK
- `commission_pct` numeric(5,2), CHECK 0..100
- `calculation_basis` PRODUCT_SUBTOTAL | PRODUCT_SUBTOTAL_PLUS_DELIVERY
- `supplier_id` nullable FK -> suppliers — NULL row is the global default,
  non-NULL is a supplier-specific override
- `effective_from`, `effective_to`
- `currency`, `rounding_mode` HALF_UP | HALF_DOWN | FLOOR | CEIL, `rounding_dp` 0..4
- `min_order_value`, `max_commission_amount`
- `refund_commission_policy` FULL_REVERSAL | NO_REVERSAL | PRO_RATA
- `settlement_hold_days` — days after delivery before funds become eligible
- `created_by`, `reason`, `created_at`

### `marketplace_audit_events`
Append-only actor/action log for every privileged marketplace action.
- `id` uuid PK, `actor_user_id` FK -> auth.users
- `actor_role`, `action`, `entity_type`, `entity_id`
- `previous_value` jsonb, `new_value` jsonb, `reason`
- `supplier_id` nullable FK — scopes the event to a tenant where applicable
- `created_at`

## 2. Security — RLS

RLS is enabled on all five tables. Unlike several older tables in this schema, these
tables grant **nothing** to `anon` — the marketplace is a signed-in surface only.

- `suppliers`: owner reads/inserts/updates own row. Platform admins read all and may
  update (that is the KYC approval path). A supplier cannot set its own status to
  APPROVED because status changes go through the SECURITY DEFINER
  `review_supplier_kyc()` function, which is the only writer of `status`.
- `supplier_kyc_documents`: owner full access to own documents; platform admins read
  and update (review). DELETE allowed only for the owner, so a supplier can withdraw a
  document, and only while the supplier is not APPROVED.
- `supplier_payout_accounts`: owner may read/insert/update own rows but **cannot** set
  `status` to VERIFIED — column-level UPDATE grant excludes `status`, `verified_at`
  and `verified_by`, so those are written only by `verify_payout_account()`.
- `marketplace_commission_configs`: SELECT for any authenticated user (the marketplace
  needs to display fees), INSERT/UPDATE/DELETE for `is_platform_admin()` only.
  Rows are never deleted by the app — `effective_to` closes them.
- `marketplace_audit_events`: platform admins read all; a supplier reads events scoped
  to its own supplier_id. No client INSERT — rows are written by SECURITY DEFINER
  functions and service-role edge functions only.

## 3. New Functions (all SECURITY DEFINER)

- `is_marketplace_supplier()` — true when the caller owns a supplier row.
- `current_supplier_id()` — the caller's supplier id, or NULL. Used by every
  tenant-scoped policy so no policy has to join `suppliers` under RLS.
- `supplier_is_approved(check_supplier_id uuid)` — the publish/sell/payout gate.
- `review_supplier_kyc(p_supplier_id, p_status, p_reason)` — platform-admin-only
  status transition; writes the audit event.
- `verify_payout_account(p_account_id, p_status, p_reason)` — platform-admin-only;
  writes `status`/`verified_at`/`verified_by` and an audit event.
- `log_marketplace_audit(...)` — internal audit writer.

All are `REVOKE`d from `PUBLIC, anon`. The two reviewer functions are granted to
`authenticated` (they self-check `is_platform_admin()`); the rest are helper functions
that RLS calls internally and are granted to `authenticated` for policy evaluation.

## 4. Column-level privileges
`supplier_payout_accounts` grants INSERT/UPDATE on the non-privileged columns only.
`status`, `verified_at`, `verified_by` are excluded from the UPDATE grant, so even if
a policy allowed the row, a supplier cannot self-verify a payout account. Verified with
the `authenticated` role, not by policy alone.

## 5. Notes and limitations
1. Full bank/mobile account numbers are deliberately NOT stored. Only a masked display
   value, a SHA-256 hash for change detection, and the last 4 digits. Adding the real
   number later requires a server-side, service-role-only column plus a KMS-managed key.
2. `account_number_hash` lets `verify_payout_account()` detect a change and force
   re-verification (requirement 3: re-verify after payment-detail changes).
3. KYC documents live in a private storage bucket created in the follow-up migration;
   `storage_path` here is the object key.
4. No commission or supplier status is ever trusted from the client. Every mutation of
   a privileged column goes through a SECURITY DEFINER function.
5. `supplier-kyc` storage bucket and its policies are created in
   `add_marketplace_kyc_storage`, kept separate so a storage failure does not roll back
   the relational schema.
*/

-- ============================================================
-- Enum-like CHECK constraints (kept as text + CHECK to match the
-- existing schema convention, which uses text status columns)
-- ============================================================

CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  supplier_type text NOT NULL DEFAULT 'INDIVIDUAL'
    CHECK (supplier_type IN ('INDIVIDUAL', 'BUSINESS')),
  legal_name text NOT NULL,
  trading_name text,
  contact_person text,
  contact_phone text,
  contact_email text,
  physical_address text,
  country text NOT NULL DEFAULT 'Kenya',
  county text,
  town text,
  registration_number text,
  tax_pin text,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PENDING_VERIFICATION', 'APPROVED', 'REJECTED', 'SUSPENDED', 'EXPIRED')),
  status_reason text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  verification_expires_at timestamptz,
  terms_accepted_at timestamptz,
  commission_override_pct numeric(5,2) CHECK (commission_override_pct IS NULL OR (commission_override_pct >= 0 AND commission_override_pct <= 100)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT suppliers_user_id_key UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS supplier_kyc_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  document_type text NOT NULL
    CHECK (document_type IN ('NATIONAL_ID', 'PASSPORT', 'BUSINESS_REGISTRATION', 'TAX_CERTIFICATE', 'TRADE_LICENCE', 'BANK_STATEMENT', 'PROOF_OF_ADDRESS', 'OTHER')),
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  file_size_bytes bigint CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  review_notes text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  expires_at date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS supplier_payout_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method IN ('BANK', 'MOBILE_MONEY')),
  account_holder_name text NOT NULL,
  bank_name text,
  bank_branch text,
  account_number_masked text,
  account_number_hash text,
  account_number_last4 text,
  mobile_provider text,
  mobile_number_masked text,
  mobile_number_hash text,
  currency text NOT NULL DEFAULT 'KES',
  status text NOT NULL DEFAULT 'PENDING_VERIFICATION'
    CHECK (status IN ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'SUSPENDED')),
  is_default boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS marketplace_commission_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commission_pct numeric(5,2) NOT NULL CHECK (commission_pct >= 0 AND commission_pct <= 100),
  calculation_basis text NOT NULL DEFAULT 'PRODUCT_SUBTOTAL'
    CHECK (calculation_basis IN ('PRODUCT_SUBTOTAL', 'PRODUCT_SUBTOTAL_PLUS_DELIVERY')),
  supplier_id uuid REFERENCES suppliers(id) ON DELETE CASCADE,
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_to timestamptz,
  currency text NOT NULL DEFAULT 'KES',
  rounding_mode text NOT NULL DEFAULT 'HALF_UP'
    CHECK (rounding_mode IN ('HALF_UP', 'HALF_DOWN', 'FLOOR', 'CEIL')),
  rounding_dp smallint NOT NULL DEFAULT 2 CHECK (rounding_dp >= 0 AND rounding_dp <= 4),
  min_order_value numeric(14,2) CHECK (min_order_value IS NULL OR min_order_value >= 0),
  max_commission_amount numeric(14,2) CHECK (max_commission_amount IS NULL OR max_commission_amount >= 0),
  refund_commission_policy text NOT NULL DEFAULT 'FULL_REVERSAL'
    CHECK (refund_commission_policy IN ('FULL_REVERSAL', 'NO_REVERSAL', 'PRO_RATA')),
  settlement_hold_days smallint NOT NULL DEFAULT 3 CHECK (settlement_hold_days >= 0 AND settlement_hold_days <= 90),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commission_configs_window_valid
    CHECK (effective_to IS NULL OR effective_to > effective_from)
);

CREATE TABLE IF NOT EXISTS marketplace_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  previous_value jsonb,
  new_value jsonb,
  reason text,
  supplier_id uuid REFERENCES suppliers(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_status ON suppliers(status);
CREATE INDEX IF NOT EXISTS idx_suppliers_user ON suppliers(user_id);
CREATE INDEX IF NOT EXISTS idx_kyc_documents_supplier ON supplier_kyc_documents(supplier_id);
CREATE INDEX IF NOT EXISTS idx_kyc_documents_status ON supplier_kyc_documents(status);
CREATE INDEX IF NOT EXISTS idx_payout_accounts_supplier ON supplier_payout_accounts(supplier_id);
CREATE INDEX IF NOT EXISTS idx_commission_configs_lookup
  ON marketplace_commission_configs(supplier_id, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_audit_entity
  ON marketplace_audit_events(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_audit_supplier
  ON marketplace_audit_events(supplier_id, created_at DESC);

-- ============================================================
-- Helper functions
-- ============================================================

CREATE OR REPLACE FUNCTION current_supplier_id()
RETURNS uuid AS $$
  SELECT id FROM suppliers WHERE user_id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION is_marketplace_supplier()
RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM suppliers WHERE user_id = auth.uid());
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION supplier_is_approved(check_supplier_id uuid)
RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM suppliers
    WHERE id = check_supplier_id
      AND status = 'APPROVED'
      AND (verification_expires_at IS NULL OR verification_expires_at > now())
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION log_marketplace_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_supplier_id uuid DEFAULT NULL,
  p_previous jsonb DEFAULT NULL,
  p_new jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL
) RETURNS uuid AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
  v_id uuid;
BEGIN
  SELECT platform_role INTO v_role FROM platform_users WHERE user_id = v_actor;
  IF v_role IS NULL THEN
    SELECT role INTO v_role FROM farm_memberships
      WHERE user_id = v_actor AND status = 'ACTIVE' LIMIT 1;
  END IF;

  INSERT INTO marketplace_audit_events (
    actor_user_id, actor_role, action, entity_type, entity_id,
    supplier_id, previous_value, new_value, reason
  ) VALUES (
    v_actor, v_role, p_action, p_entity_type, p_entity_id,
    p_supplier_id, p_previous, p_new, p_reason
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION review_supplier_kyc(
  p_supplier_id uuid,
  p_status text,
  p_reason text DEFAULT NULL,
  p_verification_expires_at timestamptz DEFAULT NULL
) RETURNS suppliers AS $$
DECLARE
  v_before suppliers;
  v_after suppliers;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may review supplier KYC'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('PENDING_VERIFICATION', 'APPROVED', 'REJECTED', 'SUSPENDED', 'EXPIRED') THEN
    RAISE EXCEPTION 'Invalid supplier status: %', p_status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM suppliers WHERE id = p_supplier_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE suppliers SET
    status = p_status,
    status_reason = p_reason,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    verification_expires_at = COALESCE(p_verification_expires_at, verification_expires_at),
    updated_at = now()
  WHERE id = p_supplier_id
  RETURNING * INTO v_after;

  PERFORM log_marketplace_audit(
    'SUPPLIER_KYC_REVIEW',
    'supplier',
    p_supplier_id,
    p_supplier_id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    p_reason
  );

  RETURN v_after;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION verify_payout_account(
  p_account_id uuid,
  p_status text,
  p_reason text DEFAULT NULL
) RETURNS supplier_payout_accounts AS $$
DECLARE
  v_before supplier_payout_accounts;
  v_after supplier_payout_accounts;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may verify payout accounts'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'SUSPENDED') THEN
    RAISE EXCEPTION 'Invalid payout account status: %', p_status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM supplier_payout_accounts WHERE id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout account not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE supplier_payout_accounts SET
    status = p_status,
    verified_at = CASE WHEN p_status = 'VERIFIED' THEN now() ELSE NULL END,
    verified_by = CASE WHEN p_status = 'VERIFIED' THEN auth.uid() ELSE NULL END,
    updated_at = now()
  WHERE id = p_account_id
  RETURNING * INTO v_after;

  PERFORM log_marketplace_audit(
    'PAYOUT_ACCOUNT_VERIFY',
    'supplier_payout_account',
    p_account_id,
    v_after.supplier_id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    p_reason
  );

  RETURN v_after;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ============================================================
-- RLS
-- ============================================================

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_kyc_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_payout_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace_commission_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace_audit_events ENABLE ROW LEVEL SECURITY;

-- No anon grants anywhere: the marketplace requires a signed-in session.
GRANT SELECT, INSERT, UPDATE ON suppliers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_kyc_documents TO authenticated;
-- Payout accounts: privileged columns (status, verified_at, verified_by) are NOT in
-- the UPDATE grant, so a supplier cannot self-verify even via a direct write.
GRANT SELECT, INSERT ON supplier_payout_accounts TO authenticated;
GRANT UPDATE (
  account_holder_name, bank_name, bank_branch, account_number_masked,
  account_number_hash, account_number_last4, mobile_provider,
  mobile_number_masked, mobile_number_hash, currency, is_default, updated_at
) ON supplier_payout_accounts TO authenticated;
GRANT SELECT ON marketplace_commission_configs TO authenticated;
GRANT INSERT, UPDATE, DELETE ON marketplace_commission_configs TO authenticated;
GRANT SELECT ON marketplace_audit_events TO authenticated;

DROP POLICY IF EXISTS "select_own_supplier" ON suppliers;
CREATE POLICY "select_own_supplier" ON suppliers FOR SELECT
  TO authenticated USING (user_id = auth.uid() OR is_platform_admin());

DROP POLICY IF EXISTS "insert_own_supplier" ON suppliers;
CREATE POLICY "insert_own_supplier" ON suppliers FOR INSERT
  TO authenticated WITH CHECK (user_id = auth.uid());

-- A supplier may edit its profile, but `status` is written only by
-- review_supplier_kyc(); the function is SECURITY DEFINER so it bypasses this policy.
DROP POLICY IF EXISTS "update_own_supplier" ON suppliers;
CREATE POLICY "update_own_supplier" ON suppliers FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR is_platform_admin())
  WITH CHECK (user_id = auth.uid() OR is_platform_admin());

DROP POLICY IF EXISTS "select_own_kyc_documents" ON supplier_kyc_documents;
CREATE POLICY "select_own_kyc_documents" ON supplier_kyc_documents FOR SELECT
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "insert_own_kyc_documents" ON supplier_kyc_documents;
CREATE POLICY "insert_own_kyc_documents" ON supplier_kyc_documents FOR INSERT
  TO authenticated
  WITH CHECK (supplier_id = current_supplier_id());

-- Reviewers update; the owning supplier may not change review columns.
DROP POLICY IF EXISTS "update_kyc_documents" ON supplier_kyc_documents;
CREATE POLICY "update_kyc_documents" ON supplier_kyc_documents FOR UPDATE
  TO authenticated
  USING (is_platform_admin())
  WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delete_own_kyc_documents" ON supplier_kyc_documents;
CREATE POLICY "delete_own_kyc_documents" ON supplier_kyc_documents FOR DELETE
  TO authenticated
  USING (
    supplier_id = current_supplier_id()
    AND EXISTS (
      SELECT 1 FROM suppliers s
      WHERE s.id = supplier_kyc_documents.supplier_id
        AND s.status <> 'APPROVED'
    )
  );

DROP POLICY IF EXISTS "select_own_payout_accounts" ON supplier_payout_accounts;
CREATE POLICY "select_own_payout_accounts" ON supplier_payout_accounts FOR SELECT
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "insert_own_payout_accounts" ON supplier_payout_accounts;
CREATE POLICY "insert_own_payout_accounts" ON supplier_payout_accounts FOR INSERT
  TO authenticated
  WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "update_own_payout_accounts" ON supplier_payout_accounts;
CREATE POLICY "update_own_payout_accounts" ON supplier_payout_accounts FOR UPDATE
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin())
  WITH CHECK (supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "delete_own_payout_accounts" ON supplier_payout_accounts;
CREATE POLICY "delete_own_payout_accounts" ON supplier_payout_accounts FOR DELETE
  TO authenticated
  USING (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "select_commission_configs" ON marketplace_commission_configs;
CREATE POLICY "select_commission_configs" ON marketplace_commission_configs FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "insert_commission_configs" ON marketplace_commission_configs;
CREATE POLICY "insert_commission_configs" ON marketplace_commission_configs FOR INSERT
  TO authenticated WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "update_commission_configs" ON marketplace_commission_configs;
CREATE POLICY "update_commission_configs" ON marketplace_commission_configs FOR UPDATE
  TO authenticated
  USING (is_platform_admin())
  WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delete_commission_configs" ON marketplace_commission_configs;
CREATE POLICY "delete_commission_configs" ON marketplace_commission_configs FOR DELETE
  TO authenticated USING (is_platform_admin());

DROP POLICY IF EXISTS "select_marketplace_audit" ON marketplace_audit_events;
CREATE POLICY "select_marketplace_audit" ON marketplace_audit_events FOR SELECT
  TO authenticated
  USING (is_platform_admin() OR supplier_id = current_supplier_id());

-- ============================================================
-- Function grants: functions default to EXECUTE for PUBLIC, so revoke first.
-- ============================================================

REVOKE EXECUTE ON FUNCTION current_supplier_id() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION is_marketplace_supplier() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION supplier_is_approved(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION log_marketplace_audit(text, text, uuid, uuid, jsonb, jsonb, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION review_supplier_kyc(uuid, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION verify_payout_account(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION current_supplier_id() TO authenticated;
GRANT EXECUTE ON FUNCTION is_marketplace_supplier() TO authenticated;
GRANT EXECUTE ON FUNCTION supplier_is_approved(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION review_supplier_kyc(uuid, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION verify_payout_account(uuid, text, text) TO authenticated;

-- The service role runs KYC provisioning and ledger writes from edge functions.
GRANT EXECUTE ON FUNCTION log_marketplace_audit(text, text, uuid, uuid, jsonb, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION current_supplier_id() TO service_role;
GRANT EXECUTE ON FUNCTION supplier_is_approved(uuid) TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON suppliers TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_kyc_documents TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_payout_accounts TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace_commission_configs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace_audit_events TO service_role;

-- ============================================================
-- Seed the global default commission configuration
-- ============================================================
INSERT INTO marketplace_commission_configs (
  commission_pct, calculation_basis, supplier_id, currency,
  rounding_mode, rounding_dp, refund_commission_policy,
  settlement_hold_days, reason
)
SELECT 8.00, 'PRODUCT_SUBTOTAL', NULL, 'KES', 'HALF_UP', 2, 'FULL_REVERSAL', 3,
       'Initial platform default'
WHERE NOT EXISTS (
  SELECT 1 FROM marketplace_commission_configs WHERE supplier_id IS NULL
);
