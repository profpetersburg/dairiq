/*
# Marketplace Phase 4 — privileged functions the narrowed column grants now require

Narrowing `suppliers`, `supplier_kyc_documents` and `supplier_payout_accounts` to
user-editable columns closed the self-approval and self-commission holes, but it also
removed the platform administrator's ability to write the review columns through the data
API. A fix that leaves the reviewer unable to do their job is not a fix, so each write
that was revoked gets a privileged function with its own authorisation check.

- `decide_kyc_document(uuid, text, text)` — an administrator approves or rejects a single
  document. The supplier cannot call it on its own documents.
- `update_supplier_terms(uuid, numeric, timestamptz)` — an administrator sets or clears a
  supplier's commission override and verification expiry. The supplier can never call it,
  and the change is audited with its previous value.
- `set_commission_config(...)` — writes a new commission configuration and records the
  previous active configuration in the audit trail, so the history shows what changed and
  who changed it. Only one default configuration is active at a time: the previous one is
  closed off by setting `effective_to`, rather than overwritten, so past orders that
  reference it remain explainable.
- `review_payout_account(...)` is not duplicated — `verify_payout_account` already exists,
  is platform-gated, and is reused by the UI.

Every function is SECURITY DEFINER, sets search_path, is revoked from PUBLIC and anon, and
granted only to authenticated. Each re-checks `is_platform_admin()` internally rather than
trusting the caller's session alone.
*/

CREATE OR REPLACE FUNCTION decide_kyc_document(
  p_document_id uuid,
  p_status text,
  p_notes text DEFAULT NULL
) RETURNS supplier_kyc_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_before supplier_kyc_documents;
  v_after supplier_kyc_documents;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may review verification documents'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'A document decision must be APPROVED or REJECTED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM supplier_kyc_documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE supplier_kyc_documents SET
    status = p_status,
    review_notes = p_notes,
    reviewed_by = auth.uid(),
    reviewed_at = now()
  WHERE id = p_document_id
  RETURNING * INTO v_after;

  PERFORM log_marketplace_audit(
    'KYC_DOCUMENT_REVIEW', 'supplier_kyc_document', p_document_id,
    v_after.supplier_id,
    jsonb_build_object('status', v_before.status),
    jsonb_build_object('status', v_after.status),
    p_notes
  );

  RETURN v_after;
END;
$$;

