/*
 * Veterinary security remediation.
 * Restricts clinical writes to the controlled RPCs and approved, accepted vets;
 * makes farm/vet relationship identities immutable; and narrows service request
 * updates to the assigned vet or the requesting farm user cancelling a request.
 */
BEGIN;
DROP POLICY IF EXISTS vet_consultations_insert ON public.vet_consultations;
DROP POLICY IF EXISTS vet_consultations_update ON public.vet_consultations;
CREATE POLICY vet_consultations_insert_approved_vet ON public.vet_consultations FOR INSERT TO authenticated
WITH CHECK (veterinarian_user_id = auth.uid() AND public.vet_has_farm_access(farm_id, auth.uid())
AND EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'));
CREATE POLICY vet_consultations_update_approved_vet ON public.vet_consultations FOR UPDATE TO authenticated
USING (veterinarian_user_id = auth.uid() AND public.vet_has_farm_access(farm_id, auth.uid())
AND EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'))
WITH CHECK (veterinarian_user_id = auth.uid() AND public.vet_has_farm_access(farm_id, auth.uid())
AND EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'));
REVOKE INSERT, UPDATE, DELETE ON public.animal_treatments FROM authenticated;
DROP POLICY IF EXISTS animal_treatments_insert ON public.animal_treatments;
DROP POLICY IF EXISTS animal_treatments_update ON public.animal_treatments;
DROP POLICY IF EXISTS animal_treatments_delete ON public.animal_treatments;
REVOKE INSERT, UPDATE, DELETE ON public.animal_withdrawal_periods FROM authenticated;
DROP POLICY IF EXISTS animal_withdrawal_periods_insert ON public.animal_withdrawal_periods;
DROP POLICY IF EXISTS animal_withdrawal_periods_update ON public.animal_withdrawal_periods;
DROP POLICY IF EXISTS animal_withdrawal_periods_delete ON public.animal_withdrawal_periods;
DROP POLICY IF EXISTS fv_update_vet_side ON public.farm_veterinarians;
DROP POLICY IF EXISTS fv_update_farm_admin ON public.farm_veterinarians;
CREATE POLICY fv_update_vet_response ON public.farm_veterinarians FOR UPDATE TO authenticated
USING (veterinarian_user_id = auth.uid() AND status = 'PENDING' AND EXISTS
(SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'))
WITH CHECK (veterinarian_user_id = auth.uid() AND status IN ('ACCEPTED','DECLINED') AND EXISTS
(SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'));
CREATE POLICY fv_update_farm_admin ON public.farm_veterinarians FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.farm_memberships fm WHERE fm.farm_id = farm_veterinarians.farm_id AND fm.user_id = auth.uid()
AND fm.role IN ('FARM_OWNER','FARM_ADMIN') AND fm.status = 'ACTIVE') OR public.is_platform_super_admin())
WITH CHECK (EXISTS (SELECT 1 FROM public.farm_memberships fm WHERE fm.farm_id = farm_veterinarians.farm_id AND fm.user_id = auth.uid()
AND fm.role IN ('FARM_OWNER','FARM_ADMIN') AND fm.status = 'ACTIVE') OR public.is_platform_super_admin());
CREATE OR REPLACE FUNCTION public.prevent_vet_relationship_reassignment()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.farm_id IS DISTINCT FROM OLD.farm_id OR NEW.veterinarian_user_id IS DISTINCT FROM OLD.veterinarian_user_id
     OR NEW.relationship_type IS DISTINCT FROM OLD.relationship_type OR NEW.requested_by IS DISTINCT FROM OLD.requested_by THEN
    RAISE EXCEPTION 'Farm-veterinarian relationship identity fields are immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_prevent_vet_relationship_reassignment ON public.farm_veterinarians;
CREATE TRIGGER trg_prevent_vet_relationship_reassignment BEFORE UPDATE ON public.farm_veterinarians
FOR EACH ROW EXECUTE FUNCTION public.prevent_vet_relationship_reassignment();
DROP POLICY IF EXISTS vsr_insert_vet_visible ON public.vet_service_requests;
CREATE POLICY vsr_insert_assigned_vet ON public.vet_service_requests FOR INSERT TO authenticated
WITH CHECK (veterinarian_user_id = auth.uid() AND public.vet_has_farm_access(farm_id, auth.uid())
AND EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'));
DROP POLICY IF EXISTS vsr_update_farm_or_vet ON public.vet_service_requests;
CREATE POLICY vsr_update_assigned_vet ON public.vet_service_requests FOR UPDATE TO authenticated
USING (veterinarian_user_id = auth.uid() AND public.vet_has_farm_access(farm_id, auth.uid())
AND EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'))
WITH CHECK (veterinarian_user_id = auth.uid() AND public.vet_has_farm_access(farm_id, auth.uid())
AND EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'));
CREATE POLICY vsr_cancel_requesting_farm ON public.vet_service_requests FOR UPDATE TO authenticated
USING (requested_by = auth.uid() AND status IN ('PENDING','ACCEPTED') AND public.user_has_farm_access(farm_id))
WITH CHECK (requested_by = auth.uid() AND status = 'CANCELLED' AND public.user_has_farm_access(farm_id));
REVOKE UPDATE ON public.vet_service_requests FROM authenticated;
GRANT UPDATE (status, response_note, responded_at) ON public.vet_service_requests TO authenticated;
DROP POLICY IF EXISTS vappt_update_farm_or_vet ON public.vet_appointments;
CREATE POLICY vappt_update_assigned_vet ON public.vet_appointments FOR UPDATE TO authenticated
USING (veterinarian_user_id = auth.uid() AND public.vet_has_farm_access(farm_id, auth.uid())
AND EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'))
WITH CHECK (veterinarian_user_id = auth.uid() AND public.vet_has_farm_access(farm_id, auth.uid())
AND EXISTS (SELECT 1 FROM public.veterinarian_profiles vp WHERE vp.user_id = auth.uid() AND vp.verification_status = 'APPROVED'));
CREATE OR REPLACE FUNCTION public.enforce_milk_withdrawal_on_milk_records()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.animal_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.animal_withdrawal_periods w
    WHERE w.farm_id = NEW.farm_id AND w.animal_id = NEW.animal_id AND w.withdrawal_type = 'MILK'
      AND NEW.date BETWEEN w.starts_on AND w.ends_on) THEN
    RAISE EXCEPTION 'Milk cannot be recorded for this animal during an active milk withdrawal period' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_enforce_milk_withdrawal_on_milk_records ON public.milk_records;
CREATE TRIGGER trg_enforce_milk_withdrawal_on_milk_records BEFORE INSERT OR UPDATE OF farm_id, animal_id, date
ON public.milk_records FOR EACH ROW EXECUTE FUNCTION public.enforce_milk_withdrawal_on_milk_records();
COMMIT;
