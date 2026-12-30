/*
# Lock down consultation records and vet profile review fields

1. Security — `vet_consultations`
- The UPDATE policy allowed any subscribed farm member (not only the attending vet) to
  write every column, including clinical `findings`, `status`, the assigned
  `veterinarian_user_id` and the `entered_in_error_*` correction trail.
- All legitimate changes run through the `save_vet_consultation` and
  `mark_vet_consultation_entered_in_error` functions, so direct client UPDATE is revoked
  and the UPDATE policy removed. INSERT is re-granted only on the five columns the
  scheduling screen sends.

2. Security — `veterinarian_profiles`
- Every column was insertable and updatable by the applicant, letting a vet forge
  `reviewed_by`, `reviewed_at`, `review_notes` and clear `rejection_reason` on their own
  application. The `anon` role additionally held write privileges with no policy.
- Re-grants INSERT/UPDATE only on the profile fields the onboarding form submits, so the
  verification decision stays in administrator hands (the `submit_vet_application` and
  review functions run with definer rights).
*/

REVOKE INSERT, UPDATE ON public.vet_consultations FROM anon, authenticated;
DROP POLICY IF EXISTS "vet_consultations_update" ON public.vet_consultations;
DROP POLICY IF EXISTS "update_vet_consultations" ON public.vet_consultations;

GRANT INSERT (
  farm_id, veterinarian_user_id, animal_id, scheduled_at, reason
) ON public.vet_consultations TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.veterinarian_profiles FROM anon, authenticated;

GRANT INSERT (
  user_id, full_name, photo_path, phone, country, county, sub_county, town,
  registration_number, qualification, institution, year_of_qualification,
  specialisation, years_experience, areas_of_practice, bio, services_offered,
  preferred_locations, consultation_fee, emergency_available, availability_hours,
  updated_at
) ON public.veterinarian_profiles TO authenticated;

GRANT UPDATE (
  full_name, photo_path, phone, country, county, sub_county, town,
  registration_number, qualification, institution, year_of_qualification,
  specialisation, years_experience, areas_of_practice, bio, services_offered,
  preferred_locations, consultation_fee, emergency_available, availability_hours,
  updated_at
) ON public.veterinarian_profiles TO authenticated;
