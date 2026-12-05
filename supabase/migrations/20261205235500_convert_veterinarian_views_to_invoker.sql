BEGIN;
CREATE OR REPLACE FUNCTION public.get_veterinarian_directory()
RETURNS TABLE(
  user_id uuid,full_name text,county text,sub_county text,town text,
  specialisation text,years_experience integer,areas_of_practice text[],
  services_offered text[],emergency_available boolean,consultation_fee numeric,photo_path text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
  SELECT vp.user_id,vp.full_name,vp.county,vp.sub_county,vp.town,
         vp.specialisation,vp.years_experience,vp.areas_of_practice,
         vp.services_offered,vp.emergency_available,vp.consultation_fee,vp.photo_path
  FROM public.veterinarian_profiles vp
  WHERE vp.verification_status='APPROVED';
$$;
REVOKE ALL ON FUNCTION public.get_veterinarian_directory() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_veterinarian_directory() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_veterinarian_relationship_profiles()
RETURNS TABLE(user_id uuid,full_name text,phone text,photo_path text,county text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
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
$$;
REVOKE ALL ON FUNCTION public.get_veterinarian_relationship_profiles() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_veterinarian_relationship_profiles() TO authenticated;

CREATE OR REPLACE VIEW public.veterinarian_directory
WITH (security_invoker=true,security_barrier=true)
AS SELECT user_id,full_name,county,sub_county,town,specialisation,years_experience,
          areas_of_practice,services_offered,emergency_available,
          consultation_fee::numeric(12,2) AS consultation_fee,photo_path
   FROM public.get_veterinarian_directory();

CREATE OR REPLACE VIEW public.veterinarian_relationship_profiles
WITH (security_invoker=true,security_barrier=true)
AS SELECT * FROM public.get_veterinarian_relationship_profiles();

REVOKE ALL ON TABLE public.veterinarian_directory,public.veterinarian_relationship_profiles FROM PUBLIC,anon,authenticated;
GRANT SELECT ON TABLE public.veterinarian_directory,public.veterinarian_relationship_profiles TO authenticated;

COMMENT ON VIEW public.veterinarian_directory IS
  'Approved-veterinarian directory. SECURITY INVOKER view delegates its narrowly scoped public projection to an authenticated-only SECURITY DEFINER function.';
COMMENT ON VIEW public.veterinarian_relationship_profiles IS
  'Relationship-scoped veterinarian contact projection. The backing function exposes contact details only for the caller and accepted farm relationships.';
COMMIT;