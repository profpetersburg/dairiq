/*
# Veterinary Phase 0: administration-based withdrawal tracking

Adds product/batch and withdrawal metadata to treatment plans, and records
actual administrations through a validated RPC. Milk and meat withdrawal
periods are calculated independently from the actual administration date.
Existing consultation-based records remain unchanged for historical integrity.

This migration does not apply itself to any Supabase environment.
*/

-- Farm-local timezone is used for date-based compliance windows. Existing
-- Kenyan farms default to Africa/Nairobi; operators can set the IANA timezone
-- for farms in other countries before recording doses.
ALTER TABLE public.farms
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Africa/Nairobi';

ALTER TABLE public.animal_treatments
  ADD COLUMN IF NOT EXISTS product_manufacturer text,
  ADD COLUMN IF NOT EXISTS product_batch_number text,
  ADD COLUMN IF NOT EXISTS withdrawal_days_milk integer,
  ADD COLUMN IF NOT EXISTS withdrawal_days_meat integer;

ALTER TABLE public.animal_treatments
  DROP CONSTRAINT IF EXISTS animal_treatments_withdrawal_days_nonnegative;
ALTER TABLE public.animal_treatments
  ADD CONSTRAINT animal_treatments_withdrawal_days_nonnegative
  CHECK (
    (withdrawal_days_milk IS NULL OR withdrawal_days_milk >= 0)
    AND (withdrawal_days_meat IS NULL OR withdrawal_days_meat >= 0)
  );

ALTER TABLE public.treatment_administrations
  ADD COLUMN IF NOT EXISTS dose_given text,
  ADD COLUMN IF NOT EXISTS dose_unit text,
  ADD COLUMN IF NOT EXISTS product_batch_number text;

-- Administration events and their timestamps must only be created or corrected
-- through the SECURITY DEFINER RPC, otherwise withdrawal windows could be bypassed.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.treatment_administrations FROM authenticated;
DROP POLICY IF EXISTS "treatment_administrations_insert" ON public.treatment_administrations;
DROP POLICY IF EXISTS "treatment_administrations_update" ON public.treatment_administrations;
DROP POLICY IF EXISTS "treatment_administrations_delete" ON public.treatment_administrations;

CREATE INDEX IF NOT EXISTS idx_treatment_administrations_animal_date
  ON public.treatment_administrations (farm_id, animal_id, administered_at DESC);

CREATE OR REPLACE FUNCTION public.record_treatment_administration(
  p_treatment_id uuid,
  p_administered_at timestamptz DEFAULT now(),
  p_dose_given text DEFAULT NULL,
  p_dose_unit text DEFAULT NULL,
  p_product_batch_number text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_treatment public.animal_treatments%ROWTYPE;
  v_actor uuid := auth.uid();
  v_administration_id uuid;
  v_milk_days integer;
  v_meat_days integer;
  v_administered_on date;
  v_farm_timezone text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_treatment
  FROM public.animal_treatments
  WHERE id = p_treatment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Treatment not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.user_has_farm_access(v_treatment.farm_id)
    OR public.vet_has_farm_access(v_treatment.farm_id, v_actor)
  ) THEN
    RAISE EXCEPTION 'You do not have access to this farm'
      USING ERRCODE = '42501';
  END IF;

  IF v_treatment.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'A cancelled treatment cannot be administered'
      USING ERRCODE = '22023';
  END IF;

  IF p_administered_at IS NULL OR p_administered_at > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'A valid administration timestamp is required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.treatment_administrations (
    farm_id, treatment_id, animal_id, administered_by, administered_at,
    dose_given, dose_unit, product_batch_number, notes
  )
  VALUES (
    v_treatment.farm_id, v_treatment.id, v_treatment.animal_id, v_actor,
    p_administered_at, nullif(btrim(p_dose_given), ''),
    nullif(btrim(p_dose_unit), ''),
    COALESCE(nullif(btrim(p_product_batch_number), ''), v_treatment.product_batch_number),
    nullif(btrim(p_notes), '')
  )
  RETURNING id INTO v_administration_id;

  SELECT timezone INTO v_farm_timezone
  FROM public.farms
  WHERE id = v_treatment.farm_id;

  IF v_farm_timezone IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_timezone_names WHERE name = v_farm_timezone
  ) THEN
    RAISE EXCEPTION 'Farm timezone is missing or is not a valid IANA timezone'
      USING ERRCODE = '22023';
  END IF;

  v_administered_on := (p_administered_at AT TIME ZONE v_farm_timezone)::date;
  v_milk_days := v_treatment.withdrawal_days_milk;
  v_meat_days := v_treatment.withdrawal_days_meat;

  IF v_milk_days IS NOT NULL AND v_milk_days > 0 THEN
    INSERT INTO public.animal_withdrawal_periods (
      farm_id, animal_id, withdrawal_type, starts_on, ends_on,
      source_type, source_id, source_table, consultation_id,
      notes
    )
    VALUES (
      v_treatment.farm_id, v_treatment.animal_id, 'MILK',
      v_administered_on, v_administered_on + v_milk_days,
      'TREATMENT', v_administration_id, 'treatment_administrations',
      v_treatment.consultation_id,
      'Calculated from actual administration date; product: ' || v_treatment.drug_name
    );
  END IF;

  IF v_meat_days IS NOT NULL AND v_meat_days > 0 THEN
    INSERT INTO public.animal_withdrawal_periods (
      farm_id, animal_id, withdrawal_type, starts_on, ends_on,
      source_type, source_id, source_table, consultation_id,
      notes
    )
    VALUES (
      v_treatment.farm_id, v_treatment.animal_id, 'MEAT',
      v_administered_on, v_administered_on + v_meat_days,
      'TREATMENT', v_administration_id, 'treatment_administrations',
      v_treatment.consultation_id,
      'Calculated from actual administration date; product: ' || v_treatment.drug_name
    );
  END IF;

  -- The treatment moves to ACTIVE when the first administration is recorded.
  UPDATE public.animal_treatments
  SET status = 'ACTIVE',
      updated_at = now(),
      version = COALESCE(version, 0) + 1
  WHERE id = v_treatment.id
    AND status = 'PRESCRIBED';

  INSERT INTO public.vet_audit_logs (
    action, table_name, record_id, farm_id, veterinarian_user_id,
    previous_value, new_value, reason
  )
  VALUES (
    'TREATMENT_ADMINISTERED',
    'treatment_administrations',
    v_administration_id,
    v_treatment.farm_id,
    CASE WHEN EXISTS (
      SELECT 1 FROM public.veterinarian_profiles vp
      WHERE vp.user_id = v_actor
    ) THEN v_actor ELSE NULL END,
    NULL,
    jsonb_build_object(
      'treatment_id', v_treatment.id,
      'animal_id', v_treatment.animal_id,
      'administered_at', p_administered_at,
      'dose_given', p_dose_given,
      'dose_unit', p_dose_unit,
      'product_batch_number', COALESCE(p_product_batch_number, v_treatment.product_batch_number),
      'milk_withdrawal_days', v_milk_days,
      'meat_withdrawal_days', v_meat_days,
      'actor_user_id', v_actor
    ),
    'Actual treatment dose recorded'
  );

  RETURN v_administration_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_treatment_administration(uuid, timestamptz, text, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_treatment_administration(uuid, timestamptz, text, text, text, text)
  TO authenticated;

COMMENT ON FUNCTION public.record_treatment_administration(uuid, timestamptz, text, text, text, text)
  IS 'Records an actual treatment dose and creates separate milk/meat withdrawal windows from the administration timestamp.';
