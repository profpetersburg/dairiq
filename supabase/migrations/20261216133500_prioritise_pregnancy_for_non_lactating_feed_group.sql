create or replace function public.feed_animal_target_group(p_status text, p_sex text, p_pregnant boolean)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when lower(trim(coalesce(p_sex,''))) in ('m','male','bull')
      or lower(trim(coalesce(p_status,''))) = 'bull' then 'Bull'
    when lower(trim(coalesce(p_status,''))) in ('lactating','milking','in milk') then 'Lactating'
    when lower(trim(coalesce(p_status,''))) in ('pregnant','in-calf','in calf')
      or coalesce(p_pregnant,false) then 'In-calf'
    when lower(trim(coalesce(p_status,''))) = 'dry' then 'Dry'
    when lower(trim(coalesce(p_status,''))) = 'heifer' then 'Heifer'
    when lower(trim(coalesce(p_status,''))) = 'calf' then 'Calf'
    else null
  end;
$$;
