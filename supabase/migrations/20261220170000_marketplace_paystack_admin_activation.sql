-- Separate approved provider mapping from explicit checkout activation.
-- No new live supplier is opted in by this migration.
ALTER TABLE public.marketplace_paystack_split_accounts
 ADD COLUMN checkout_enabled boolean NOT NULL DEFAULT false;

-- Preserve existing synthetic staging enrollments when upgrading that environment.
UPDATE public.marketplace_paystack_split_accounts a SET checkout_enabled=true
 WHERE EXISTS(SELECT 1 FROM public.marketplace_paystack_split_settings WHERE id AND provider_domain='test')
 AND (a.enabled OR EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger l WHERE l.supplier_id=a.supplier_id AND l.route='BANK_SPLIT'));

-- Service-only RPC; the authenticated Edge Function supplies its verified user's ID.
-- Independently re-check the SUPER_ADMIN role in SQL and audit each change.
CREATE FUNCTION public.set_marketplace_paystack_split_activation(
 p_actor uuid,p_enabled boolean,p_domain text,p_supplier_id uuid,p_request_id uuid,p_reason text
) RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s public.marketplace_paystack_split_settings; a public.marketplace_paystack_split_accounts; previous boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.platform_users WHERE user_id=p_actor AND platform_role='SUPER_ADMIN') THEN
   RAISE EXCEPTION 'Super Admin required' USING ERRCODE='42501';
 END IF;
 IF p_enabled IS NULL OR p_domain IS NULL OR p_domain NOT IN ('test','live')
    OR p_reason IS NULL OR length(btrim(p_reason))<5 OR length(p_reason)>500 THEN
   RAISE EXCEPTION 'Activation decision and reason required' USING ERRCODE='22023';
 END IF;
 SELECT * INTO s FROM public.marketplace_paystack_split_settings WHERE id FOR UPDATE;
 IF NOT FOUND OR (p_enabled AND s.provider_domain<>p_domain) THEN
   RAISE EXCEPTION 'Paystack environment mismatch' USING ERRCODE='22023';
 END IF;
 IF p_supplier_id IS NULL THEN
   IF p_request_id IS NOT NULL THEN RAISE EXCEPTION 'Unexpected supplier request' USING ERRCODE='22023'; END IF;
   previous:=s.enabled;
   UPDATE public.marketplace_paystack_split_settings SET enabled=p_enabled WHERE id;
 ELSE
   PERFORM 1 FROM public.suppliers WHERE id=p_supplier_id FOR UPDATE;
   SELECT * INTO a FROM public.marketplace_paystack_split_accounts WHERE supplier_id=p_supplier_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Supplier has no bank settlement mapping' USING ERRCODE='22023'; END IF;
   IF p_enabled AND (NOT s.enabled OR NOT a.enabled OR a.setup_request_id IS DISTINCT FROM p_request_id
      OR NOT public.supplier_is_approved(p_supplier_id)
      OR EXISTS(SELECT 1 FROM public.marketplace_paystack_mpesa_preferences WHERE supplier_id=p_supplier_id AND route='MPESA_TRANSFER')
      OR NOT EXISTS(SELECT 1 FROM public.marketplace_paystack_split_setup_requests r
        JOIN public.marketplace_paystack_split_destinations d ON d.id=r.destination_id AND d.supplier_id=r.supplier_id
        WHERE r.id=a.setup_request_id AND r.supplier_id=p_supplier_id AND r.is_current AND r.review_state='APPROVED'
          AND d.id=a.destination_id AND d.provider_state='READY' AND d.provider_code=a.subaccount_code
          AND d.provider_account_id=a.provider_account_id)) THEN
     RAISE EXCEPTION 'Current approved and verified bank destination required; global split must be enabled' USING ERRCODE='22023';
   END IF;
   previous:=a.checkout_enabled;
   UPDATE public.marketplace_paystack_split_accounts SET checkout_enabled=p_enabled WHERE supplier_id=p_supplier_id;
 END IF;
 IF previous IS DISTINCT FROM p_enabled THEN
   INSERT INTO public.marketplace_audit_events(actor_user_id,actor_role,action,entity_type,entity_id,supplier_id,previous_value,new_value,reason)
   VALUES(p_actor,'SUPER_ADMIN','PAYSTACK_BANK_SPLIT_ACTIVATION','PAYSTACK_BANK_SPLIT',p_supplier_id,p_supplier_id,
     jsonb_build_object('enabled',previous),jsonb_build_object('enabled',p_enabled,'provider_domain',s.provider_domain),btrim(p_reason));
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_marketplace_paystack_split_activation(uuid,boolean,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_marketplace_paystack_split_activation(uuid,boolean,text,uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_marketplace_split_ledger_domain() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE mode text;
BEGIN
 IF NEW.route='BANK_SPLIT' THEN
  SELECT provider_domain INTO mode FROM public.marketplace_paystack_split_settings WHERE enabled FOR SHARE;
  IF NOT FOUND OR NEW.provider_domain IS DISTINCT FROM mode THEN
    RAISE EXCEPTION 'Bank split requires an enabled matching provider domain' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.marketplace_paystack_split_accounts WHERE supplier_id=NEW.supplier_id AND checkout_enabled FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier bank split checkout is not activated' USING ERRCODE='22023'; END IF;
 END IF;
 RETURN NEW;
END $$;
