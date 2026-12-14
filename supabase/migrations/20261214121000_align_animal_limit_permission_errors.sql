CREATE OR REPLACE FUNCTION public.check_animal_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_org_id uuid;
  v_limit integer;
  v_current_count integer;
  v_plan_name text;
BEGIN
  -- Sold and deceased animals remain in the farm's records but do not consume
  -- the active herd allowance.
  IF lower(coalesce(NEW.status, '')) IN ('sold', 'deceased') THEN
    RETURN NEW;
  END IF;

  SELECT f.org_id
    INTO v_org_id
    FROM public.farms f
    WHERE f.id = NEW.farm_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'This farm must be linked to an organisation with an active subscription before animals can be added.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_active_subscription(v_org_id) THEN
    RAISE EXCEPTION 'Your farm subscription is not active. Renew or activate a plan before adding animals.'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    nullif(sp.entitlements #>> '{max_animals,limit}', '')::integer,
    sp.name
  INTO v_limit, v_plan_name
  FROM public.org_subscriptions os
  JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = v_org_id
  LIMIT 1;

  IF v_limit IS NULL THEN
    RAISE EXCEPTION 'Your subscription does not have a configured herd allowance. Please contact support.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_limit = -1 THEN
    RETURN NEW;
  END IF;

  -- The allowance belongs to the organisation, not an individual farm.
  -- Exclude the row being updated so a status/farm change is counted once.
  SELECT count(*)::integer
    INTO v_current_count
    FROM public.animals a
    JOIN public.farms f ON f.id = a.farm_id
    WHERE f.org_id = v_org_id
      AND lower(coalesce(a.status, '')) NOT IN ('sold', 'deceased')
      AND (TG_OP = 'INSERT' OR a.id <> NEW.id);

  IF v_current_count >= v_limit THEN
    RAISE EXCEPTION 'Herd limit reached: your % plan allows up to % active animals across your organisation. Upgrade your subscription or reduce the active herd to add another animal.',
      v_plan_name, v_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

