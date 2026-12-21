-- Server-confirmed payment switch recovery; no existing rows are cleared.
CREATE OR REPLACE FUNCTION public.activate_paystack_subscription(p_org_id uuid, p_plan_id uuid, p_billing_cycle text, p_payment_id uuid, p_paystack_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_sub public.org_subscriptions%ROWTYPE;
  v_new_renews_at timestamptz;
  v_cycle_interval interval;
  v_cycle text;
  v_was_restricted boolean := false;
  v_org_owner_id uuid;
  v_rows integer;
BEGIN
  v_cycle := lower(coalesce(nullif(trim(p_billing_cycle), ''), 'monthly'));
  IF v_cycle NOT IN ('monthly', 'annual') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid billing cycle.');
  END IF;
  IF p_org_id IS NULL OR p_plan_id IS NULL OR p_payment_id IS NULL
     OR nullif(trim(p_paystack_reference), '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Missing payment verification details.');
  END IF;

  PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Payment record not found.');
  END IF;

  -- A replay of the same completed payment must never extend access again.
  IF v_payment.status = 'COMPLETED' THEN
    IF v_payment.provider = 'paystack'
       AND v_payment.paystack_reference = p_paystack_reference
       AND v_payment.org_id = p_org_id
       AND v_payment.plan_id = p_plan_id THEN
      RETURN jsonb_build_object('success', true, 'already_processed', true,
        'subscription_id', v_payment.subscription_id);
    END IF;
    RETURN jsonb_build_object('success', false, 'error', 'Completed payment does not match this request.');
  END IF;

  IF (v_payment.status NOT IN ('PENDING','PROCESSING') AND NOT (v_payment.status='FAILED' AND coalesce(v_payment.failure_reason,'') LIKE 'PAYSTACK_CONFIRMED_TERMINAL:%'))
     OR v_payment.provider IS DISTINCT FROM 'paystack'
     OR v_payment.paystack_reference IS DISTINCT FROM p_paystack_reference
     OR v_payment.org_id IS DISTINCT FROM p_org_id
     OR v_payment.plan_id IS DISTINCT FROM p_plan_id
     OR coalesce(lower(v_payment.billing_cycle), 'monthly') <> v_cycle THEN
    RETURN jsonb_build_object('success', false, 'error', 'Payment record does not match the verified Paystack transaction.');
  END IF;

  IF v_payment.status='FAILED' AND EXISTS (
    SELECT 1 FROM public.payments p WHERE p.org_id=p_org_id AND p.id<>v_payment.id
      AND p.provider='mpesa' AND p.status='COMPLETED' AND p.created_at>=v_payment.updated_at
  ) THEN
    UPDATE public.payments SET failure_reason='RECONCILIATION_REQUIRED: late Paystack success after a subsequent M-Pesa payment' WHERE id=v_payment.id;
    RETURN jsonb_build_object('success',false,'error','Late payment requires reconciliation');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.provider = 'paystack'
      AND p.paystack_reference = p_paystack_reference
      AND p.id <> p_payment_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'This Paystack reference is already assigned to another payment.');
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = p_plan_id AND is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  v_cycle_interval := CASE WHEN v_cycle = 'annual'
    THEN interval '1 year' ELSE interval '1 month' END;

  SELECT * INTO v_sub
  FROM public.org_subscriptions
  WHERE org_id = p_org_id
  FOR UPDATE;

  IF FOUND THEN
    v_was_restricted := (v_sub.status = 'EXPIRED' OR v_sub.access_restricted_at IS NOT NULL);
    IF v_sub.status = 'ACTIVE' AND v_sub.renews_at IS NOT NULL AND v_sub.renews_at > now() THEN
      v_new_renews_at := v_sub.renews_at + v_cycle_interval;
    ELSE
      v_new_renews_at := now() + v_cycle_interval;
    END IF;
  ELSE
    v_new_renews_at := now() + v_cycle_interval;
  END IF;

  INSERT INTO public.org_subscriptions (
    org_id, plan_id, status, billing_cycle, started_at, renews_at,
    paid_through_at, payment_method, cancelled_at, trial_ends_at,
    grace_period_ends_at, access_restricted_at, updated_at
  )
  VALUES (
    p_org_id, p_plan_id, 'ACTIVE', v_cycle, now(), v_new_renews_at,
    v_new_renews_at, 'card', NULL, NULL, NULL, NULL, now()
  )
  ON CONFLICT (org_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'ACTIVE',
    billing_cycle = EXCLUDED.billing_cycle,
    renews_at = EXCLUDED.renews_at,
    paid_through_at = EXCLUDED.paid_through_at,
    payment_method = 'card',
    cancelled_at = NULL,
    trial_ends_at = NULL,
    grace_period_ends_at = NULL,
    access_restricted_at = NULL,
    pending_plan_id = NULL,
    pending_billing_cycle = NULL,
    pending_change_requested_at = NULL,
    last_notification_type = NULL,
    last_notification_at = NULL,
    updated_at = now()
  RETURNING * INTO v_sub;

  UPDATE public.payments
  SET subscription_id = v_sub.id,
      status = 'COMPLETED',
      failure_reason = NULL,
      completed_at = now(),
      updated_at = now()
  WHERE id = p_payment_id
    AND (status IN ('PENDING','PROCESSING') OR (status='FAILED' AND coalesce(failure_reason,'') LIKE 'PAYSTACK_CONFIRMED_TERMINAL:%'))
    AND provider = 'paystack'
    AND paystack_reference = p_paystack_reference;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Payment state changed while activating subscription';
  END IF;

  IF v_was_restricted THEN
    SELECT o.owner_user_id INTO v_org_owner_id
    FROM public.organisations o
    WHERE o.id = p_org_id;

    PERFORM public.enqueue_subscription_notification(
      p_org_id, v_org_owner_id, 'reactivated', 'IN_APP',
      'Your DairiQ subscription is active again',
      'Your DairiQ subscription is active again. You can now access your farm management features.',
      p_org_id::text || ':reactivated:IN_APP'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'already_processed', false,
    'subscription_id', v_sub.id,
    'renews_at', v_new_renews_at,
    'paid_through_at', v_new_renews_at
  );
END;
$function$
;
REVOKE EXECUTE ON FUNCTION public.activate_paystack_subscription(uuid, uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_paystack_subscription(uuid, uuid, text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.reconcile_stale_marketplace_payments(p_stale_minutes integer DEFAULT 5, p_order_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(payment_id uuid, order_id uuid, order_number text, old_status text, amount numeric, currency text, method text, provider text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_is_service_role boolean := false;
BEGIN
-- Determine if the caller is service_role (no auth.uid) or an authenticated user
v_is_service_role := (auth.uid() IS NULL);

-- If an authenticated (non-service) user is calling, restrict to their own orders
-- and only reconcile payments on orders they own.
IF NOT v_is_service_role THEN
RETURN QUERY
UPDATE marketplace_payments p
SET
status = 'FAILED',
failure_reason = 'Reconciled: payment timed out after ' || p_stale_minutes || ' minutes',
updated_at = now()
FROM marketplace_orders o
WHERE p.order_id = o.id
AND p.status IN ('PENDING', 'PROCESSING')
AND lower(coalesce(p.provider,case when p.method='CARD' then 'paystack' else p.method end,'')) <> 'paystack'
AND NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.payment_id=p.id)
AND p.created_at < now() - (p_stale_minutes || ' minutes')::interval
AND (p_order_id IS NULL OR p.order_id = p_order_id)
AND o.buyer_user_id = auth.uid()
RETURNING
p.id, p.order_id, o.order_number, p.status, p.amount, p.currency, p.method, p.provider;

-- service_role can reconcile all stale payments
ELSE
RETURN QUERY
UPDATE marketplace_payments p
SET
status = 'FAILED',
failure_reason = 'Reconciled: payment timed out after ' || p_stale_minutes || ' minutes',
updated_at = now()
FROM marketplace_orders o
WHERE p.order_id = o.id
AND p.status IN ('PENDING', 'PROCESSING')
AND lower(coalesce(p.provider,case when p.method='CARD' then 'paystack' else p.method end,'')) <> 'paystack'
AND NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.payment_id=p.id)
AND p.created_at < now() - (p_stale_minutes || ' minutes')::interval
AND (p_order_id IS NULL OR p.order_id = p_order_id)
RETURNING
p.id, p.order_id, o.order_number, p.status, p.amount, p.currency, p.method, p.provider;
END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_marketplace_payment(p_payment_id uuid, p_provider_ref text, p_raw_callback jsonb DEFAULT NULL::jsonb)
 RETURNS marketplace_payments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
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
  IF v_payment.status NOT IN ('PENDING','PROCESSING') AND NOT (v_payment.provider='paystack' AND v_payment.status IN ('FAILED','CANCELLED') AND (coalesce(v_payment.failure_reason,'') LIKE 'PAYSTACK_CONFIRMED_TERMINAL:%' OR coalesce(v_payment.failure_reason,'') LIKE 'Reconciled: payment timed out%' OR v_payment.failure_reason='Superseded by a new payment attempt') AND p_raw_callback->>'status'='success' AND p_raw_callback->>'reference'=v_payment.provider_checkout_id) THEN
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
  SET status = 'SUCCEEDED', failure_reason = NULL,
      provider_ref = COALESCE(p_provider_ref, provider_ref),
      raw_callback = COALESCE(p_raw_callback, raw_callback),
      verified_at = now(),
      verification_source = 'CALLBACK',
      updated_at = now()
  WHERE id = p_payment_id AND (status IN ('PENDING','PROCESSING') OR (provider='paystack' AND status IN ('FAILED','CANCELLED') AND (coalesce(failure_reason,'') LIKE 'PAYSTACK_CONFIRMED_TERMINAL:%' OR coalesce(failure_reason,'') LIKE 'Reconciled: payment timed out%' OR failure_reason='Superseded by a new payment attempt')))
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
    -- The provider-managed split ledger is the financial record for these orders.
    IF EXISTS (SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=v_order.id) THEN
      RETURN v_updated;
    END IF;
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
$function$

;


-- Serialize new direct collection reservation against a callback that already
-- confirmed the prior payment, including two simultaneous retry requests.
CREATE FUNCTION public.guard_payment_switch_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
DECLARE s public.platform_payment_provider_settings;
BEGIN
  IF NEW.status NOT IN ('PENDING','PROCESSING') OR lower(coalesce(NEW.provider,''))<>'mpesa' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status IN ('PENDING','PROCESSING') AND OLD.provider IS NOT DISTINCT FROM NEW.provider THEN RETURN NEW; END IF;
  END IF;
  SELECT * INTO s FROM public.platform_payment_provider_settings WHERE id FOR SHARE;
  IF NOT FOUND OR s.paystack_enabled THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='payments' THEN
    PERFORM 1 FROM public.organisations WHERE id=NEW.org_id FOR UPDATE;
    IF EXISTS(SELECT 1 FROM public.payments p JOIN public.org_subscriptions sub ON sub.org_id=p.org_id AND sub.plan_id=p.plan_id
      WHERE p.org_id=NEW.org_id AND p.provider='paystack' AND p.status='COMPLETED'
        AND p.completed_at>=s.updated_at AND sub.status='ACTIVE' AND coalesce(sub.paid_through_at,sub.renews_at)>now()) THEN
      RAISE EXCEPTION 'Previous payment already confirmed' USING ERRCODE='P0001';
    END IF;
    IF EXISTS(SELECT 1 FROM public.payments p WHERE p.org_id=NEW.org_id AND p.id<>NEW.id
       AND p.provider IN ('mpesa','paystack') AND p.status IN ('PENDING','PROCESSING')) THEN
      RAISE EXCEPTION 'Previous payment awaiting confirmation' USING ERRCODE='P0001';
    END IF;
  ELSIF TG_TABLE_NAME='marketplace_payments' THEN
    PERFORM 1 FROM public.marketplace_orders WHERE id=NEW.order_id AND status='PENDING_PAYMENT' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Previous payment already confirmed or order unavailable' USING ERRCODE='P0001'; END IF;
    IF EXISTS(SELECT 1 FROM public.marketplace_payments p WHERE p.order_id=NEW.order_id AND p.id<>NEW.id
       AND p.provider IN ('mpesa','paystack') AND p.status IN ('PENDING','PROCESSING')) THEN
      RAISE EXCEPTION 'Previous payment awaiting confirmation' USING ERRCODE='P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payment_switch_reservation() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_payment_switch_subscription BEFORE INSERT OR UPDATE OF status,provider ON public.payments
 FOR EACH ROW EXECUTE FUNCTION public.guard_payment_switch_reservation();
CREATE TRIGGER trg_payment_switch_marketplace BEFORE INSERT OR UPDATE OF status,provider ON public.marketplace_payments
 FOR EACH ROW EXECUTE FUNCTION public.guard_payment_switch_reservation();
