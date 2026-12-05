CREATE OR REPLACE VIEW public.veterinarian_relationship_profiles
WITH (security_invoker=false,security_barrier=true)
AS
SELECT vp.user_id,vp.full_name,vp.phone,vp.photo_path,vp.county
FROM public.veterinarian_profiles vp
WHERE vp.user_id=auth.uid()
   OR (
     vp.verification_status='APPROVED'
     AND (
       EXISTS (
         SELECT 1 FROM public.farm_memberships fm
         JOIN public.farm_veterinarians fv ON fv.farm_id=fm.farm_id
         WHERE fm.user_id=auth.uid()
           AND fm.status='ACTIVE'
           AND fv.veterinarian_user_id=vp.user_id
           AND fv.status='ACCEPTED'
       )
       OR EXISTS (
         SELECT 1 FROM public.farm_memberships fm
         JOIN public.vet_service_requests vsr ON vsr.farm_id=fm.farm_id
         WHERE fm.user_id=auth.uid()
           AND fm.status='ACTIVE'
           AND vsr.veterinarian_user_id=vp.user_id
           AND vsr.status='ACCEPTED'
       )
     )
   );
REVOKE ALL ON TABLE public.veterinarian_relationship_profiles FROM PUBLIC,anon,authenticated;
GRANT SELECT ON TABLE public.veterinarian_relationship_profiles TO authenticated;