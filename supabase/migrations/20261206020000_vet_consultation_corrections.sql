-- Consultation corrections: auditable metadata edits and soft invalidation.
ALTER TABLE public.vet_consultations
  ADD COLUMN IF NOT EXISTS entered_in_error_at timestamptz,
  ADD COLUMN IF NOT EXISTS entered_in_error_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS entered_in_error_reason text;

ALTER TABLE public.vet_consultations
  DROP CONSTRAINT IF EXISTS vet_consultations_status_check;
ALTER TABLE public.vet_consultations
  ADD CONSTRAINT vet_consultations_status_check
  CHECK (status = ANY (ARRAY['SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED','ENTERED_IN_ERROR']));

CREATE OR REPLACE FUNCTION public.correct_vet_consultation(
  p_consultation_id uuid,
  p_reason text,
  p_findings text,
  p_consultation_reason text,
  p_scheduled_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row public.vet_consultations;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='28000'; END IF;
  IF length(btrim(coalesce(p_reason,''))) < 5 THEN
    RAISE EXCEPTION 'A correction reason of at least 5 characters is required' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_row FROM public.vet_consultations WHERE id=p_consultation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Consultation not found' USING ERRCODE='P0002'; END IF;
  IF v_row.veterinarian_user_id <> auth.uid() AND NOT public.is_platform_super_admin() THEN
    RAISE EXCEPTION 'Only the consulting veterinarian or platform administrator may correct this consultation' USING ERRCODE='42501';
  END IF;
  IF NOT public.is_platform_super_admin() AND NOT public.vet_has_farm_access(v_row.farm_id) THEN
    RAISE EXCEPTION 'Farm access required' USING ERRCODE='42501';
  END IF;
  IF v_row.status <> 'COMPLETED' OR v_row.entered_in_error_at IS NOT NULL THEN
    RAISE EXCEPTION 'Only active completed consultations can be corrected' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vet_consultation_invoices i WHERE i.consultation_id=v_row.id) THEN
    RAISE EXCEPTION 'This consultation has an invoice. Resolve the invoice through billing before editing.' USING ERRCODE='23514';
  END IF;

  UPDATE public.vet_consultations
  SET findings=p_findings,
      reason=p_consultation_reason,
      scheduled_at=p_scheduled_at,
      updated_at=now(),
      version=coalesce(version,0)+1
  WHERE id=v_row.id;

  INSERT INTO public.vet_audit_logs(action,table_name,record_id,farm_id,veterinarian_user_id,previous_value,new_value,reason)
  VALUES ('CONSULTATION_CORRECTED','vet_consultations',v_row.id,v_row.farm_id,auth.uid(),
    jsonb_build_object('findings',v_row.findings,'reason',v_row.reason,'scheduled_at',v_row.scheduled_at),
    jsonb_build_object('findings',p_findings,'reason',p_consultation_reason,'scheduled_at',p_scheduled_at),
    btrim(p_reason));
  RETURN jsonb_build_object('consultation_id',v_row.id,'status','COMPLETED');
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_vet_consultation_entered_in_error(
  p_consultation_id uuid,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row public.vet_consultations;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='28000'; END IF;
  IF length(btrim(coalesce(p_reason,''))) < 5 THEN
    RAISE EXCEPTION 'A reason of at least 5 characters is required' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_row FROM public.vet_consultations WHERE id=p_consultation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Consultation not found' USING ERRCODE='P0002'; END IF;
  IF v_row.veterinarian_user_id <> auth.uid() AND NOT public.is_platform_super_admin() THEN
    RAISE EXCEPTION 'Only the consulting veterinarian or platform administrator may invalidate this consultation' USING ERRCODE='42501';
  END IF;
  IF NOT public.is_platform_super_admin() AND NOT public.vet_has_farm_access(v_row.farm_id) THEN
    RAISE EXCEPTION 'Farm access required' USING ERRCODE='42501';
  END IF;
  IF v_row.status <> 'COMPLETED' OR v_row.entered_in_error_at IS NOT NULL THEN
    RAISE EXCEPTION 'Only active completed consultations can be marked entered in error' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vet_consultation_invoices i WHERE i.consultation_id=v_row.id) THEN
    RAISE EXCEPTION 'This consultation has an invoice. Resolve or reverse the invoice through billing first.' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.treatment_administrations ta
    JOIN public.animal_treatments tr ON tr.id=ta.treatment_id
    WHERE tr.consultation_id=v_row.id
  ) THEN
    RAISE EXCEPTION 'A treatment dose has been administered. This consultation cannot be invalidated; correct the clinical record instead.' USING ERRCODE='23514';
  END IF;

  UPDATE public.vet_consultations
  SET status='ENTERED_IN_ERROR',
      entered_in_error_at=now(),
      entered_in_error_by=auth.uid(),
      entered_in_error_reason=btrim(p_reason),
      updated_at=now(),
      version=coalesce(version,0)+1
  WHERE id=v_row.id;

  UPDATE public.animal_health_followups
  SET status='CANCELLED', updated_at=now(), version=coalesce(version,0)+1
  WHERE consultation_id=v_row.id AND status NOT IN ('COMPLETED','CANCELLED');

  INSERT INTO public.vet_audit_logs(action,table_name,record_id,farm_id,veterinarian_user_id,previous_value,new_value,reason)
  VALUES ('CONSULTATION_ENTERED_IN_ERROR','vet_consultations',v_row.id,v_row.farm_id,auth.uid(),
    jsonb_build_object('status',v_row.status,'findings',v_row.findings),
    jsonb_build_object('status','ENTERED_IN_ERROR','entered_in_error_at',now()),
    btrim(p_reason));
  RETURN jsonb_build_object('consultation_id',v_row.id,'status','ENTERED_IN_ERROR');
END;
$$;

REVOKE ALL ON FUNCTION public.correct_vet_consultation(uuid,text,text,text,timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_vet_consultation_entered_in_error(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_vet_consultation(uuid,text,text,text,timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_vet_consultation_entered_in_error(uuid,text) TO authenticated;
