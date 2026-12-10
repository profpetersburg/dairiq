-- Fix late external payments, cancelled-order admin refunds, and mixed refund cases.
-- This migration is intentionally additive and safe to retry.

CREATE OR REPLACE FUNCTION public.create_refund_case_for_cancelled_paid_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_external_paid numeric := 0;
  v_wallet_return numeric := 0;
  v_case public.marketplace_refund_cases;
  v_account public.marketplace_wallet_accounts;
  v_email text;
  v_description text;
BEGIN
  IF NEW.status <> 'CANCELLED' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  -- Wallet-funded value is returned independently of the external refund queue.
  -- The immutable transaction key makes retries and pre-existing cases harmless.
  v_wallet_return := LEAST(COALESCE(NEW.wallet_applied_amount, 0), NEW.total_amount);
  IF v_wallet_return > 0 THEN
    INSERT INTO public.marketplace_wallet_accounts(buyer_user_id, currency)
    VALUES (NEW.buyer_user_id, NEW.currency)
    ON CONFLICT (buyer_user_id, currency) DO NOTHING;

    SELECT * INTO v_account
    FROM public.marketplace_wallet_accounts
    WHERE buyer_user_id = NEW.buyer_user_id AND currency = NEW.currency
    FOR UPDATE;

    INSERT INTO public.marketplace_wallet_transactions(
      account_id, buyer_user_id, transaction_type, amount, currency,
      order_id, idempotency_key, description
    )
    VALUES (
      v_account.id, NEW.buyer_user_id, 'CREDIT', v_wallet_return, NEW.currency,
      NEW.id, 'cancel-wallet:' || NEW.id,
      'Return of wallet funds from cancelled marketplace order'
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_external_paid
  FROM public.marketplace_payments
  WHERE order_id = NEW.id AND status = 'SUCCEEDED' AND method <> 'WALLET';

  v_description := CASE
    WHEN length(btrim(COALESCE(NEW.cancellation_reason, ''))) >= 10
      THEN btrim(NEW.cancellation_reason)
    ELSE 'Paid order cancelled; automatic refund review. Reason: ' ||
      COALESCE(NULLIF(NEW.cancellation_reason, ''), 'not supplied')
  END;

  IF v_external_paid > 0 THEN
    -- Expand an existing unresolved partial request to the complete externally-paid
    -- amount. Never overwrite a provider refund already initiated.
    SELECT * INTO v_case
    FROM public.marketplace_refund_cases
    WHERE order_id = NEW.id
      AND status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','FAILED')
      AND provider_reference IS NULL
      AND resolution_method IS NULL
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.marketplace_refund_cases
      SET reason_code = 'SUPPLIER_CANCELLED',
          buyer_description = v_description,
          requested_amount = v_external_paid,
          approved_amount = NULL,
          status = 'REQUESTED',
          admin_decision = NULL,
          admin_decision_reason = NULL,
          decided_by = NULL,
          decided_at = NULL,
          updated_at = now()
      WHERE id = v_case.id
      RETURNING * INTO v_case;

      INSERT INTO public.marketplace_refund_case_events(
        case_id, actor_user_id, actor_role, event_type, from_status, to_status, details
      )
      VALUES (
        v_case.id, NULL, 'SYSTEM', 'CANCELLATION_REFUND_EXPANDED',
        'UNDER_REVIEW', 'REQUESTED',
        jsonb_build_object(
          'external_paid', v_external_paid,
          'wallet_returned', v_wallet_return,
          'source', 'PAID_ORDER_CANCELLATION'
        )
      );
    ELSE
      -- A wallet-only resolution must not suppress a later external payment refund.
      IF NOT EXISTS (
        SELECT 1 FROM public.marketplace_refund_cases
        WHERE order_id = NEW.id
          AND resolution_method = 'ORIGINAL_PAYMENT'
          AND status IN ('PROCESSING','PARTIALLY_REFUNDED','REFUNDED')
      ) THEN
        INSERT INTO public.marketplace_refund_cases(
          order_id, buyer_user_id, supplier_id, reason_code,
          buyer_description, requested_amount, currency
        )
        VALUES (
          NEW.id, NEW.buyer_user_id, NEW.supplier_id, 'SUPPLIER_CANCELLED',
          v_description, v_external_paid, NEW.currency
        )
        RETURNING * INTO v_case;

        INSERT INTO public.marketplace_refund_case_events(
          case_id, actor_user_id, actor_role, event_type, to_status, details
        )
        VALUES (
          v_case.id, NULL, 'SYSTEM', 'AUTO_CASE_CREATED', v_case.status,
          jsonb_build_object(
            'order_number', NEW.order_number,
            'external_payment_refund', v_external_paid,
            'wallet_returned', v_wallet_return,
            'source', 'PAID_ORDER_CANCELLATION'
          )
        );
      END IF;
    END IF;
  ELSIF v_wallet_return > 0 THEN
    -- Only create a wallet-only case if there is no existing cancellation case.
    SELECT * INTO v_case
    FROM public.marketplace_refund_cases
    WHERE order_id = NEW.id
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.marketplace_refund_cases(
        order_id, buyer_user_id, supplier_id, reason_code,
        buyer_description, requested_amount, currency,
        status, resolution_method, approved_amount, wallet_credited_at, processed_at
      )
      VALUES (
        NEW.id, NEW.buyer_user_id, NEW.supplier_id, 'SUPPLIER_CANCELLED',
        v_description, v_wallet_return, NEW.currency,
        'WALLET_CREDITED', 'WALLET', v_wallet_return, now(), now()
      )
      RETURNING * INTO v_case;

      INSERT INTO public.marketplace_refund_case_events(
        case_id, actor_user_id, actor_role, event_type, to_status, details
      )
      VALUES (
        v_case.id, NULL, 'SYSTEM', 'CANCELLATION_WALLET_RETURNED', 'WALLET_CREDITED',
        jsonb_build_object('order_number', NEW.order_number, 'wallet_returned', v_wallet_return)
      );
    END IF;
  END IF;

  IF v_case.id IS NOT NULL THEN
    SELECT email INTO v_email FROM auth.users WHERE id = NEW.buyer_user_id;
    INSERT INTO public.marketplace_notifications(
      event_type, channel, recipient_user_id, recipient_address, subject, body,
      entity_type, entity_id, order_id, supplier_id, dedupe_key
    )
    VALUES (
      'MARKETPLACE_REFUND_CASE_CREATED', 'EMAIL', NEW.buyer_user_id, v_email,
      'Refund update for cancelled order ' || NEW.order_number,
      CASE WHEN v_external_paid > 0 THEN
        'Your cancelled order has been sent to DairiQ for refund review. ' ||
        CASE WHEN v_wallet_return > 0 THEN
          'Your wallet contribution of KSh ' || to_char(v_wallet_return, 'FM999,999,990.00') ||
          ' has already been returned to your wallet. ' ELSE '' END ||
        'The externally paid amount is in the admin refund queue.'
      ELSE
        'Your cancelled order was paid using your DairiQ wallet. KSh ' ||
        to_char(v_wallet_return, 'FM999,999,990.00') ||
        ' has been returned to your marketplace wallet automatically.'
      END,
      'marketplace_refund_case', v_case.id, NEW.id, NEW.supplier_id,
      'refund:' || v_case.id || ':buyer-auto-case'
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_marketplace_payment(
  p_payment_id uuid,
  p_provider_ref text,
  p_raw_callback jsonb DEFAULT NULL
)
RETURNS public.marketplace_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_payment public.marketplace_payments;
  v_order public.marketplace_orders;
  v_updated public.marketplace_payments;
  v_case public.marketplace_refund_cases;
  v_external_paid numeric := 0;
  v_description text;
  v_email text;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Payments may only be confirmed by the payment service' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_payment FROM public.marketplace_payments
  WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002'; END IF;
  IF v_payment.status = 'SUCCEEDED' THEN RETURN v_payment; END IF;
  IF v_payment.status NOT IN ('PENDING','PROCESSING') THEN
    RAISE EXCEPTION 'Payment cannot be confirmed from status %', v_payment.status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM public.marketplace_orders
  WHERE id = v_payment.order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found for payment' USING ERRCODE = 'P0002'; END IF;

  IF round(v_payment.amount, 2) <>
     round(COALESCE(v_order.balance_due_amount,
       v_order.total_amount - COALESCE(v_order.wallet_applied_amount, 0)), 2) THEN
    RAISE EXCEPTION 'Payment amount does not match outstanding order balance' USING ERRCODE = '22023';
  END IF;

  UPDATE public.marketplace_payments
  SET status = 'SUCCEEDED',
      provider_ref = COALESCE(p_provider_ref, provider_ref),
      raw_callback = COALESCE(p_raw_callback, raw_callback),
      verified_at = now(),
      verification_source = 'CALLBACK',
      updated_at = now()
  WHERE id = p_payment_id AND status IN ('PENDING','PROCESSING')
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    SELECT * INTO v_payment FROM public.marketplace_payments WHERE id = p_payment_id;
    RETURN v_payment;
  END IF;

  IF v_order.status = 'CANCELLED' THEN
    -- The money arrived after cancellation. Do not resurrect the order or write a sale;
    -- create/expand the external refund case instead.
    SELECT COALESCE(SUM(amount), 0) INTO v_external_paid
    FROM public.marketplace_payments
    WHERE order_id = v_order.id AND status = 'SUCCEEDED' AND method <> 'WALLET';

    v_description := CASE
      WHEN length(btrim(COALESCE(v_order.cancellation_reason, ''))) >= 10
        THEN btrim(v_order.cancellation_reason)
      ELSE 'Paid order cancelled before payment confirmation; automatic refund review.'
    END;

    SELECT * INTO v_case
    FROM public.marketplace_refund_cases
    WHERE order_id = v_order.id
      AND status IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','APPROVED','FAILED')
      AND provider_reference IS NULL
      AND resolution_method IS NULL
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.marketplace_refund_cases
      SET reason_code = 'SUPPLIER_CANCELLED',
          buyer_description = v_description,
          requested_amount = v_external_paid,
          approved_amount = NULL,
          status = 'REQUESTED',
          admin_decision = NULL,
          admin_decision_reason = NULL,
          decided_by = NULL,
          decided_at = NULL,
          updated_at = now()
      WHERE id = v_case.id
      RETURNING * INTO v_case;
    ELSE
      INSERT INTO public.marketplace_refund_cases(
        order_id, buyer_user_id, supplier_id, reason_code,
        buyer_description, requested_amount, currency
      )
      VALUES (
        v_order.id, v_order.buyer_user_id, v_order.supplier_id,
        'SUPPLIER_CANCELLED', v_description, v_external_paid, v_order.currency
      )
      RETURNING * INTO v_case;
    END IF;

    INSERT INTO public.marketplace_refund_case_events(
      case_id, actor_user_id, actor_role, event_type, to_status, details
    )
    VALUES (
      v_case.id, NULL, 'SYSTEM', 'LATE_PAYMENT_REFUND_CASE_CREATED', v_case.status,
      jsonb_build_object(
        'payment_id', v_updated.id,
        'external_paid', v_external_paid,
        'order_status', 'CANCELLED'
      )
    );

    SELECT email INTO v_email FROM auth.users WHERE id = v_order.buyer_user_id;
    INSERT INTO public.marketplace_notifications(
      event_type, channel, recipient_user_id, recipient_address, subject, body,
      entity_type, entity_id, order_id, supplier_id, dedupe_key
    )
    VALUES (
      'MARKETPLACE_REFUND_CASE_CREATED', 'EMAIL', v_order.buyer_user_id, v_email,
      'Payment received for cancelled order ' || v_order.order_number,
      'A payment was confirmed after this order was cancelled. The externally paid amount has been placed in DairiQ''s refund queue.',
      'marketplace_refund_case', v_case.id, v_order.id, v_order.supplier_id,
      'refund:' || v_case.id || ':late-payment'
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    RETURN v_updated;
  END IF;

  IF v_order.status <> 'PENDING_PAYMENT' THEN
    RAISE EXCEPTION 'Order cannot be settled from status %', v_order.status USING ERRCODE = '22023';
  END IF;

  UPDATE public.marketplace_orders
  SET status = 'PAID', payment_id = v_updated.id, updated_at = now()
  WHERE id = v_order.id AND status = 'PENDING_PAYMENT'
  RETURNING * INTO v_order;

  IF FOUND THEN
    IF COALESCE(v_order.wallet_applied_amount, 0) > 0 THEN
      INSERT INTO public.marketplace_ledger_entries(
        entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
        amount, currency, description
      )
      VALUES (
        'SALE', v_order.id, v_order.supplier_id, NULL, 'BUYER', 'PLATFORM_COLLECTION',
        v_order.wallet_applied_amount, v_order.currency,
        'Wallet contribution to ' || v_order.order_number
      );
    END IF;

    INSERT INTO public.marketplace_ledger_entries(
      entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
      amount, currency, description
    )
    VALUES
      ('SALE', v_order.id, v_order.supplier_id, v_updated.id, 'BUYER', 'PLATFORM_COLLECTION',
       v_updated.amount, v_order.currency, 'External payment for ' || v_order.order_number),
      ('COMMISSION', v_order.id, v_order.supplier_id, v_updated.id, 'PLATFORM_COLLECTION', 'PLATFORM_COMMISSION',
       v_order.commission_amount, v_order.currency, 'Commission on ' || v_order.order_number),
      ('SUPPLIER_PAYABLE', v_order.id, v_order.supplier_id, v_updated.id, 'PLATFORM_COLLECTION', 'SUPPLIER_PAYABLE',
       v_order.supplier_payable, v_order.currency, 'Payable to supplier for ' || v_order.order_number),
      ('DELIVERY_ALLOCATION', v_order.id, v_order.supplier_id, v_updated.id, 'PLATFORM_COLLECTION', 'DELIVERY_ALLOCATION',
       v_order.delivery_fee, v_order.currency, 'Delivery fee for ' || v_order.order_number);
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_marketplace_payment(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_marketplace_payment(uuid, text, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.platform_decide_marketplace_refund_case(
  p_case_id uuid,
  p_decision text,
  p_approved_amount numeric DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS public.marketplace_refund_cases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_case public.marketplace_refund_cases;
  v_order public.marketplace_orders;
  v_old text;
  v_amount numeric;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only DairiQ platform administrators may decide refunds' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_case FROM public.marketplace_refund_cases
  WHERE id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund case not found' USING ERRCODE = 'P0002'; END IF;
  IF v_case.status NOT IN ('REQUESTED','SUPPLIER_RESPONSE_REQUIRED','UNDER_REVIEW','FAILED') THEN
    RAISE EXCEPTION 'Case cannot be decided from status %', v_case.status USING ERRCODE = '22023';
  END IF;
  IF length(btrim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'A decision reason of at least 5 characters is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM public.marketplace_orders
  WHERE id = v_case.order_id FOR UPDATE;

  v_old := v_case.status;
  IF upper(p_decision) = 'APPROVE' THEN
    v_amount := round(COALESCE(p_approved_amount, v_case.requested_amount), 2);
    IF v_amount <= 0 OR v_amount > v_case.requested_amount THEN
      RAISE EXCEPTION 'Approved amount must be positive and no greater than the requested amount' USING ERRCODE = '22023';
    END IF;
    IF v_order.status NOT IN ('CANCELLED','PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY','DELIVERED','DISPUTED','REFUND_PENDING') THEN
      RAISE EXCEPTION 'Order is not eligible for an original-payment refund from status %', v_order.status USING ERRCODE = '22023';
    END IF;

    -- Refund processing expects REFUND_PENDING. Preserve the cancellation state until
    -- the administrator actually approves the refund.
    UPDATE public.marketplace_orders
    SET status = 'REFUND_PENDING', updated_at = now()
    WHERE id = v_order.id AND status IN ('CANCELLED','PAID','ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY','DELIVERED','DISPUTED');

    UPDATE public.marketplace_refund_cases
    SET status = 'APPROVED', approved_amount = v_amount, admin_decision = 'APPROVE',
        admin_decision_reason = btrim(p_reason), decided_by = auth.uid(),
        decided_at = now(), updated_at = now()
    WHERE id = p_case_id RETURNING * INTO v_case;

  ELSIF upper(p_decision) = 'REJECT' THEN
    UPDATE public.marketplace_refund_cases
    SET status = 'REJECTED', admin_decision = 'REJECT',
        admin_decision_reason = btrim(p_reason), decided_by = auth.uid(),
        decided_at = now(), updated_at = now()
    WHERE id = p_case_id RETURNING * INTO v_case;

    UPDATE public.marketplace_orders
    SET status = CASE WHEN status = 'DISPUTED' THEN 'DELIVERED' ELSE status END,
        dispute_resolved_at = now(), dispute_resolved_by = auth.uid(),
        dispute_resolution = btrim(p_reason), updated_at = now()
    WHERE id = v_case.order_id;
  ELSE
    RAISE EXCEPTION 'Decision must be APPROVE or REJECT' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.marketplace_refund_case_events(
    case_id, actor_user_id, actor_role, event_type, from_status, to_status, details
  )
  VALUES (
    p_case_id, auth.uid(), 'PLATFORM_ADMIN', 'ADMIN_DECISION', v_old, v_case.status,
    jsonb_build_object(
      'decision', upper(p_decision),
      'approved_amount', v_case.approved_amount,
      'reason', btrim(p_reason),
      'order_status', v_order.status
    )
  );

  RETURN v_case;
END;
$$;

REVOKE ALL ON FUNCTION public.platform_decide_marketplace_refund_case(uuid, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_decide_marketplace_refund_case(uuid, text, numeric, text) TO authenticated;
