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
    when lower(trim(coalesce(p_status,''))) = 'dry' then 'Dry'
    when lower(trim(coalesce(p_status,''))) in ('pregnant','in-calf','in calf')
      or coalesce(p_pregnant,false) then 'In-calf'
    when lower(trim(coalesce(p_status,''))) = 'heifer' then 'Heifer'
    when lower(trim(coalesce(p_status,''))) = 'calf' then 'Calf'
    else null
  end;
$$;

do $$
declare
  v_definition text;
  v_pattern text := $re$CASE[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'lactating' THEN 'Lactating'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'dry' THEN 'Dry'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) IN \('pregnant','in-calf','in calf'\) THEN 'In-calf'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'heifer' AND coalesce\(a\.pregnant,false\) THEN 'In-calf'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'heifer' THEN 'Heifer'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'calf' THEN 'Calf'[[:space:]]+WHEN lower\(trim\(coalesce\(a\.status,''\)\)\) = 'bull' AND lower\(coalesce\(a\.sex,'m'\)\) <> 'f' THEN 'Bull'[[:space:]]+ELSE NULL[[:space:]]+END$re$;
begin
  v_definition := pg_get_functiondef('public._execute_feed_automation(uuid,date,text)'::regprocedure);
  v_definition := regexp_replace(v_definition, v_pattern, 'public.feed_animal_target_group(a.status, a.sex, a.pregnant)', 'g');
  if v_definition = pg_get_functiondef('public._execute_feed_automation(uuid,date,text)'::regprocedure) then
    raise exception 'Could not locate the existing animal-group classifier in the automation function';
  end if;
  execute v_definition;
end;
$$;

create or replace function public.update_feed_stock_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if new.quantity <= 0 then
    raise exception 'Feed transaction quantity must be greater than zero';
  end if;
  if new.type = 'RESTOCK' then
    update public.feed_inventory
      set current_stock = current_stock + new.quantity, updated_at = now()
      where id = new.feed_inventory_id and farm_id = new.farm_id;
    get diagnostics v_updated = row_count;
  elsif new.type = 'CONSUME' then
    update public.feed_inventory
      set current_stock = current_stock - new.quantity, updated_at = now()
      where id = new.feed_inventory_id and farm_id = new.farm_id
        and current_stock >= new.quantity;
    get diagnostics v_updated = row_count;
    if v_updated = 0 then
      raise exception 'Insufficient feed stock or feed item does not belong to this farm';
    end if;
  end if;
  if v_updated = 0 then raise exception 'Feed item does not belong to this farm'; end if;
  return new;
end;
$$;

create or replace function public.update_feed_stock_on_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if new.quantity <= 0 then
    raise exception 'Feed transaction quantity must be greater than zero';
  end if;
  if old.type = 'RESTOCK' then
    update public.feed_inventory set current_stock = current_stock - old.quantity, updated_at = now()
      where id = old.feed_inventory_id and farm_id = old.farm_id;
  elsif old.type = 'CONSUME' then
    update public.feed_inventory set current_stock = current_stock + old.quantity, updated_at = now()
      where id = old.feed_inventory_id and farm_id = old.farm_id;
  end if;
  if new.type = 'RESTOCK' then
    update public.feed_inventory set current_stock = current_stock + new.quantity, updated_at = now()
      where id = new.feed_inventory_id and farm_id = new.farm_id;
    get diagnostics v_updated = row_count;
  elsif new.type = 'CONSUME' then
    update public.feed_inventory set current_stock = current_stock - new.quantity, updated_at = now()
      where id = new.feed_inventory_id and farm_id = new.farm_id and current_stock >= new.quantity;
    get diagnostics v_updated = row_count;
    if v_updated = 0 then raise exception 'Insufficient feed stock or feed item does not belong to this farm'; end if;
  end if;
  if v_updated = 0 then raise exception 'Feed item does not belong to this farm'; end if;
  return new;
end;
$$;
