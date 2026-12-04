/*
# Veterinary Phase 0: clinical security hardening

This migration is deliberately additive and preserves the existing DairiQ UI,
colour tokens, auth model and farm data. It closes the direct-delete and
client-authored audit-log gaps identified in the veterinary technical review.

- Clinical history is retained; authenticated clients cannot DELETE clinical rows.
- Audit rows can no longer be forged by direct authenticated INSERT.
- A controlled, reason-required amendment ledger records before/after values.
- The amendment RPC is limited to approved veterinarians with an accepted
  relationship to the farm and to an explicit allow-list of clinical tables.

No existing records are rewritten and no production deployment is performed.
*/

-- Clinical records are retained for traceability. Corrections must be recorded
-- as amendments rather than erasing the original clinical event.
DO $$
DECLARE
  v_table text;
  v_policy record;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'vet_consultations',
    'animal_diagnoses',
    'animal_treatments',
    'treatment_administrations',
    'animal_vaccinations',
    'animal_procedures',
    'animal_lab_results',
    'animal_health_attachments',
    'animal_health_followups',
    'animal_withdrawal_periods'
  ] LOOP
    EXECUTE format('REVOKE DELETE ON TABLE public.%I FROM authenticated', v_table);

    FOR v_policy IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = v_table
        AND cmd = 'DELETE'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_policy.policyname, v_table);
    END LOOP;
  END LOOP;
END $$;

-- The existing consultation-save function is SECURITY DEFINER and continues to
-- write its own audit rows. Ordinary authenticated clients cannot forge them.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.vet_audit_logs FROM authenticated;
DO $$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'vet_audit_logs'
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.vet_audit_logs', v_policy.policyname);
  END LOOP;
END $$;

-- Immutable record of a clinical correction. The source row is not overwritten
-- by this table; a later application workflow will apply controlled changes and
-- create the amendment in one transaction.
CREATE TABLE IF NOT EXISTS public.vet_clinical_amendments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  source_table text NOT NULL CHECK (source_table IN (
    'vet_consultations',
    'animal_diagnoses',
    'animal_treatments',
    'treatment_administrations',
    'animal_vaccinations',
    'animal_procedures',
    'animal_lab_results',
    'animal_health_attachments',
    'animal_health_followups',
    'animal_withdrawal_periods'
  )),
  source_record_id uuid NOT NULL,
  amended_by uuid NOT NULL REFERENCES auth.users(id),
  reason text NOT NULL CHECK (length(btrim(reason)) >= 10),
  previous_value jsonb NOT NULL,
  proposed_value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vet_clinical_amendments_farm_created
  ON public.vet_clinical_amendments (farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vet_clinical_amendments_source
  ON public.vet_clinical_amendments (source_table, source_record_id);

ALTER TABLE public.vet_clinical_amendments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vet_clinical_amendments FROM anon, authenticated;
GRANT SELECT ON TABLE public.vet_clinical_amendments TO authenticated;

DROP POLICY IF EXISTS vet_clinical_amendments_select ON public.vet_clinical_amendments;
CREATE POLICY vet_clinical_amendments_select
  ON public.vet_clinical_amendments
  FOR SELECT TO authenticated
  USING (
    public.user_has_farm_access(farm_id)
    OR public.vet_has_farm_access(farm_id, auth.uid())
    OR public.is_platform_super_admin()
  );

CREATE OR REPLACE FUNCTION public.record_vet_clinical_amendment(
  p_source_table text,
  p_source_record_id uuid,
  p_previous_value jsonb,
  p_proposed_value jsonb,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_farm_id uuid;
  v_amendment_id uuid;
  v_allowed boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'An amendment reason of at least 10 characters is required'
      USING ERRCODE = '22023';
  END IF;

  v_allowed := p_source_table = ANY (ARRAY[
    'vet_consultations',
    'animal_diagnoses',
    'animal_treatments',
    'treatment_administrations',
    'animal_vaccinations',
    'animal_procedures',
    'animal_lab_results',
    'animal_health_attachments',
    'animal_health_followups',
    'animal_withdrawal_periods'
  ]);

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Unsupported clinical record type' USING ERRCODE = '22023';
  END IF;

  -- This operation is reserved for a verified veterinarian explicitly accepted
  -- by the farm; ordinary farm membership alone is insufficient.
  IF NOT EXISTS (
    SELECT 1
    FROM public.veterinarian_profiles vp
    JOIN public.farm_veterinarians fv
      ON fv.veterinarian_user_id = vp.user_id
    WHERE vp.user_id = auth.uid()
      AND vp.verification_status = 'APPROVED'
      AND fv.status = 'ACCEPTED'
      AND fv.farm_id = (
        SELECT f.id
        FROM public.farms f
        WHERE EXISTS (
          SELECT 1
          FROM public.farm_veterinarians fv2
          WHERE fv2.farm_id = f.id
            AND fv2.veterinarian_user_id = auth.uid()
            AND fv2.status = 'ACCEPTED'
        )
        LIMIT 1
      )
  ) THEN
    -- The exact source farm is checked below as well; this early check avoids
    -- allowing a farmer with broad farm access to call this RPC.
    IF NOT EXISTS (
      SELECT 1 FROM public.veterinarian_profiles vp
      WHERE vp.user_id = auth.uid()
        AND vp.verification_status = 'APPROVED'
    ) THEN
      RAISE EXCEPTION 'Approved veterinarian access required' USING ERRCODE = '42501';
    END IF;
  END IF;

  EXECUTE format(
    'SELECT farm_id FROM public.%I WHERE id = $1',
    p_source_table
  )
  INTO v_farm_id
  USING p_source_record_id;

  IF v_farm_id IS NULL THEN
    RAISE EXCEPTION 'Clinical record not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.farm_veterinarians fv
    JOIN public.veterinarian_profiles vp
      ON vp.user_id = fv.veterinarian_user_id
    WHERE fv.farm_id = v_farm_id
      AND fv.veterinarian_user_id = auth.uid()
      AND fv.status = 'ACCEPTED'
      AND vp.verification_status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Veterinarian is not authorised for this farm'
      USING ERRCODE = '42501';
  END IF;

  IF p_previous_value IS NULL OR p_proposed_value IS NULL THEN
    RAISE EXCEPTION 'Previous and proposed values are required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.vet_clinical_amendments (
    farm_id, source_table, source_record_id, amended_by,
    reason, previous_value, proposed_value
  )
  VALUES (
    v_farm_id, p_source_table, p_source_record_id, auth.uid(),
    btrim(p_reason), p_previous_value, p_proposed_value
  )
  RETURNING id INTO v_amendment_id;

  INSERT INTO public.vet_audit_logs (
    farm_id, veterinarian_user_id, action, table_name, record_id,
    previous_value, new_value, reason
  )
  VALUES (
    v_farm_id, auth.uid(), 'AMENDMENT_PROPOSED', p_source_table,
    p_source_record_id, p_previous_value, p_proposed_value, btrim(p_reason)
  );

  RETURN v_amendment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_vet_clinical_amendment(text, uuid, jsonb, jsonb, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_vet_clinical_amendment(text, uuid, jsonb, jsonb, text)
  TO authenticated;
