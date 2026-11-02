/*
# Add age_months and reference columns to insurance_application_animals

1. Modified Tables
- `insurance_application_animals`: add `age_months` (integer) for animal age at application time,
  and `reference` (text) for linking to DairiQ livestock record name/tag.
  The existing `animal_id` already links to the animals table; `reference` stores the
  user-friendly reference label shown on the Geminia form.
2. Security
- No policy changes. Existing RLS policies already cover the new columns.
*/

ALTER TABLE public.insurance_application_animals
  ADD COLUMN IF NOT EXISTS age_months integer,
  ADD COLUMN IF NOT EXISTS reference text DEFAULT '';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_application_animals TO authenticated, service_role;
