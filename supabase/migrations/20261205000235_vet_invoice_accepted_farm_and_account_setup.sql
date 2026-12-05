-- Ensure an approved veterinarian has an individual billing account before issuing invoices.
CREATE OR REPLACE FUNCTION public.ensure_vet_individual_billing_account()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_account_id uuid;
  v_status text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.veterinarian_profiles
    WHERE user_id = v_user_id AND verification_status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'An approved veterinarian profile is required to create a billing account' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.vet_billing_accounts(account_type, owner_user_id)
  VALUES ('INDIVIDUAL', v_user_id)
  ON CONFLICT (owner_user_id) WHERE account_type = 'INDIVIDUAL'
  DO NOTHING;

  SELECT id, status INTO v_account_id, v_status
  FROM public.vet_billing_accounts
  WHERE account_type = 'INDIVIDUAL' AND owner_user_id = v_user_id;

  IF v_account_id IS NULL OR v_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'The individual veterinary billing account is unavailable' USING ERRCODE = '55000';
  END IF;
  RETURN v_account_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_vet_individual_billing_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_vet_individual_billing_account() TO authenticated;

-- Enforce the accepted farm relationship at the invoice issuance boundary too.
CREATE OR REPLACE FUNCTION public.create_vet_invoice(
  p_veterinarian_user_id uuid, p_farm_id uuid, p_billing_account_id uuid,
  p_consultation_id uuid, p_description text, p_due_at timestamptz, p_items jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_account public.vet_billing_accounts%ROWTYPE;
  v_consultation public.vet_consultations%ROWTYPE;
  v_settings public.vet_platform_settings%ROWTYPE;
  v_invoice_id uuid;
  v_invoice_number text;
  v_gross numeric(12,2);
  v_commission numeric(12,2);
  v_item jsonb;
  v_line integer := 0;
  v_description text;
  v_quantity numeric(12,3);
  v_unit_price numeric(12,2);
BEGIN
  IF p_veterinarian_user_id IS NULL OR p_farm_id IS NULL OR p_billing_account_id IS NULL THEN
    RAISE EXCEPTION 'Veterinarian, farm and billing account are required' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 30 THEN
    RAISE EXCEPTION 'Add between 1 and 30 invoice line items' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.farm_veterinarians fv
    JOIN public.veterinarian_profiles vp ON vp.user_id = fv.veterinarian_user_id
    WHERE fv.farm_id = p_farm_id
      AND fv.veterinarian_user_id = p_veterinarian_user_id
      AND fv.status = 'ACCEPTED'
      AND vp.verification_status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Invoices can only be issued for farms that have accepted this approved veterinarian' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = p_veterinarian_user_id AND vp.verification_status = 'APPROVED') THEN
    RAISE EXCEPTION 'Only approved veterinarians can issue invoices' USING ERRCODE = '42501';
  END IF;
  IF p_consultation_id IS NOT NULL THEN
    SELECT * INTO v_consultation FROM public.vet_consultations WHERE id = p_consultation_id FOR UPDATE;
    IF NOT FOUND OR v_consultation.status <> 'COMPLETED' OR v_consultation.farm_id <> p_farm_id OR v_consultation.veterinarian_user_id <> p_veterinarian_user_id THEN
      RAISE EXCEPTION 'Select a completed consultation belonging to this veterinarian and farm' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.vet_consultation_invoices i WHERE i.consultation_id = p_consultation_id AND i.status <> 'CANCELLED') THEN
      RAISE EXCEPTION 'This consultation already has an invoice' USING ERRCODE = '23505';
    END IF;
  END IF;
  SELECT * INTO v_account FROM public.vet_billing_accounts WHERE id = p_billing_account_id AND status = 'ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active veterinary billing account not found' USING ERRCODE = '22023'; END IF;
  IF v_account.account_type = 'INDIVIDUAL' AND v_account.owner_user_id <> p_veterinarian_user_id THEN
    RAISE EXCEPTION 'Individual billing account does not belong to this veterinarian' USING ERRCODE = '42501';
  END IF;
  IF v_account.account_type = 'CLINIC' AND NOT EXISTS (
    SELECT 1 FROM public.vet_clinic_memberships m WHERE m.clinic_id = v_account.clinic_id AND m.user_id = p_veterinarian_user_id AND m.status = 'ACTIVE'
  ) THEN RAISE EXCEPTION 'Veterinarian is not an active member of this clinic' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_settings FROM public.vet_platform_settings WHERE id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Veterinary billing settings are not configured'; END IF;

  v_gross := 0;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_line := v_line + 1;
    v_description := btrim(COALESCE(v_item->>'description', ''));
    v_quantity := (v_item->>'quantity')::numeric;
    v_unit_price := (v_item->>'unit_price')::numeric;
    IF length(v_description) NOT BETWEEN 1 AND 240 OR v_quantity IS NULL OR v_quantity <= 0 OR v_quantity > 100000
       OR v_unit_price IS NULL OR v_unit_price < 0 OR v_unit_price > 100000000 THEN
      RAISE EXCEPTION 'Invalid invoice line item at position %', v_line USING ERRCODE = '22023';
    END IF;
    v_gross := v_gross + round(v_quantity * v_unit_price, 2);
  END LOOP;
  v_gross := round(v_gross, 2);
  IF v_gross <= 0 THEN RAISE EXCEPTION 'Invoice total must be greater than zero' USING ERRCODE = '22023'; END IF;

  v_commission := round(v_gross * v_settings.consultation_commission_percent / 100, 2);
  v_invoice_number := 'VET-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || lpad(nextval('public.vet_invoice_number_seq')::text, 8, '0');
  INSERT INTO public.vet_consultation_invoices (
    consultation_id, farm_id, veterinarian_user_id, billing_account_id, invoice_number,
    currency, gross_amount, commission_percent, platform_commission, vet_net_amount,
    status, due_at, created_by, description
  ) VALUES (
    p_consultation_id, p_farm_id, p_veterinarian_user_id, p_billing_account_id, v_invoice_number,
    v_settings.currency, v_gross, v_settings.consultation_commission_percent, v_commission,
    v_gross - v_commission, 'ISSUED', p_due_at, p_veterinarian_user_id, NULLIF(btrim(COALESCE(p_description, '')), '')
  ) RETURNING id INTO v_invoice_id;
  v_line := 0;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_line := v_line + 1;
    INSERT INTO public.vet_consultation_invoice_items(invoice_id, line_number, description, quantity, unit_price)
    VALUES (v_invoice_id, v_line, btrim(v_item->>'description'), (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric);
  END LOOP;
  INSERT INTO public.vet_payout_ledger(invoice_id, veterinarian_user_id, gross_amount, platform_commission, net_amount, currency, status)
  VALUES (v_invoice_id, p_veterinarian_user_id, v_gross, v_commission, v_gross - v_commission, v_settings.currency, 'PENDING');
  INSERT INTO public.vet_audit_logs(action, table_name, record_id, farm_id, veterinarian_user_id, new_value)
  VALUES ('INVOICE_ISSUED', 'vet_consultation_invoices', v_invoice_id, p_farm_id, p_veterinarian_user_id,
    jsonb_build_object('invoice_number', v_invoice_number, 'gross_amount', v_gross, 'consultation_id', p_consultation_id, 'line_items', p_items));
  RETURN v_invoice_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_vet_invoice(uuid,uuid,uuid,uuid,text,timestamptz,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_vet_invoice(uuid,uuid,uuid,uuid,text,timestamptz,jsonb) TO service_role;
