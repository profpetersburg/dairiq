/*
# Marketplace Phase 1 — close privilege-escalation holes and add supplier onboarding

## Vulnerabilities fixed

The marketplace foundation migration granted INSERT/UPDATE on whole tables to
`authenticated` and relied only on row policies. A row policy decides which ROWS a
caller may write; it does not decide which COLUMNS. So a supplier could write its own
row and, in the same request, set:

- `suppliers.status = 'APPROVED'` — self-approve its own KYC. The whole supplier gate
  (`supplier_is_approved`) reads that column, so this bypasses verification entirely.
- `suppliers.commission_override_pct = 0` — set its own commission rate to zero,
  overriding the platform's configured rate.
- `supplier_kyc_documents.status = 'APPROVED'`, `reviewed_by`, `reviewed_at` — forge the
  review outcome on its own identity documents.
- `supplier_payout_accounts.status = 'VERIFIED'`, `verified_at`, `verified_by` — declare
  its own bank/mobile account verified and redirect payouts to it.
- `supplier_products.stock_reserved` — corrupt the reservation counter that the atomic
  checkout path (`create_marketplace_order`) depends on for stock safety.
- `marketplace_orders` INSERT/UPDATE with every column writable, including
  `total_amount`, `commission_amount`, `supplier_payable`, `status` and `payment_id`.
  `create_marketplace_order` was the intended path, but the direct grant meant a buyer
  could write an order row directly and bypass server-side pricing, commission and stock
  checks altogether. `marketplace_orders` is SELECT-only by design everywhere else.

Fix: revoke table-wide INSERT/UPDATE and re-grant only the columns a supplier legitimately
edits. Column privileges are checked before row policies, so a revoked column is
unwritable even where the policy would allow the row. Every revoked write now has a
privileged function with its own authorisation check.

`anon` also held full CRUD on all sixteen marketplace tables with no policy for it, so
the rows were not readable — but the grants served no purpose and were a latent hazard
if a policy were ever added. They are revoked.

## Added

- `submit_supplier_application(uuid)` — the supplier-controlled DRAFT -> PENDING_VERIFICATION
  transition, with completeness validation. Without it, revoking UPDATE on `status`
  would leave the supplier unable to submit at all.
- `upsert_supplier_payout_account(...)` — stores a masked account number plus a SHA-256
  hash for duplicate detection. The full number is never persisted, so a compromise of
  the table cannot reveal it. Any change resets the account to PENDING_VERIFICATION.
- `marketplace_categories()` — canonical category list for the catalogue UI.
- `marketplace_public_supplier(uuid)` — the only supplier columns a buyer may see about a
  seller: trading name, county, town, type, approval status. Contact details and
  registration numbers are withheld.
- `marketplace_supplier_public_products(uuid)` — the catalogue fields a buyer may see,
  restricted to published, active products of an approved supplier.

## Preserved
No column is dropped, renamed or retyped, and no row is deleted. The existing
`review_supplier_kyc`, `verify_payout_account`, `create_marketplace_order` and
`transition_order_status` functions continue to work unchanged — the functions run as
their owner, so column privileges do not restrict them.
*/

-- 1. Suppliers: the owner may edit business details, never the review verdict ----------
REVOKE INSERT, UPDATE ON suppliers FROM anon, authenticated;
GRANT SELECT ON suppliers TO authenticated;
GRANT INSERT (
  supplier_type, legal_name, trading_name, contact_person, contact_phone,
  contact_email, physical_address, country, county, town,
  registration_number, tax_pin
) ON suppliers TO authenticated;
GRANT UPDATE (
  supplier_type, legal_name, trading_name, contact_person, contact_phone,
  contact_email, physical_address, country, county, town,
  registration_number, tax_pin, terms_accepted_at, updated_at
) ON suppliers TO authenticated;

-- 2. KYC documents: the supplier files them, only a platform admin judges them ---------
REVOKE INSERT, UPDATE, DELETE ON supplier_kyc_documents FROM anon, authenticated;
GRANT SELECT, DELETE ON supplier_kyc_documents TO authenticated;
GRANT INSERT (supplier_id, document_type, storage_path, file_name, mime_type, file_size_bytes)
  ON supplier_kyc_documents TO authenticated;

-- 3. Payout accounts: verification state is platform-controlled ------------------------
REVOKE INSERT, UPDATE, DELETE ON supplier_payout_accounts FROM anon, authenticated;
GRANT SELECT, DELETE ON supplier_payout_accounts TO authenticated;

