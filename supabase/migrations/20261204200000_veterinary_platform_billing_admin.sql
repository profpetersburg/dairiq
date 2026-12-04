CREATE OR REPLACE FUNCTION public.update_vet_platform_settings(
  p_currency text,
  p_individual_monthly_fee numeric,
  p_individual_annual_fee numeric,
  p_clinic_monthly_fee numeric,
  p_clinic_annual_fee numeric,
  p_consultation_commission_percent numeric,
  p_grace_period_days integer
)
RETURNS public.vet_platform_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.vet_platform_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_super_admin() THEN
    RAISE EXCEPTION 'Platform administrator access required' USING ERRCODE = '42501';
  END IF;

  IF p_currency !~ '^[A-Z]{3}$'
     OR p_individual_monthly_fee < 0
     OR p_individual_annual_fee < 0
     OR p_clinic_monthly_fee < 0
     OR p_clinic_annual_fee < 0
     OR p_consultation_commission_percent < 0
     OR p_consultation_commission_percent > 100
     OR p_grace_period_days < 0
     OR p_grace_period_days > 60 THEN
    RAISE EXCEPTION 'Invalid veterinary billing configuration' USING ERRCODE = '22023';
  END IF;

  UPDATE public.vet_platform_settings
  SET currency = p_currency,
      individual_monthly_fee = p_individual_monthly_fee,
      individual_annual_fee = p_individual_annual_fee,
      clinic_monthly_fee = p_clinic_monthly_fee,
      clinic_annual_fee = p_clinic_annual_fee,
      consultation_commission_percent = p_consultation_commission_percent,
      grace_period_days = p_grace_period_days,
      updated_at = now(),
      updated_by = auth.uid()
  WHERE id = 1
  RETURNING * INTO v_settings;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Veterinary billing settings are not initialised' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_settings;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_vet_platform_settings(text,numeric,numeric,numeric,numeric,numeric,integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_vet_platform_settings(text,numeric,numeric,numeric,numeric,numeric,integer)
  TO authenticated;
