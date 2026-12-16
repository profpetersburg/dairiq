-- Keep UI and database animal grouping aligned. Lifecycle status takes precedence
-- over sex so male calves remain calves; lactating pregnant cows remain lactating.
CREATE OR REPLACE FUNCTION public.feed_animal_target_group(
  p_status text,
  p_sex text,
  p_pregnant boolean
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN lower(trim(coalesce(p_status, ''))) = 'bull' THEN 'Bull'
    WHEN lower(trim(coalesce(p_status, ''))) IN ('lactating', 'milking', 'in milk') THEN 'Lactating'
    WHEN lower(trim(coalesce(p_status, ''))) IN ('pregnant', 'in-calf', 'in calf')
      OR coalesce(p_pregnant, false) THEN 'In-calf'
    WHEN lower(trim(coalesce(p_status, ''))) = 'dry' THEN 'Dry'
    WHEN lower(trim(coalesce(p_status, ''))) = 'heifer' THEN 'Heifer'
    WHEN lower(trim(coalesce(p_status, ''))) = 'calf' THEN 'Calf'
    WHEN lower(trim(coalesce(p_sex, ''))) IN ('m', 'male') THEN 'Bull'
    ELSE NULL
  END;
$$;