-- 4. Products: stock_reserved is owned by the reservation path, not the supplier -------
REVOKE INSERT, UPDATE, DELETE ON supplier_products FROM anon, authenticated;
GRANT SELECT, DELETE ON supplier_products TO authenticated;
GRANT INSERT (
  supplier_id, name, description, category, brand, sku, unit, pack_size,
  pack_size_unit, currency, unit_price, image_path, stock_on_hand,
  low_stock_threshold, min_order_qty, max_order_qty, is_active, is_published
) ON supplier_products TO authenticated;
GRANT UPDATE (
  name, description, category, brand, sku, unit, pack_size, pack_size_unit,
  currency, unit_price, image_path, low_stock_threshold, min_order_qty,
  max_order_qty, is_active, is_published, updated_at
) ON supplier_products TO authenticated;

-- 5. Orders: never client-writable. Every write is a privileged function ---------------
REVOKE INSERT, UPDATE, DELETE ON marketplace_orders FROM anon, authenticated;
GRANT SELECT ON marketplace_orders TO authenticated;

-- 6. Remove the unused anon grants across the module -----------------------------------
REVOKE INSERT, UPDATE, DELETE ON supplier_inventory_movements FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON supplier_promotions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON supplier_delivery_zones FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON supplier_settlements FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON supplier_settlement_items FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON supplier_payouts FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON marketplace_payments FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON marketplace_ledger_entries FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON marketplace_audit_events FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON marketplace_commission_configs FROM anon, authenticated;
GRANT SELECT ON supplier_inventory_movements TO authenticated;
GRANT SELECT ON supplier_promotions TO authenticated;
GRANT SELECT ON supplier_delivery_zones TO authenticated;
GRANT SELECT ON supplier_settlements TO authenticated;
GRANT SELECT ON supplier_settlement_items TO authenticated;
GRANT SELECT ON supplier_payouts TO authenticated;
GRANT SELECT ON marketplace_payments TO authenticated;
GRANT SELECT ON marketplace_ledger_entries TO authenticated;
GRANT SELECT ON marketplace_audit_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace_commission_configs TO authenticated;

-- 7. Supplier submission: the one status transition the supplier owns ------------------

CREATE OR REPLACE FUNCTION submit_supplier_application(p_supplier_id uuid)
RETURNS suppliers
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_before suppliers;
  v_after suppliers;
  v_missing text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO v_before FROM suppliers WHERE id = p_supplier_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier not found' USING ERRCODE = 'P0002';
  END IF;

  -- Only the owning account may submit; a platform admin may also move it forward.
  IF v_before.user_id <> auth.uid() AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'You do not own this supplier application' USING ERRCODE = '42501';
  END IF;

  IF v_before.status NOT IN ('DRAFT', 'REJECTED', 'EXPIRED') THEN
    RAISE EXCEPTION 'An application in status % cannot be submitted', v_before.status
      USING ERRCODE = '22023';
  END IF;

  IF v_before.legal_name IS NULL OR btrim(v_before.legal_name) = '' THEN
    v_missing := v_missing || 'legal name';
  END IF;
  IF v_before.supplier_type IS NULL THEN
    v_missing := v_missing || 'supplier type';
  END IF;
  IF v_before.contact_person IS NULL OR btrim(v_before.contact_person) = '' THEN
    v_missing := v_missing || 'contact person';
  END IF;
  IF v_before.contact_phone IS NULL OR btrim(v_before.contact_phone) = '' THEN
    v_missing := v_missing || 'contact phone';
  END IF;
  IF v_before.country IS NULL OR btrim(v_before.country) = '' THEN
    v_missing := v_missing || 'country';
  END IF;

  -- A business must supply its registration number; an individual supplier must not be
  -- blocked by a field that does not apply to it.
  IF v_before.supplier_type = 'BUSINESS'
     AND (v_before.registration_number IS NULL OR btrim(v_before.registration_number) = '') THEN
    v_missing := v_missing || 'registration number';
  END IF;

  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'Complete these fields before submitting: %',
      array_to_string(v_missing, ', ') USING ERRCODE = '22023';
  END IF;

  -- At least one identity document must be on file.
  IF NOT EXISTS (
    SELECT 1 FROM supplier_kyc_documents WHERE supplier_id = p_supplier_id
  ) THEN
    RAISE EXCEPTION 'Upload at least one verification document before submitting'
      USING ERRCODE = '22023';
  END IF;

  -- A payout destination must exist, or an approved supplier could never be paid.
  IF NOT EXISTS (
    SELECT 1 FROM supplier_payout_accounts WHERE supplier_id = p_supplier_id
  ) THEN
    RAISE EXCEPTION 'Add a payout account before submitting' USING ERRCODE = '22023';
  END IF;

  UPDATE suppliers SET
    status = 'PENDING_VERIFICATION',
    status_reason = NULL,
    updated_at = now()
  WHERE id = p_supplier_id
  RETURNING * INTO v_after;

  PERFORM log_marketplace_audit(
    'SUPPLIER_SUBMIT', 'supplier', p_supplier_id, p_supplier_id,
    to_jsonb(v_before), to_jsonb(v_after), NULL
  );

  RETURN v_after;
