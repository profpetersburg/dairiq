-- Restore the scheduled-consultation entry point without restoring blanket writes.
-- Existing clinical completion/correction RPCs remain the only production update paths.
REVOKE INSERT ON TABLE public.vet_consultations FROM PUBLIC, anon, authenticated;
GRANT INSERT (id, farm_id, veterinarian_user_id, animal_id, scheduled_at, reason, status, created_by)
  ON TABLE public.vet_consultations TO authenticated;

-- Unlike the old access predicate alone, this requires an approved self-assigned
-- veterinarian, a currently authorised farm, and an animal from that same farm.
DROP POLICY IF EXISTS vet_consultations_insert ON public.vet_consultations;
DROP POLICY IF EXISTS vet_consultations_insert_approved_vet ON public.vet_consultations;
CREATE POLICY vet_consultations_insert ON public.vet_consultations
  FOR INSERT TO authenticated
  WITH CHECK (
    veterinarian_user_id = (SELECT auth.uid())
    AND (created_by IS NULL OR created_by = (SELECT auth.uid()))
    AND status = 'SCHEDULED'
    AND public.vet_has_farm_access(farm_id)
    AND EXISTS (
      SELECT 1 FROM public.veterinarian_profiles vp
      WHERE vp.user_id = (SELECT auth.uid()) AND vp.verification_status = 'APPROVED'
    )
    AND (animal_id IS NULL OR EXISTS (
      SELECT 1 FROM public.animals a
      WHERE a.id = vet_consultations.animal_id AND a.farm_id = vet_consultations.farm_id
    ))
  );
