/*
 * Complete the vet application RLS hardening without breaking farmer-to-vet
 * relationships, chat identity, or document review for authorised admins.
 */
BEGIN;

-- Approved public directory: keep the narrow projection and force its row
-- predicate to execute before caller-supplied filters.
CREATE OR REPLACE VIEW public.veterinarian_directory
WITH (security_invoker = false, security_barrier = true)
AS
SELECT user_id, full_name, county, sub_county, town, specialisation,
       years_experience, areas_of_practice, services_offered,
       emergency_available, consultation_fee, photo_path
FROM public.veterinarian_profiles
WHERE verification_status = 'APPROVED';

REVOKE ALL ON TABLE public.veterinarian_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.veterinarian_directory TO authenticated;

-- Limited contact data for farmers who have an actual relationship with a vet.
-- This owner-context view is intentionally not a general directory: it returns
-- only vets linked to one of the caller's active farm memberships through an
-- explicit farm-vet link or an accepted service request.
CREATE OR REPLACE VIEW public.veterinarian_relationship_profiles
WITH (security_invoker = false, security_barrier = true)
AS
SELECT vp.user_id, vp.full_name, vp.phone, vp.photo_path, vp.county
FROM public.veterinarian_profiles vp
WHERE vp.user_id = auth.uid()
OR EXISTS (
  SELECT 1
  FROM public.farm_memberships fm
  JOIN public.farm_veterinarians fv ON fv.farm_id = fm.farm_id
  WHERE fm.user_id = auth.uid()
    AND fm.status = 'ACTIVE'
    AND fv.veterinarian_user_id = vp.user_id
)
OR EXISTS (
  SELECT 1
  FROM public.farm_memberships fm
  JOIN public.vet_service_requests vsr ON vsr.farm_id = fm.farm_id
  WHERE fm.user_id = auth.uid()
    AND fm.status = 'ACTIVE'
    AND vsr.veterinarian_user_id = vp.user_id
    AND vsr.status = 'ACCEPTED'
);

REVOKE ALL ON TABLE public.veterinarian_relationship_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.veterinarian_relationship_profiles TO authenticated;

-- The review RPCs authorise platform admins (not only super-admins). Match
-- document metadata and private-object read access to that same permission.
DROP POLICY IF EXISTS vet_doc_select_own_or_admin ON public.veterinarian_documents;
CREATE POLICY vet_doc_select_own_or_admin
  ON public.veterinarian_documents
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.veterinarian_profiles vp
      WHERE vp.id = veterinarian_documents.veterinarian_profile_id
        AND (vp.user_id = auth.uid() OR public.is_platform_admin())
    )
  );

DROP POLICY IF EXISTS vet_documents_select ON storage.objects;
CREATE POLICY vet_documents_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'vet-documents'
    AND (
      (storage.foldername(name))[1] = public.current_vet_profile_id()::text
      OR public.is_platform_admin()
    )
  );

COMMIT;
