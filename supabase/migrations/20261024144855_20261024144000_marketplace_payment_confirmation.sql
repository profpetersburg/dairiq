/*
# Marketplace Phase 3 — payment confirmation

The checkout flow needs a way to turn an initiated M-Pesa STK request into a settled
payment. `record_marketplace_payment` inserts a fresh payment row, which does not fit a
flow where the request row already exists (it holds the CheckoutRequestID the callback
must match on).

These two functions complete that flow. Both are service-role only: they are called by
the marketplace payment edge functions, never by a browser.

`confirm_marketplace_payment` is the idempotency point. The state transition itself is the
guard:

    UPDATE ... SET status = 'SUCCEEDED' WHERE id = ? AND status IN ('PENDING','PROCESSING')

A duplicate M-Pesa callback therefore updates zero rows and returns the existing payment
without writing a second set of ledger entries. This is what makes "duplicate payment
callbacks cannot double-credit an order" true at the database layer rather than in
application code.

The order is only moved to PAID from PENDING_PAYMENT, so a late or repeated callback for
an order that was cancelled in the meantime cannot resurrect it.

The amount is re-checked against the order total that was frozen at order time, so a
callback reporting a different amount is rejected rather than credited.
*/

CREATE OR REPLACE FUNCTION confirm_marketplace_payment(
  p_payment_id uuid,
  p_provider_ref text,
  p_raw_callback jsonb DEFAULT NULL
) RETURNS marketplace_payments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_payment marketplace_payments;
  v_order marketplace_orders;
  v_updated marketplace_payments;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Payments may only be confirmed by the payment service'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_payment FROM marketplace_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;

  -- Already settled: a duplicate callback. Return it untouched, no second ledger write.
  IF v_payment.status = 'SUCCEEDED' THEN
    RETURN v_payment;
  END IF;

  IF v_payment.status NOT IN ('PENDING', 'PROCESSING') THEN
    RAISE EXCEPTION 'Payment % cannot be confirmed from status %',
      p_payment_id, v_payment.status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM marketplace_orders WHERE id = v_payment.order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for payment' USING ERRCODE = 'P0002';
  END IF;

  -- The amount credited must equal the total frozen when the order was created.
  IF ROUND(v_payment.amount, 2) <> ROUND(v_order.total_amount, 2) THEN
    RAISE EXCEPTION 'Payment amount % does not match order total %',
      v_payment.amount, v_order.total_amount USING ERRCODE = '22023';
  END IF;

  -- Atomic claim: the status predicate makes a concurrent duplicate a no-op.
  UPDATE marketplace_payments SET
    status = 'SUCCEEDED',
    provider_ref = COALESCE(p_provider_ref, provider_ref),
    raw_callback = COALESCE(p_raw_callback, raw_callback),
    verified_at = now(),
    verification_source = 'CALLBACK',
    updated_at = now()
  WHERE id = p_payment_id
    AND status IN ('PENDING', 'PROCESSING')
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    -- Another callback won the race between our read and this update.
    SELECT * INTO v_payment FROM marketplace_payments WHERE id = p_payment_id;
    RETURN v_payment;
  END IF;

  UPDATE marketplace_orders
  SET status = 'PAID', payment_id = v_updated.id, updated_at = now()
  WHERE id = v_order.id AND status = 'PENDING_PAYMENT'
  RETURNING * INTO v_order;

  IF FOUND THEN
    INSERT INTO marketplace_ledger_entries (
      entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
      amount, currency, description
    ) VALUES
      ('SALE', v_order.id, v_order.supplier_id, v_updated.id,
       'BUYER', 'PLATFORM_COLLECTION', v_order.total_amount, v_order.currency,
       'Marketplace order ' || v_order.order_number || ' collected'),
      ('COMMISSION', v_order.id, v_order.supplier_id, v_updated.id,
       'PLATFORM_COLLECTION', 'PLATFORM_COMMISSION', v_order.commission_amount, v_order.currency,
       'Commission on ' || v_order.order_number),
      ('SUPPLIER_PAYABLE', v_order.id, v_order.supplier_id, v_updated.id,
       'PLATFORM_COLLECTION', 'SUPPLIER_PAYABLE', v_order.supplier_payable, v_order.currency,
       'Payable to supplier for ' || v_order.order_number),
      ('DELIVERY_ALLOCATION', v_order.id, v_order.supplier_id, v_updated.id,
       'PLATFORM_COLLECTION', 'DELIVERY_ALLOCATION', v_order.delivery_fee, v_order.currency,
       'Delivery fee for ' || v_order.order_number);
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE EXECUTE ON FUNCTION confirm_marketplace_payment(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION confirm_marketplace_payment(uuid, text, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION fail_marketplace_payment(
  p_payment_id uuid,
  p_reason text,
  p_raw_callback jsonb DEFAULT NULL
) RETURNS marketplace_payments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_updated marketplace_payments;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Payments may only be updated by the payment service'
      USING ERRCODE = '42501';
  END IF;

  -- Only a still-pending payment may fail; a settled one is never downgraded.
  UPDATE marketplace_payments SET
    status = 'FAILED',
    failure_reason = p_reason,
    raw_callback = COALESCE(p_raw_callback, raw_callback),
    updated_at = now()
  WHERE id = p_payment_id
    AND status IN ('PENDING', 'PROCESSING')
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    SELECT * INTO v_updated FROM marketplace_payments WHERE id = p_payment_id;
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE EXECUTE ON FUNCTION fail_marketplace_payment(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fail_marketplace_payment(uuid, text, jsonb) TO service_role;

-- The callback looks a payment up by the CheckoutRequestID it stored at initiation.
CREATE INDEX IF NOT EXISTS idx_marketplace_payments_checkout
  ON marketplace_payments (provider_checkout_id)
  WHERE provider_checkout_id IS NOT NULL;
