CREATE OR REPLACE FUNCTION public.guard_new_collection_provider()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE provider_name text:=lower(coalesce(NEW.provider,''));
  disabled_provider text;
  existing_attempt boolean:=false;
BEGIN
  IF NEW.status NOT IN ('PENDING','PROCESSING') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status IN ('PENDING','PROCESSING') AND OLD.provider IS NOT DISTINCT FROM NEW.provider THEN RETURN NEW; END IF;
    -- This is reconciliation of a previously verified Paystack payment, not a
    -- new collection. Hold an already-existing terminal attempt for review
    -- even if Paystack has since been disabled.
    IF TG_TABLE_NAME='payments' THEN
      IF OLD.status='FAILED' AND OLD.provider='paystack' AND NEW.provider='paystack'
        AND OLD.failure_reason LIKE 'PAYSTACK_CONFIRMED_TERMINAL:%'
        AND NEW.status='PROCESSING' AND NEW.failure_reason LIKE 'RECONCILIATION_REQUIRED: verified payment;%'
        AND NEW.id=OLD.id AND NEW.org_id=OLD.org_id AND NEW.plan_id=OLD.plan_id
        AND NEW.paystack_reference=OLD.paystack_reference
        AND NEW.amount=OLD.amount AND NEW.currency=OLD.currency
        AND NEW.billing_cycle IS NOT DISTINCT FROM OLD.billing_cycle THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;
  -- Legacy pending rows with an explicit M-Pesa method and no provider.
  IF provider_name='' THEN
    CASE lower(coalesce(to_jsonb(NEW)->>'method',to_jsonb(NEW)->>'payment_method',''))
      WHEN 'mpesa' THEN provider_name:='mpesa';
      WHEN 'card' THEN provider_name:='paystack';
      WHEN 'apple_pay' THEN provider_name:='paystack';
      ELSE NULL;
    END CASE;
  END IF;
  PERFORM public.assert_collection_provider_available(provider_name);
  -- Do not allow a mode switch to launch a second collection while an attempt
  -- on the now-disabled rail is still awaiting confirmation. The earlier
  -- attempt must reconcile through its normal callback/verification first.
  IF provider_name IN ('mpesa','paystack') THEN
    SELECT CASE WHEN NOT mpesa_enabled THEN 'mpesa' WHEN NOT paystack_enabled THEN 'paystack' END
      INTO disabled_provider FROM public.platform_payment_provider_settings WHERE id;
    IF disabled_provider IS NOT NULL THEN
      IF TG_TABLE_NAME='payments' THEN
        SELECT EXISTS(SELECT 1 FROM public.payments p WHERE p.org_id=NEW.org_id
          AND p.status IN ('PENDING','PROCESSING') AND lower(coalesce(p.provider,CASE WHEN p.payment_method='card' THEN 'paystack' ELSE p.payment_method END))=disabled_provider)
          INTO existing_attempt;
      ELSIF TG_TABLE_NAME='marketplace_payments' THEN
        SELECT EXISTS(SELECT 1 FROM public.marketplace_payments p WHERE p.order_id=NEW.order_id
          AND p.status IN ('PENDING','PROCESSING') AND lower(coalesce(p.provider,CASE WHEN p.method='CARD' THEN 'paystack' ELSE p.method END))=disabled_provider)
          INTO existing_attempt;
      END IF;
      IF existing_attempt THEN RAISE EXCEPTION 'Existing payment must be confirmed before switching providers' USING ERRCODE='22023'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $function$
;
