-- Status-aware feed ration assignment and idempotent daily consumption automation.
ALTER TABLE public.ration_plans
  DROP CONSTRAINT IF EXISTS ration_plans_target_group_check;
ALTER TABLE public.ration_plans
  ADD CONSTRAINT ration_plans_target_group_check
  CHECK (target_group IN ('Lactating','Dry','In-calf','Heifer','Calf','Bull','All'));

CREATE TABLE IF NOT EXISTS public.feed_ration_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  target_group text NOT NULL CHECK (target_group IN ('Lactating','Dry','In-calf','Heifer','Calf','Bull')),
  ration_plan_id uuid NOT NULL REFERENCES public.ration_plans(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (farm_id, target_group)
);
ALTER TABLE public.feed_ration_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS feed_ration_assignments_select ON public.feed_ration_assignments;
CREATE POLICY feed_ration_assignments_select ON public.feed_ration_assignments
  FOR SELECT TO authenticated USING (public.user_has_farm_access(farm_id));
DROP POLICY IF EXISTS feed_ration_assignments_insert ON public.feed_ration_assignments;
CREATE POLICY feed_ration_assignments_insert ON public.feed_ration_assignments
  FOR INSERT TO authenticated WITH CHECK (
    public.user_has_farm_access(feed_ration_assignments.farm_id)
    AND EXISTS (SELECT 1 FROM public.ration_plans rp WHERE rp.id = ration_plan_id AND rp.farm_id = feed_ration_assignments.farm_id AND rp.is_active)
  );
DROP POLICY IF EXISTS feed_ration_assignments_update ON public.feed_ration_assignments;
CREATE POLICY feed_ration_assignments_update ON public.feed_ration_assignments
  FOR UPDATE TO authenticated USING (public.user_has_farm_access(feed_ration_assignments.farm_id))
  WITH CHECK (
    public.user_has_farm_access(feed_ration_assignments.farm_id)
    AND EXISTS (SELECT 1 FROM public.ration_plans rp WHERE rp.id = ration_plan_id AND rp.farm_id = feed_ration_assignments.farm_id AND rp.is_active)
  );
DROP POLICY IF EXISTS feed_ration_assignments_delete ON public.feed_ration_assignments;
CREATE POLICY feed_ration_assignments_delete ON public.feed_ration_assignments
  FOR DELETE TO authenticated USING (public.user_has_farm_access(farm_id));

CREATE TABLE IF NOT EXISTS public.feed_automation_settings (
  farm_id uuid PRIMARY KEY REFERENCES public.farms(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  schedule_time time NOT NULL DEFAULT '18:00',
  time_zone text NOT NULL DEFAULT 'Africa/Nairobi',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);
ALTER TABLE public.feed_automation_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS feed_automation_settings_select ON public.feed_automation_settings;
CREATE POLICY feed_automation_settings_select ON public.feed_automation_settings
  FOR SELECT TO authenticated USING (public.user_has_farm_access(farm_id));
DROP POLICY IF EXISTS feed_automation_settings_insert ON public.feed_automation_settings;
CREATE POLICY feed_automation_settings_insert ON public.feed_automation_settings
  FOR INSERT TO authenticated WITH CHECK (public.user_has_farm_access(farm_id));
DROP POLICY IF EXISTS feed_automation_settings_update ON public.feed_automation_settings;
CREATE POLICY feed_automation_settings_update ON public.feed_automation_settings
  FOR UPDATE TO authenticated USING (public.user_has_farm_access(farm_id))
  WITH CHECK (public.user_has_farm_access(farm_id));

CREATE TABLE IF NOT EXISTS public.feed_automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  run_date date NOT NULL,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','skipped')),
  animals_processed integer NOT NULL DEFAULT 0,
  feed_lines integer NOT NULL DEFAULT 0,
  total_cost numeric NOT NULL DEFAULT 0,
  triggered_by text NOT NULL DEFAULT 'manual',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (farm_id, run_date)
);
ALTER TABLE public.feed_automation_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS feed_automation_runs_select ON public.feed_automation_runs;
CREATE POLICY feed_automation_runs_select ON public.feed_automation_runs
  FOR SELECT TO authenticated USING (public.user_has_farm_access(farm_id));

