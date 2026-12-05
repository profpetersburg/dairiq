-- Harden the veterinarian directory view and pin the profile trigger search path.
CREATE OR REPLACE VIEW public.veterinarian_directory
WITH (security_invoker = true)
AS
SELECT user_id, full_name, county, sub_county, town, specialisation,
       years_experience, areas_of_practice, services_offered,
       emergency_available, consultation_fee, photo_path
FROM public.veterinarian_profiles
WHERE verification_status = 'APPROVED';

REVOKE ALL ON TABLE public.veterinarian_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.veterinarian_directory TO authenticated;

CREATE OR REPLACE FUNCTION public.vet_profiles_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
