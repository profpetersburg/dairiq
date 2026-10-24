/*
# Harden marketplace server-only functions

## Problem found
Supabase applies default function privileges at CREATE time, which grant EXECUTE to
`anon` and `authenticated`. The marketplace migration revoked EXECUTE from
`PUBLIC, anon` — but not from `authenticated` — so three server-only functions were
left callable by any signed-in user through `/rest/v1/rpc/<name>`:

- `record_marketplace_payment` — a signed-in user could mark their OWN order as PAID
  without paying, and write ledger entries. This is the exact "never trust a
  client-submitted payment status" failure the module must prevent.
- `release_order_stock` — could release reserved stock on any order.
- `log_marketplace_audit` — could forge audit events.

Verified with `pg_proc.proacl` before this fix: all three showed
`authenticated=X/postgres`.

## Fix — two independent layers

1. **Grant layer.** Explicitly `REVOKE EXECUTE ... FROM authenticated` on the three
   server-only functions, leaving only `postgres` (owner) and `service_role`.
   Re-stated in full so it is idempotent and survives a re-run.

2. **Authorisation layer (defence in depth).** `record_marketplace_payment` now refuses
   any caller that presents a user JWT, unless that user is a platform administrator.
   Service-role calls (the payment edge functions) have no `auth.uid()`, so they pass.
   Even if the grant layer regresses in future, the function itself still refuses a
   normal signed-in user.

`log_marketplace_audit` deliberately has no `auth.uid()` guard because it is called
internally by other SECURITY DEFINER functions that run with the user's context. It is
protected purely by the grant layer, and those internal callers run as the function
owner, which keeps EXECUTE.

## Not changed
`review_supplier_kyc`, `verify_payout_account`, `compute_settlement` and
`create_marketplace_order` remain executable by `authenticated` on purpose — each
performs its own `is_platform_admin()` or ownership check in the function body, so the
grant is the entry point and the check is the gate.

## Verification
After applying, `pg_proc.proacl` for the three functions must not contain
`authenticated=`.
*/

-- 1. Grant layer ------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION record_marketplace_payment(uuid, numeric, text, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION release_order_stock(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION log_marketplace_audit(text, text, uuid, uuid, jsonb, jsonb, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION record_marketplace_payment(uuid, numeric, text, text, text, text, text, jsonb)
  TO service_role;
GRANT EXECUTE ON FUNCTION release_order_stock(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION log_marketplace_audit(text, text, uuid, uuid, jsonb, jsonb, text)
  TO service_role;

-- 2. Authorisation layer ----------------------------------------------------

CREATE OR REPLACE FUNCTION record_marketplace_payment(
  p_order_id uuid,
  p_amount numeric,
  p_method text,
  p_provider text,
  p_provider_ref text,
  p_idempotency_key text,
  p_status text DEFAULT 'SUCCEEDED',
  p_raw_callback jsonb DEFAULT NULL
) RETURNS marketplace_payments AS $$
DECLARE
  v_order marketplace_orders;
  v_payment marketplace_payments;
BEGIN
  -- A user JWT must never be able to declare a payment. Only the service role
  -- (no auth.uid()) or a platform administrator may record one.
  IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Payments may only be recorded by the payment service'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Invalid payment status: %', p_status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  -- Amount must match the frozen order total; a partial or inflated payment is rejected.
  IF ROUND(p_amount, 2) <> ROUND(v_order.total_amount, 2) THEN
    RAISE EXCEPTION 'Payment amount % does not match order total %',
      p_amount, v_order.total_amount USING ERRCODE = '22023';
  END IF;

  INSERT INTO marketplace_payments (
    order_id, buyer_user_id, supplier_id, amount, currency, method,
    provider, provider_ref, status, idempotency_key, raw_callback,
    verified_at, verification_source
  ) VALUES (
    p_order_id, v_order.buyer_user_id, v_order.supplier_id, p_amount, v_order.currency,
    p_method, p_provider, p_provider_ref, p_status, p_idempotency_key, p_raw_callback,
    CASE WHEN p_status = 'SUCCEEDED' THEN now() ELSE NULL END,
    'SERVER_QUERY'
  ) RETURNING * INTO v_payment;

  IF p_status = 'SUCCEEDED' THEN
    UPDATE marketplace_orders
    SET status = 'PAID', payment_id = v_payment.id, updated_at = now()
    WHERE id = p_order_id AND status = 'PENDING_PAYMENT'
    RETURNING * INTO v_order;

    IF FOUND THEN
      INSERT INTO marketplace_ledger_entries (
        entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
        amount, currency, description
      ) VALUES
        ('SALE', p_order_id, v_order.supplier_id, v_payment.id,
         'BUYER', 'PLATFORM_COLLECTION', v_order.total_amount, v_order.currency,
         'Marketplace order ' || v_order.order_number || ' collected'),
        ('COMMISSION', p_order_id, v_order.supplier_id, v_payment.id,
         'PLATFORM_COLLECTION', 'PLATFORM_COMMISSION', v_order.commission_amount, v_order.currency,
         'Commission on ' || v_order.order_number),
        ('SUPPLIER_PAYABLE', p_order_id, v_order.supplier_id, v_payment.id,
         'PLATFORM_COLLECTION', 'SUPPLIER_PAYABLE', v_order.supplier_payable, v_order.currency,
         'Payable to supplier for ' || v_order.order_number),
        ('DELIVERY_ALLOCATION', p_order_id, v_order.supplier_id, v_payment.id,
         'PLATFORM_COLLECTION', 'DELIVERY_ALLOCATION', v_order.delivery_fee, v_order.currency,
         'Delivery fee for ' || v_order.order_number);
    END IF;
  END IF;

  RETURN v_payment;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION record_marketplace_payment(uuid, numeric, text, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION record_marketplace_payment(uuid, numeric, text, text, text, text, text, jsonb)
  TO service_role;
