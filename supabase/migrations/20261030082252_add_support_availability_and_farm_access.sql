-- Support availability: who is reachable, and when.
--
-- The assistant answers at any hour, but a person does not. Rather than hard-code
-- "business hours" in the widget, both facts are derived here from settings an
-- administrator controls, so the status shown to a supplier, driver or farmer is
-- the status that is actually true.

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS support_hours_start integer NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS support_hours_end integer NOT NULL DEFAULT 18,
  ADD COLUMN IF NOT EXISTS support_days text NOT NULL DEFAULT '1,2,3,4,5,6',
  ADD COLUMN IF NOT EXISTS support_timezone text NOT NULL DEFAULT 'Africa/Nairobi',
  ADD COLUMN IF NOT EXISTS support_team_override text NOT NULL DEFAULT 'AUTO';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'site_settings_support_hours_check'
  ) THEN
    ALTER TABLE public.site_settings
      ADD CONSTRAINT site_settings_support_hours_check
      CHECK (support_hours_start >= 0 AND support_hours_end <= 24 AND support_hours_start < support_hours_end);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'site_settings_support_days_check'
  ) THEN
    ALTER TABLE public.site_settings
      ADD CONSTRAINT site_settings_support_days_check
      CHECK (support_days ~ '^[1-7](,[1-7])*$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'site_settings_support_override_check'
  ) THEN
    ALTER TABLE public.site_settings
      ADD CONSTRAINT site_settings_support_override_check
      CHECK (support_team_override IN ('AUTO', 'ONLINE', 'OFFLINE'));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Availability
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_availability()
RETURNS TABLE(
  assistant_online boolean,
  team_online boolean,
  hours_start integer,
  hours_end integer,
  days text,
  time_zone text,
  override_mode text,
  next_open_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_start integer;
  v_end integer;
  v_days text;
  v_tz text;
  v_override text;
  v_local timestamp;
  v_dow integer;
  v_hour integer;
  v_team boolean := false;
  v_next timestamptz;
  v_day_list text[];
  v_probe integer;
  v_candidate timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to check support availability'
      USING ERRCODE = '42501';
  END IF;

  SELECT s.support_hours_start, s.support_hours_end, s.support_days,
         s.support_timezone, s.support_team_override
    INTO v_start, v_end, v_days, v_tz, v_override
  FROM site_settings s WHERE s.id = 1;

  v_start := COALESCE(v_start, 8);
  v_end := COALESCE(v_end, 18);
  v_days := COALESCE(v_days, '1,2,3,4,5,6');
  v_tz := COALESCE(v_tz, 'Africa/Nairobi');
  v_override := COALESCE(v_override, 'AUTO');
  v_day_list := string_to_array(v_days, ',');

  v_local := now() AT TIME ZONE v_tz;
  v_dow := EXTRACT(ISODOW FROM v_local)::integer;
  v_hour := EXTRACT(HOUR FROM v_local)::integer;

  IF v_override = 'ONLINE' THEN
    v_team := true;
  ELSIF v_override = 'AUTO'
        AND v_dow::text = ANY(v_day_list)
        AND v_hour >= v_start
        AND v_hour < v_end THEN
    v_team := true;
  END IF;

  -- Only meaningful while the team is away: the next moment someone is back.
  IF NOT v_team THEN
    FOR v_probe IN 0..7 LOOP
      IF EXTRACT(ISODOW FROM (v_local::date + v_probe))::integer::text = ANY(v_day_list) THEN
        v_candidate := ((v_local::date + v_probe)::timestamp + make_interval(hours => v_start))
          AT TIME ZONE v_tz;
        IF v_candidate > now() THEN
          v_next := v_candidate;
          EXIT;
        END IF;
      END IF;
    END LOOP;
  END IF;

  RETURN QUERY SELECT true, v_team, v_start, v_end, v_days, v_tz, v_override, v_next;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_availability() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_availability() TO authenticated;

-- ---------------------------------------------------------------------------
-- Setting the hours
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_support_hours(
  p_hours_start integer,
  p_hours_end integer,
  p_days text,
  p_time_zone text DEFAULT 'Africa/Nairobi',
  p_override_mode text DEFAULT 'AUTO'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only DairiQ administrators can change support hours'
      USING ERRCODE = '42501';
  END IF;

  IF p_hours_start IS NULL OR p_hours_end IS NULL
     OR p_hours_start < 0 OR p_hours_end > 24 OR p_hours_start >= p_hours_end THEN
    RAISE EXCEPTION 'Support hours must be a valid range within a single day'
      USING ERRCODE = '22023';
  END IF;

  IF p_days IS NULL OR p_days !~ '^[1-7](,[1-7])*$' THEN
    RAISE EXCEPTION 'Choose at least one day of the week' USING ERRCODE = '22023';
  END IF;

  IF p_override_mode NOT IN ('AUTO', 'ONLINE', 'OFFLINE') THEN
    RAISE EXCEPTION 'Unknown availability mode' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM pg_timezone_names WHERE name = p_time_zone;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown time zone' USING ERRCODE = '22023';
  END IF;

  UPDATE site_settings SET
    support_hours_start = p_hours_start,
    support_hours_end = p_hours_end,
    support_days = p_days,
    support_timezone = p_time_zone,
    support_team_override = p_override_mode,
    updated_at = now(),
    updated_by = auth.uid()
  WHERE id = 1;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.set_support_hours(integer, integer, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_support_hours(integer, integer, text, text, text)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- Farmers reach support too, and are labelled as such
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.support_open_conversation()
RETURNS support_conversations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row support_conversations;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to contact support' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM support_conversations
  WHERE requester_user_id = v_uid AND status NOT IN ('RESOLVED', 'CLOSED')
  ORDER BY created_at DESC
  LIMIT 1;
  IF FOUND THEN RETURN v_row; END IF;

  v_role := CASE
    WHEN current_supplier_id() IS NOT NULL THEN 'SUPPLIER'
    WHEN current_driver_id() IS NOT NULL THEN 'DRIVER'
    WHEN EXISTS (
      SELECT 1 FROM farm_memberships fm
      WHERE fm.user_id = v_uid AND fm.status = 'ACTIVE'
    ) THEN 'FARM'
    ELSE 'OTHER'
  END;

  INSERT INTO support_conversations (requester_user_id, requester_role)
  VALUES (v_uid, v_role)
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.support_open_conversation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_open_conversation() TO authenticated;