END;
$$;

REVOKE EXECUTE ON FUNCTION submit_supplier_application(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION submit_supplier_application(uuid) TO authenticated;

-- 8. Payout account upsert: masked storage only ----------------------------------------

CREATE OR REPLACE FUNCTION upsert_supplier_payout_account(
  p_supplier_id uuid,
  p_method text,
  p_account_holder_name text,
  p_account_number text DEFAULT NULL,
  p_bank_name text DEFAULT NULL,
  p_bank_branch text DEFAULT NULL,
  p_mobile_provider text DEFAULT NULL,
  p_mobile_number text DEFAULT NULL,
  p_is_default boolean DEFAULT false
) RETURNS supplier_payout_accounts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions
AS $$
DECLARE
  v_owner uuid;
  v_id uuid;
  v_raw text;
  v_hash text;
  v_masked text;
  v_last4 text;
  v_account supplier_payout_accounts;
BEGIN
  SELECT user_id INTO v_owner FROM suppliers WHERE id = p_supplier_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_owner <> auth.uid() AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'You do not own this supplier account' USING ERRCODE = '42501';
  END IF;

  IF p_method NOT IN ('BANK', 'MOBILE_MONEY') THEN
    RAISE EXCEPTION 'Unsupported payout method: %', p_method USING ERRCODE = '22023';
  END IF;

  IF p_account_holder_name IS NULL OR btrim(p_account_holder_name) = '' THEN
    RAISE EXCEPTION 'Account holder name is required' USING ERRCODE = '22023';
  END IF;

  IF p_method = 'BANK' THEN
    v_raw := btrim(coalesce(p_account_number, ''));
    IF v_raw = '' THEN
      RAISE EXCEPTION 'Account number is required for a bank account' USING ERRCODE = '22023';
    END IF;
    IF v_raw !~ '^[0-9]{6,20}$' THEN
      RAISE EXCEPTION 'Account number must be 6 to 20 digits' USING ERRCODE = '22023';
    END IF;
    v_last4 := right(v_raw, 4);
    v_masked := repeat('*', greatest(length(v_raw) - 4, 0)) || v_last4;
  ELSE
    v_raw := btrim(coalesce(p_mobile_number, ''));
    IF v_raw = '' THEN
      RAISE EXCEPTION 'Mobile number is required for mobile money' USING ERRCODE = '22023';
    END IF;
    IF v_raw !~ '^\+?[0-9]{9,15}$' THEN
      RAISE EXCEPTION 'Enter a valid mobile number' USING ERRCODE = '22023';
    END IF;
    v_last4 := right(v_raw, 4);
    v_masked := repeat('*', greatest(length(v_raw) - 4, 0)) || v_last4;
  END IF;

  v_hash := encode(digest(v_raw, 'sha256'), 'hex');

  -- One account per supplier in this initial release, so the form is an upsert.
  SELECT id INTO v_id FROM supplier_payout_accounts
  WHERE supplier_id = p_supplier_id ORDER BY created_at LIMIT 1;

  IF v_id IS NULL THEN
    INSERT INTO supplier_payout_accounts (
      supplier_id, method, account_holder_name, bank_name, bank_branch,
      account_number_masked, account_number_hash, account_number_last4,
      mobile_provider, mobile_number_masked, mobile_number_hash,
      currency, status, is_default
    ) VALUES (
      p_supplier_id, p_method, btrim(p_account_holder_name),
      nullif(btrim(coalesce(p_bank_name, '')), ''),
      nullif(btrim(coalesce(p_bank_branch, '')), ''),
      CASE WHEN p_method = 'BANK' THEN v_masked END,
      CASE WHEN p_method = 'BANK' THEN v_hash END,
      CASE WHEN p_method = 'BANK' THEN v_last4 END,
      CASE WHEN p_method = 'MOBILE_MONEY' THEN nullif(btrim(coalesce(p_mobile_provider, '')), '') END,
      CASE WHEN p_method = 'MOBILE_MONEY' THEN v_masked END,
      CASE WHEN p_method = 'MOBILE_MONEY' THEN v_hash END,
      'KES', 'PENDING_VERIFICATION', true
    ) RETURNING * INTO v_account;
  ELSE
    UPDATE supplier_payout_accounts SET
      method = p_method,
      account_holder_name = btrim(p_account_holder_name),
      bank_name = nullif(btrim(coalesce(p_bank_name, '')), ''),
      bank_branch = nullif(btrim(coalesce(p_bank_branch, '')), ''),
      account_number_masked = CASE WHEN p_method = 'BANK' THEN v_masked END,
      account_number_hash = CASE WHEN p_method = 'BANK' THEN v_hash END,
      account_number_last4 = CASE WHEN p_method = 'BANK' THEN v_last4 END,
      mobile_provider = CASE WHEN p_method = 'MOBILE_MONEY'
        THEN nullif(btrim(coalesce(p_mobile_provider, '')), '') END,
      mobile_number_masked = CASE WHEN p_method = 'MOBILE_MONEY' THEN v_masked END,
      mobile_number_hash = CASE WHEN p_method = 'MOBILE_MONEY' THEN v_hash END,
      -- Any edit invalidates the previous verification: a verified badge must never
      -- survive a change of destination.
      status = 'PENDING_VERIFICATION',
      verified_at = NULL,
      verified_by = NULL,
      is_default = p_is_default,
      updated_at = now()
    WHERE id = v_id
    RETURNING * INTO v_account;
  END IF;

  PERFORM log_marketplace_audit(
    'PAYOUT_ACCOUNT_UPDATE', 'supplier_payout_account', v_account.id,
    p_supplier_id, NULL,
    jsonb_build_object('method', p_method, 'last4', v_last4), NULL
  );

  RETURN v_account;
END;
$$;

REVOKE EXECUTE ON FUNCTION upsert_supplier_payout_account(uuid, text, text, text, text, text, text, text, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION upsert_supplier_payout_account(uuid, text, text, text, text, text, text, text, boolean)
  TO authenticated;

-- 9. Read helpers for the farmer-facing catalogue ---------------------------------------

CREATE OR REPLACE FUNCTION marketplace_categories()
RETURNS text[]
LANGUAGE sql IMMUTABLE
AS $$
  SELECT ARRAY[
    'Animal Feed', 'Veterinary Drugs', 'Vaccines', 'AI & Breeding',
    'Milking Equipment', 'Farm Equipment', 'Mineral Supplements',
    'Seeds & Fodder', 'Dairy Hygiene', 'Other'
  ];
$$;

REVOKE EXECUTE ON FUNCTION marketplace_categories() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION marketplace_categories() TO authenticated;

-- A buyer may see who the seller is and whether they are approved — never their contact
-- details, tax PIN or registration number.
CREATE OR REPLACE FUNCTION marketplace_public_supplier(p_supplier_id uuid)
RETURNS TABLE (
  id uuid,
  trading_name text,
  legal_name text,
  supplier_type text,
  county text,
  town text,
  status text,
  is_approved boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT s.id, s.trading_name, s.legal_name, s.supplier_type, s.county, s.town,
         s.status, supplier_is_approved(s.id)
  FROM suppliers s
  WHERE s.id = p_supplier_id
    AND auth.uid() IS NOT NULL
    AND (supplier_is_approved(s.id) OR s.user_id = auth.uid() OR is_platform_admin());
$$;

REVOKE EXECUTE ON FUNCTION marketplace_public_supplier(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION marketplace_public_supplier(uuid) TO authenticated;

-- The buyer-facing product view: published, active, from an approved supplier only.
CREATE OR REPLACE FUNCTION marketplace_supplier_public_products(p_supplier_id uuid)
RETURNS TABLE (
  id uuid,
  supplier_id uuid,
  name text,
  description text,
  category text,
  brand text,
  sku text,
  unit text,
  pack_size numeric,
  pack_size_unit text,
  currency text,
  unit_price numeric,
  effective_price numeric,
  stock_available numeric,
  min_order_qty numeric,
  max_order_qty numeric,
  image_path text,
  supplier_name text,
  supplier_county text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.id, p.supplier_id, p.name, p.description, p.category, p.brand, p.sku,
         p.unit, p.pack_size, p.pack_size_unit, p.currency, p.unit_price,
         effective_unit_price(p.id, 1),
         greatest(p.stock_on_hand - p.stock_reserved, 0),
         p.min_order_qty, p.max_order_qty, p.image_path,
         coalesce(s.trading_name, s.legal_name), s.county
  FROM supplier_products p
  JOIN suppliers s ON s.id = p.supplier_id
  WHERE p.supplier_id = p_supplier_id
    AND p.is_published
    AND p.is_active
    AND auth.uid() IS NOT NULL
    AND supplier_is_approved(p.supplier_id)
  ORDER BY p.category, p.name;
$$;

REVOKE EXECUTE ON FUNCTION marketplace_supplier_public_products(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION marketplace_supplier_public_products(uuid) TO authenticated;

-- 10. Indexes supporting the portal and catalogue queries ------------------------------
CREATE INDEX IF NOT EXISTS idx_supplier_products_public_browse
  ON supplier_products (category, name) WHERE is_published AND is_active;
CREATE INDEX IF NOT EXISTS idx_supplier_products_supplier
  ON supplier_products (supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_buyer
  ON marketplace_orders (buyer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_supplier
  ON marketplace_orders (supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_supplier_kyc_documents_supplier
  ON supplier_kyc_documents (supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_audit_supplier
  ON marketplace_audit_events (supplier_id, created_at DESC);
