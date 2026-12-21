-- Global controls cover new customer collections only. Existing payments, refunds,
-- payouts, credits, free plans and verification callbacks remain independent.
CREATE TABLE public.platform_payment_provider_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  mpesa_enabled boolean NOT NULL DEFAULT true,
  paystack_enabled boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(mpesa_enabled OR paystack_enabled)
);
INSERT INTO public.platform_payment_provider_settings(id) VALUES(true);
ALTER TABLE public.platform_payment_provider_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_payment_provider_settings FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.platform_payment_provider_settings TO authenticated,service_role;
CREATE POLICY payment_provider_settings_read ON public.platform_payment_provider_settings
  FOR SELECT TO authenticated USING(auth.uid() IS NOT NULL);

CREATE FUNCTION public.set_platform_payment_providers(
  p_mpesa_enabled boolean, p_paystack_enabled boolean, p_expected_revision integer, p_reason text
) RETURNS public.platform_payment_provider_settings
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
DECLARE previous public.platform_payment_provider_settings;
  current_settings public.platform_payment_provider_settings;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Super Admin required' USING ERRCODE='42501'; END IF;
  IF p_mpesa_enabled IS NULL OR p_paystack_enabled IS NULL OR NOT (p_mpesa_enabled OR p_paystack_enabled) THEN
    RAISE EXCEPTION 'At least one payment provider must remain enabled' USING ERRCODE='22023';
  END IF;
  IF p_expected_revision IS NULL OR p_reason IS NULL OR length(btrim(p_reason))<5 OR length(p_reason)>500 THEN
    RAISE EXCEPTION 'A current revision and reason (5–500 characters) are required' USING ERRCODE='22023';
  END IF;
  SELECT * INTO previous FROM public.platform_payment_provider_settings WHERE id FOR UPDATE;
  IF NOT FOUND OR previous.revision<>p_expected_revision THEN
    RAISE EXCEPTION 'Payment settings changed; reload and try again' USING ERRCODE='40001';
  END IF;
  IF previous.mpesa_enabled=p_mpesa_enabled AND previous.paystack_enabled=p_paystack_enabled THEN RETURN previous; END IF;
  UPDATE public.platform_payment_provider_settings SET mpesa_enabled=p_mpesa_enabled,
    paystack_enabled=p_paystack_enabled,revision=previous.revision+1,updated_at=now() WHERE id
    RETURNING * INTO current_settings;
  INSERT INTO public.platform_audit_log(user_id,action,entity_type,previous_value,new_value,reason)
  VALUES(auth.uid(),'PAYMENT_PROVIDERS_UPDATED','platform_payment_provider_settings',
    jsonb_build_object('mpesa_enabled',previous.mpesa_enabled,'paystack_enabled',previous.paystack_enabled),
    jsonb_build_object('mpesa_enabled',current_settings.mpesa_enabled,'paystack_enabled',current_settings.paystack_enabled),btrim(p_reason));
  RETURN current_settings;
END $$;
REVOKE ALL ON FUNCTION public.set_platform_payment_providers(boolean,boolean,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.set_platform_payment_providers(boolean,boolean,integer,text) TO authenticated;

-- Defence at the payment reservation boundary, including legacy clients and split
-- reserve RPCs. No provider call should happen unless the Edge Function also
-- checks the setting. An already-reserved attempt can still settle or be refunded.
CREATE FUNCTION public.assert_collection_provider_available(p_provider text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
DECLARE s public.platform_payment_provider_settings;
BEGIN
  IF p_provider IS NULL OR p_provider NOT IN ('mpesa','paystack') THEN RETURN; END IF;
  SELECT * INTO s FROM public.platform_payment_provider_settings WHERE id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment provider settings unavailable' USING ERRCODE='55000'; END IF;
  IF (p_provider='mpesa' AND NOT s.mpesa_enabled) OR (p_provider='paystack' AND NOT s.paystack_enabled) THEN
    RAISE EXCEPTION '% payments are disabled',CASE WHEN p_provider='mpesa' THEN 'M-Pesa' ELSE 'Paystack' END
      USING ERRCODE='22023';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.assert_collection_provider_available(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.guard_new_collection_provider()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
DECLARE provider_name text:=lower(coalesce(NEW.provider,''));
  disabled_provider text;
  existing_attempt boolean:=false;
BEGIN
  IF NEW.status NOT IN ('PENDING','PROCESSING') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status IN ('PENDING','PROCESSING') AND OLD.provider IS NOT DISTINCT FROM NEW.provider THEN RETURN NEW; END IF;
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
END $$;
REVOKE ALL ON FUNCTION public.guard_new_collection_provider() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_payment_provider_new_subscription BEFORE INSERT OR UPDATE OF status,provider ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_new_collection_provider();
CREATE TRIGGER trg_payment_provider_new_marketplace BEFORE INSERT OR UPDATE OF status,provider ON public.marketplace_payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_new_collection_provider();
CREATE TRIGGER trg_payment_provider_new_veterinary BEFORE INSERT OR UPDATE OF status,provider ON public.vet_payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_new_collection_provider();

-- Modela currently collects premiums by M-Pesa. Check only the new quote/payment
-- claim, not provider webhooks or updates to already-started payments.
CREATE FUNCTION public.guard_new_modela_collection()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
BEGIN
  IF OLD.status='QUOTATION_AVAILABLE' AND NEW.status='PAYMENT_INITIATED'
      AND OLD.payment_initiated_at IS NULL AND NEW.payment_initiated_at IS NOT NULL THEN
    PERFORM public.assert_collection_provider_available('mpesa');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_new_modela_collection() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_payment_provider_new_insurance BEFORE UPDATE OF status,payment_initiated_at ON public.insurance_applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_new_modela_collection();

-- Expose only a route restriction to the buyer, never a supplier's settlement details.
CREATE FUNCTION public.marketplace_order_requires_paystack(p_order_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
DECLARE o public.marketplace_orders;
BEGIN
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id AND buyer_user_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING ERRCODE='42501'; END IF;
  RETURN EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=o.id)
    OR (o.fulfilment_method='COLLECTION' AND o.currency='KES' AND coalesce(o.wallet_applied_amount,0)=0
      AND public.marketplace_mpesa_checkout_required(o.supplier_id));
END $$;
REVOKE ALL ON FUNCTION public.marketplace_order_requires_paystack(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.marketplace_order_requires_paystack(uuid) TO authenticated;
