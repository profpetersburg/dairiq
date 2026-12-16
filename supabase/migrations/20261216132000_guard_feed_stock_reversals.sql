create or replace function public.reverse_feed_stock_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if old.type = 'RESTOCK' then
    update public.feed_inventory
      set current_stock = current_stock - old.quantity, updated_at = now()
      where id = old.feed_inventory_id and farm_id = old.farm_id
        and current_stock >= old.quantity;
    get diagnostics v_updated = row_count;
    if v_updated = 0 then
      raise exception 'Cannot delete this restock because some of the stock has already been consumed';
    end if;
  elsif old.type = 'CONSUME' then
    update public.feed_inventory
      set current_stock = current_stock + old.quantity, updated_at = now()
      where id = old.feed_inventory_id and farm_id = old.farm_id;
  end if;
  return old;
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
      where id = old.feed_inventory_id and farm_id = old.farm_id and current_stock >= old.quantity;
    get diagnostics v_updated = row_count;
    if v_updated = 0 then
      raise exception 'Cannot edit this restock because some of the stock has already been consumed';
    end if;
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
    if v_updated = 0 then
      raise exception 'Insufficient feed stock or feed item does not belong to this farm';
    end if;
  end if;
  if v_updated = 0 then raise exception 'Feed item does not belong to this farm'; end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.feed_inventory'::regclass
      and conname = 'feed_inventory_nonnegative_stock'
  ) then
    alter table public.feed_inventory
      add constraint feed_inventory_nonnegative_stock check (current_stock >= 0) not valid;
  end if;
end;
$$;

alter table public.feed_inventory validate constraint feed_inventory_nonnegative_stock;
