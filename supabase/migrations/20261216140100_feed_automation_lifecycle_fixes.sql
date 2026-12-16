create or replace function public.feed_animal_target_group(p_status text, p_sex text, p_pregnant boolean)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when lower(trim(coalesce(p_status,''))) = 'bull' then 'Bull'
    when lower(trim(coalesce(p_status,''))) in ('lactating','milking','in milk') then 'Lactating'
    when lower(trim(coalesce(p_status,''))) in ('pregnant','in-calf','in calf')
      or coalesce(p_pregnant,false) then 'In-calf'
    when lower(trim(coalesce(p_status,''))) = 'dry' then 'Dry'
    when lower(trim(coalesce(p_status,''))) = 'heifer' then 'Heifer'
    when lower(trim(coalesce(p_status,''))) = 'calf' then 'Calf'
    when lower(trim(coalesce(p_sex,''))) in ('m','male') then 'Bull'
    else null
  end;
$$;


do $$
declare
  v_definition text;
  v_pattern text := $re$CASE[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'lactating' THEN 'Lactating'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'dry' THEN 'Dry'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) IN \('pregnant','in-calf','in calf'\) THEN 'In-calf'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'heifer' AND coalesce\(a\.pregnant,false\) THEN 'In-calf'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'heifer' THEN 'Heifer'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'calf' THEN 'Calf'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'bull' AND lower\(coalesce\(a\.sex,'m'\)\) <> 'f' THEN 'Bull'[[:space:]]+ELSE NULL[[:space:]]+END$re$;
begin
  v_definition := pg_get_functiondef('public._execute_feed_automation(uuid,date,text)'::regprocedure);
  if position('public.feed_animal_target_group(a.status, a.sex, a.pregnant)' in v_definition) = 0 then
    v_definition := regexp_replace(v_definition, v_pattern, 'public.feed_animal_target_group(a.status, a.sex, a.pregnant)', 'g');
    if v_definition = pg_get_functiondef('public._execute_feed_automation(uuid,date,text)'::regprocedure) then
      raise exception 'Could not locate the existing animal-group classifier in the automation function';
    end if;
    execute v_definition;
  end if;
end;
$$;

do $$
declare
  v_definition text;
  v_original text;
begin
  v_definition := pg_get_functiondef('public._execute_feed_automation(uuid,date,text)'::regprocedure);
  v_original := v_definition;
  v_definition := replace(
    v_definition,
    $old$WHERE a.farm_id = p_farm_id
      AND lower(trim(coalesce(a.status,''))) NOT IN ('sold','deceased','sick')$old$,
    $new$WHERE a.farm_id = p_farm_id
      AND a.sold_date IS NULL AND a.deceased_date IS NULL
      AND lower(trim(coalesce(a.status,''))) NOT IN ('sold','deceased','sick')$new$
  );
  v_definition := replace(
    v_definition,
    $old$WHERE farm_id = p_farm_id AND lower(trim(coalesce(status,''))) NOT IN ('sold','deceased','sick')$old$,
    $new$WHERE farm_id = p_farm_id AND sold_date IS NULL AND deceased_date IS NULL
      AND lower(trim(coalesce(status,''))) NOT IN ('sold','deceased','sick')$new$
  );
  if v_definition <> v_original then
    execute v_definition;
  elsif position('sold_date IS NULL' in v_original) = 0
     OR position('deceased_date IS NULL' in v_original) = 0 then
    raise exception 'No animal eligibility filters were updated';
  end if;
end;
$$;