REVOKE EXECUTE ON FUNCTION decide_kyc_document(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION decide_kyc_document(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION update_supplier_terms(
  p_supplier_id uuid,
  p_commission_override_pct numeric DEFAULT NULL,
  p_verification_expires_at timestamptz DEFAULT NULL
) RETURNS suppliers
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_before suppliers;
  v_after suppliers;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may change supplier commercial terms'
      USING ERRCODE = '42501';
  END IF;

  -- NULL clears the override and returns the supplier to the platform default.
  IF p_commission_override_pct IS NOT NULL
     AND (p_commission_override_pct < 0 OR p_commission_override_pct > 100) THEN
    RAISE EXCEPTION 'Commission override must be between 0 and 100' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM suppliers WHERE id = p_supplier_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE suppliers SET
    commission_override_pct = p_commission_override_pct,
    verification_expires_at = p_verification_expires_at,
    updated_at = now()
  WHERE id = p_supplier_id
  RETURNING * INTO v_after;

  PERFORM log_marketplace_audit(
    'SUPPLIER_TERMS_UPDATED', 'supplier', p_supplier_id, p_supplier_id,
    jsonb_build_object(
      'commission_override_pct', v_before.commission_override_pct,
      'verification_expires_at', v_before.verification_expires_at
    ),
    jsonb_build_object(
      'commission_override_pct', v_after.commission_override_pct,
      'verification_expires_at', v_after.verification_expires_at
    ),
    NULL
  );

  RETURN v_after;
END;
$$;

REVOKE EXECUTE ON FUNCTION update_supplier_terms(uuid, numeric, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION update_supplier_terms(uuid, numeric, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION set_commission_config(
  p_commission_pct numeric,
  p_calculation_basis text DEFAULT 'PRODUCT_SUBTOTAL',
  p_currency text DEFAULT 'KES',
  p_rounding_mode text DEFAULT 'HALF_UP',
  p_rounding_dp smallint DEFAULT 2,
  p_min_order_value numeric DEFAULT NULL,
  p_max_commission_amount numeric DEFAULT NULL,
  p_refund_commission_policy text DEFAULT 'FULL_REVERSAL',
  p_settlement_hold_days smallint DEFAULT 3,
  p_reason text DEFAULT NULL,
  p_effective_from timestamptz DEFAULT NULL
) RETURNS marketplace_commission_configs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_previous marketplace_commission_configs;
  v_new marketplace_commission_configs;
  v_start timestamptz := COALESCE(p_effective_from, now());
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may change commission settings'
      USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required so the change is auditable' USING ERRCODE = '22023';
  END IF;

  IF p_commission_pct IS NULL OR p_commission_pct < 0 OR p_commission_pct > 100 THEN
    RAISE EXCEPTION 'Commission must be between 0 and 100' USING ERRCODE = '22023';
  END IF;

  IF p_calculation_basis NOT IN ('PRODUCT_SUBTOTAL', 'PRODUCT_SUBTOTAL_PLUS_DELIVERY') THEN
    RAISE EXCEPTION 'Invalid calculation basis: %', p_calculation_basis USING ERRCODE = '22023';
  END IF;

  IF p_rounding_mode NOT IN ('HALF_UP', 'HALF_DOWN', 'FLOOR', 'CEIL') THEN
    RAISE EXCEPTION 'Invalid rounding mode: %', p_rounding_mode USING ERRCODE = '22023';
  END IF;

  IF p_rounding_dp < 0 OR p_rounding_dp > 4 THEN
    RAISE EXCEPTION 'Rounding must be between 0 and 4 decimal places' USING ERRCODE = '22023';
  END IF;

  IF p_refund_commission_policy NOT IN ('FULL_REVERSAL', 'NO_REVERSAL', 'PRO_RATA') THEN
    RAISE EXCEPTION 'Invalid refund policy: %', p_refund_commission_policy USING ERRCODE = '22023';
  END IF;

  IF p_settlement_hold_days < 0 OR p_settlement_hold_days > 90 THEN
    RAISE EXCEPTION 'Settlement hold must be between 0 and 90 days' USING ERRCODE = '22023';
  END IF;

  -- Find the currently open default configuration so it can be closed rather than edited.
  SELECT * INTO v_previous FROM marketplace_commission_configs
  WHERE supplier_id IS NULL AND effective_to IS NULL
  ORDER BY effective_from DESC LIMIT 1;

  IF FOUND THEN
    -- Never rewrite history: close the old window one instant before the new one opens.
    UPDATE marketplace_commission_configs
    SET effective_to = v_start
    WHERE id = v_previous.id
      AND (effective_to IS NULL OR effective_to > v_start);
  END IF;

  INSERT INTO marketplace_commission_configs (
    commission_pct, calculation_basis, supplier_id, effective_from, currency,
    rounding_mode, rounding_dp, min_order_value, max_commission_amount,
    refund_commission_policy, settlement_hold_days, created_by, reason
  ) VALUES (
    p_commission_pct, p_calculation_basis, NULL, v_start, p_currency,
    p_rounding_mode, p_rounding_dp, p_min_order_value, p_max_commission_amount,
    p_refund_commission_policy, p_settlement_hold_days, auth.uid(), p_reason
  ) RETURNING * INTO v_new;

  PERFORM log_marketplace_audit(
    'COMMISSION_CONFIG_CHANGED', 'marketplace_commission_config', v_new.id, NULL,
    CASE WHEN v_previous.id IS NULL THEN NULL ELSE to_jsonb(v_previous) END,
    to_jsonb(v_new),
    p_reason
  );

  RETURN v_new;
END;
$$;

REVOKE EXECUTE ON FUNCTION set_commission_config(numeric, text, text, text, smallint, numeric, numeric, text, smallint, text, timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_commission_config(numeric, text, text, text, smallint, numeric, numeric, text, smallint, text, timestamptz)
  TO authenticated;
