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
  if v_definition = v_original then
    raise exception 'No animal eligibility filters were updated';
  end if;
  execute v_definition;
end;
$$;