ALTER TABLE public.feed_transactions
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS automation_run_id uuid REFERENCES public.feed_automation_runs(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS feed_transactions_automation_item_once
  ON public.feed_transactions(automation_run_id, feed_inventory_id)
  WHERE automation_run_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public._execute_feed_automation(
  p_farm_id uuid, p_run_date date, p_triggered_by text DEFAULT 'manual'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_run_id uuid;
  v_lines integer := 0;
  v_cost numeric := 0;
  v_missing text;
  v_shortage text;
BEGIN
  INSERT INTO public.feed_automation_runs(farm_id, run_date, status, triggered_by)
  VALUES (p_farm_id, p_run_date, 'completed', p_triggered_by)
  ON CONFLICT (farm_id, run_date) DO NOTHING
  RETURNING id INTO v_run_id;

  IF v_run_id IS NULL THEN
    RETURN jsonb_build_object('already_processed', true, 'run_date', p_run_date);
  END IF;

  WITH animal_groups AS (
    SELECT CASE
      WHEN lower(trim(coalesce(a.status,''))) = 'lactating' THEN 'Lactating'
      WHEN lower(trim(coalesce(a.status,''))) = 'dry' THEN 'Dry'
      WHEN lower(trim(coalesce(a.status,''))) IN ('pregnant','in-calf','in calf') THEN 'In-calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'heifer' AND coalesce(a.pregnant,false) THEN 'In-calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'heifer' THEN 'Heifer'
      WHEN lower(trim(coalesce(a.status,''))) = 'calf' THEN 'Calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'bull' AND lower(coalesce(a.sex,'m')) <> 'f' THEN 'Bull'
      ELSE NULL
    END AS target_group, count(*)::integer AS animal_count
    FROM public.animals a
    WHERE a.farm_id = p_farm_id
      AND lower(trim(coalesce(a.status,''))) NOT IN ('sold','deceased','sick')
    GROUP BY 1
  ), missing AS (
    SELECT ag.target_group
    FROM animal_groups ag
    LEFT JOIN public.feed_ration_assignments ra
      ON ra.farm_id = p_farm_id AND ra.target_group = ag.target_group
    LEFT JOIN public.ration_plans rp
      ON rp.id = ra.ration_plan_id AND rp.farm_id = p_farm_id AND rp.is_active
    WHERE ag.target_group IS NOT NULL AND rp.id IS NULL AND ag.animal_count > 0
  )
  SELECT string_agg(target_group, ', ') INTO v_missing FROM missing;

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'No active ration assigned for: %', v_missing;
  END IF;

  PERFORM 1 FROM public.feed_inventory
  WHERE farm_id = p_farm_id
  ORDER BY id FOR UPDATE;

  SELECT string_agg(fi.name || ' (need ' || round(req.required_qty,2) || ' ' || fi.unit ||
    ', available ' || round(fi.current_stock,2) || ')', '; ')
  INTO v_shortage
  FROM (
    SELECT rc.feed_inventory_id, sum(rc.quantity_per_day * ag.animal_count) AS required_qty
    FROM public.animals a
    JOIN LATERAL (SELECT CASE
      WHEN lower(trim(coalesce(a.status,''))) = 'lactating' THEN 'Lactating'
      WHEN lower(trim(coalesce(a.status,''))) = 'dry' THEN 'Dry'
      WHEN lower(trim(coalesce(a.status,''))) IN ('pregnant','in-calf','in calf') THEN 'In-calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'heifer' AND coalesce(a.pregnant,false) THEN 'In-calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'heifer' THEN 'Heifer'
      WHEN lower(trim(coalesce(a.status,''))) = 'calf' THEN 'Calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'bull' AND lower(coalesce(a.sex,'m')) <> 'f' THEN 'Bull'
      ELSE NULL END AS target_group) g ON g.target_group IS NOT NULL
    JOIN public.feed_ration_assignments ra ON ra.farm_id = p_farm_id AND ra.target_group = g.target_group
    JOIN public.ration_plans rp ON rp.id = ra.ration_plan_id AND rp.farm_id = p_farm_id AND rp.is_active
    JOIN public.ration_components rc ON rc.ration_plan_id = rp.id AND rc.farm_id = p_farm_id
    WHERE a.farm_id = p_farm_id
      AND lower(trim(coalesce(a.status,''))) NOT IN ('sold','deceased','sick')
    GROUP BY rc.feed_inventory_id
  ) req
  JOIN public.feed_inventory fi ON fi.id = req.feed_inventory_id AND fi.farm_id = p_farm_id
  WHERE fi.current_stock < req.required_qty;

  IF v_shortage IS NOT NULL THEN
    RAISE EXCEPTION 'Insufficient feed stock. No transactions were posted: %', v_shortage;
  END IF;

  PERFORM 1 FROM public.feed_inventory
  WHERE farm_id = p_farm_id
  ORDER BY id FOR UPDATE;

  WITH animal_groups AS (
    SELECT CASE
      WHEN lower(trim(coalesce(a.status,''))) = 'lactating' THEN 'Lactating'
      WHEN lower(trim(coalesce(a.status,''))) = 'dry' THEN 'Dry'
      WHEN lower(trim(coalesce(a.status,''))) IN ('pregnant','in-calf','in calf') THEN 'In-calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'heifer' AND coalesce(a.pregnant,false) THEN 'In-calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'heifer' THEN 'Heifer'
      WHEN lower(trim(coalesce(a.status,''))) = 'calf' THEN 'Calf'
      WHEN lower(trim(coalesce(a.status,''))) = 'bull' AND lower(coalesce(a.sex,'m')) <> 'f' THEN 'Bull'
      ELSE NULL END AS target_group, count(*)::integer AS animal_count
    FROM public.animals a
    WHERE a.farm_id = p_farm_id
      AND lower(trim(coalesce(a.status,''))) NOT IN ('sold','deceased','sick')
    GROUP BY 1
  ), requirements AS (
    SELECT rc.feed_inventory_id, sum(rc.quantity_per_day * ag.animal_count) AS quantity
    FROM animal_groups ag
    JOIN public.feed_ration_assignments ra ON ra.farm_id = p_farm_id AND ra.target_group = ag.target_group
    JOIN public.ration_plans rp ON rp.id = ra.ration_plan_id AND rp.farm_id = p_farm_id AND rp.is_active
    JOIN public.ration_components rc ON rc.ration_plan_id = rp.id AND rc.farm_id = p_farm_id
    WHERE ag.target_group IS NOT NULL
    GROUP BY rc.feed_inventory_id
  )
  INSERT INTO public.feed_transactions(
    feed_inventory_id, farm_id, type, quantity, date, notes, source, automation_run_id
  )
  SELECT r.feed_inventory_id, p_farm_id, 'CONSUME', r.quantity, p_run_date,
    'Automated ration consumption · ' || p_run_date::text, 'ration_automation', v_run_id
  FROM requirements r;

  SELECT count(*)::integer, coalesce(sum(ag.animal_count),0)::integer
  INTO v_lines, v_animals
  FROM public.feed_transactions ft
  JOIN public.feed_inventory fi ON fi.id = ft.feed_inventory_id
  CROSS JOIN LATERAL (SELECT 1) x
  WHERE ft.automation_run_id = v_run_id;

  SELECT coalesce(sum(ft.quantity * fi.cost_per_unit),0)
  INTO v_cost
  FROM public.feed_transactions ft
  JOIN public.feed_inventory fi ON fi.id = ft.feed_inventory_id
  WHERE ft.automation_run_id = v_run_id;

  UPDATE public.feed_automation_runs
  SET animals_processed = (
    SELECT count(*)::integer FROM public.animals
    WHERE farm_id = p_farm_id AND lower(trim(coalesce(status,''))) NOT IN ('sold','deceased','sick')
  ),
  feed_lines = v_lines, total_cost = v_cost
  WHERE id = v_run_id;

  RETURN jsonb_build_object('already_processed',false,'run_id',v_run_id,
    'animals_processed',(SELECT animals_processed FROM public.feed_automation_runs WHERE id=v_run_id),
    'feed_lines',v_lines,'total_cost',v_cost,'run_date',p_run_date);
END;
$$;

CREATE OR REPLACE FUNCTION public.run_daily_feed_automation(p_farm_id uuid, p_run_date date DEFAULT CURRENT_DATE)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.user_has_farm_access(p_farm_id) THEN
    RAISE EXCEPTION 'Farm access required';
  END IF;
  RETURN public._execute_feed_automation(p_farm_id, p_run_date, 'manual');
END;
$$;

CREATE OR REPLACE FUNCTION public.process_due_feed_automation()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT s.farm_id, (now() AT TIME ZONE s.time_zone)::date AS local_date
    FROM public.feed_automation_settings s
    WHERE s.enabled
      AND (now() AT TIME ZONE s.time_zone)::time >= s.schedule_time
      AND NOT EXISTS (
        SELECT 1 FROM public.feed_automation_runs fr
        WHERE fr.farm_id = s.farm_id
          AND fr.run_date = (now() AT TIME ZONE s.time_zone)::date
      )
  LOOP
    BEGIN
      PERFORM public._execute_feed_automation(r.farm_id, r.local_date, 'scheduled');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Feed automation failed for farm % on %: %', r.farm_id, r.local_date, SQLERRM;
    END;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public._execute_feed_automation(uuid,date,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.process_due_feed_automation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_due_feed_automation() TO postgres;
REVOKE ALL ON FUNCTION public.run_daily_feed_automation(uuid,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_daily_feed_automation(uuid,date) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'dairiq-feed-automation';
    PERFORM cron.schedule('dairiq-feed-automation', '*/15 * * * *',
      'SELECT public.process_due_feed_automation();');
  END IF;
END $$;
