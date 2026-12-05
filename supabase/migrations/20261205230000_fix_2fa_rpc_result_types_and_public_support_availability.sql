/*
 * Fix return-type mismatches in security administration RPCs and restore
 * the intentionally public, non-sensitive support-hours status endpoint.
 */
BEGIN;

CREATE OR REPLACE FUNCTION public.get_org_members_with_2fa()
RETURNS TABLE(user_id uuid,email text,role text,org_id uuid,org_name text,two_factor_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RETURN; END IF;
  RETURN QUERY
  SELECT om.user_id,au.email::text,om.role,om.org_id,o.name::text,om.two_factor_required
  FROM public.org_memberships om
  JOIN auth.users au ON au.id=om.user_id
  JOIN public.organisations o ON o.id=om.org_id
  WHERE om.status='ACTIVE'
  ORDER BY o.name,au.email;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_farm_members_with_2fa()
RETURNS TABLE(user_id uuid,email text,role text,farm_id uuid,farm_name text,two_factor_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RETURN; END IF;
  RETURN QUERY
  SELECT fm.user_id,au.email::text,fm.role,fm.farm_id,f.name::text,fm.two_factor_required
  FROM public.farm_memberships fm
  JOIN auth.users au ON au.id=fm.user_id
  JOIN public.farms f ON f.id=fm.farm_id
  WHERE fm.status='ACTIVE'
  ORDER BY f.name,au.email;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_platform_users_with_email()
RETURNS TABLE(id uuid,user_id uuid,platform_role text,created_at timestamptz,email text,two_factor_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RETURN; END IF;
  RETURN QUERY
  SELECT pu.id,pu.user_id,pu.platform_role,pu.created_at,au.email::text,pu.two_factor_required
  FROM public.platform_users pu
  JOIN auth.users au ON au.id=pu.user_id
  ORDER BY pu.created_at;
END;
$$;

-- Public support widget receives only configured hours and availability state.
-- The function does not return tickets, users, contact details or support content.
CREATE OR REPLACE FUNCTION public.support_availability()
RETURNS TABLE(assistant_online boolean,team_online boolean,hours_start integer,hours_end integer,days text,time_zone text,override_mode text,next_open_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public
AS $$
DECLARE
  v_start integer; v_end integer; v_days text; v_tz text; v_override text;
  v_local timestamp; v_dow integer; v_hour integer; v_team boolean:=false;
  v_next timestamptz; v_day_list text[]; v_probe integer; v_candidate timestamptz;
BEGIN
  SELECT s.support_hours_start,s.support_hours_end,s.support_days,s.support_timezone,s.support_team_override
  INTO v_start,v_end,v_days,v_tz,v_override
  FROM public.site_settings s WHERE s.id=1;
  v_start:=coalesce(v_start,8); v_end:=coalesce(v_end,18);
  v_days:=coalesce(v_days,'1,2,3,4,5,6'); v_tz:=coalesce(v_tz,'Africa/Nairobi');
  v_override:=coalesce(v_override,'AUTO'); v_day_list:=string_to_array(v_days,',');
  v_local:=now() at time zone v_tz;
  v_dow:=extract(isodow from v_local)::integer;
  v_hour:=extract(hour from v_local)::integer;
  IF v_override='ONLINE' THEN v_team:=true;
  ELSIF v_override='AUTO' AND v_dow::text=ANY(v_day_list) AND v_hour>=v_start AND v_hour<v_end THEN v_team:=true;
  END IF;
  IF NOT v_team THEN
    FOR v_probe IN 0..7 LOOP
      IF extract(isodow from (v_local::date+v_probe))::integer::text=ANY(v_day_list) THEN
        v_candidate:=((v_local::date+v_probe)::timestamp+make_interval(hours=>v_start)) at time zone v_tz;
        IF v_candidate>now() THEN v_next:=v_candidate; EXIT; END IF;
      END IF;
    END LOOP;
  END IF;
  RETURN QUERY SELECT true,v_team,v_start,v_end,v_days,v_tz,v_override,v_next;
END;
$$;
GRANT EXECUTE ON FUNCTION public.support_availability() TO anon,authenticated;

COMMIT;
