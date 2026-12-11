-- Platform-wide user directory and guarded platform access removal.
-- Customer accounts remain separate from platform-admin roles.

CREATE OR REPLACE FUNCTION public.get_platform_user_directory(
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  user_id uuid,
  email text,
  phone text,
  display_name text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  email_confirmed_at timestamptz,
  is_banned boolean,
  platform_role text,
  account_types text[],
  organisations jsonb,
  farms jsonb,
  supplier jsonb,
  driver jsonb,
  veterinarian jsonb,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_platform_users() THEN
    RAISE EXCEPTION 'Only Super Admins and System Admins may view the platform user directory'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH matched AS (
    SELECT
      au.id,
      au.email::text AS email,
      au.phone::text AS phone,
      COALESCE(
        NULLIF(au.raw_user_meta_data->>'full_name', ''),
        NULLIF(au.raw_user_meta_data->>'name', ''),
        NULLIF(au.raw_user_meta_data->>'display_name', '')
      )::text AS display_name,
      au.created_at,
      au.last_sign_in_at,
      au.email_confirmed_at,
      au.banned_until,
      pu.platform_role
    FROM auth.users au
    LEFT JOIN public.platform_users pu ON pu.user_id = au.id
    WHERE au.deleted_at IS NULL
      AND (
        NULLIF(btrim(p_search), '') IS NULL
        OR COALESCE(au.email, '') ILIKE '%' || btrim(p_search) || '%'
        OR COALESCE(au.phone, '') ILIKE '%' || btrim(p_search) || '%'
        OR au.id::text ILIKE '%' || btrim(p_search) || '%'
        OR EXISTS (
          SELECT 1 FROM public.suppliers s
          WHERE s.user_id = au.id
            AND COALESCE(s.trading_name, s.legal_name, '') ILIKE '%' || btrim(p_search) || '%'
        )
        OR EXISTS (
          SELECT 1 FROM public.delivery_drivers d
          WHERE d.user_id = au.id
            AND COALESCE(d.full_name, '') ILIKE '%' || btrim(p_search) || '%'
        )
        OR EXISTS (
          SELECT 1 FROM public.veterinarian_profiles v
          WHERE v.user_id = au.id
            AND COALESCE(v.full_name, '') ILIKE '%' || btrim(p_search) || '%'
        )
        OR EXISTS (
          SELECT 1
          FROM public.org_memberships om
          JOIN public.organisations o ON o.id = om.org_id
          WHERE om.user_id = au.id
            AND o.name ILIKE '%' || btrim(p_search) || '%'
        )
        OR EXISTS (
          SELECT 1
          FROM public.farm_memberships fm
          JOIN public.farms f ON f.id = fm.farm_id
          WHERE fm.user_id = au.id
            AND f.name ILIKE '%' || btrim(p_search) || '%'
        )
      )
  ),
  enriched AS (
    SELECT
      m.*,
      COALESCE(org_data.items, '[]'::jsonb) AS org_items,
      COALESCE(farm_data.items, '[]'::jsonb) AS farm_items,
      supplier_data.item AS supplier_item,
      driver_data.item AS driver_item,
      vet_data.item AS vet_item
    FROM matched m
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object('id', o.id, 'name', o.name, 'role', om.role, 'status', om.status)
        ORDER BY o.name
      ) AS items
      FROM public.org_memberships om
      JOIN public.organisations o ON o.id = om.org_id
      WHERE om.user_id = m.id
    ) org_data ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', f.id, 'name', f.name, 'role', fm.role, 'status', fm.status,
          'organisation_name', o.name
        )
        ORDER BY f.name
      ) AS items
      FROM public.farm_memberships fm
      JOIN public.farms f ON f.id = fm.farm_id
      LEFT JOIN public.organisations o ON o.id = f.org_id
      WHERE fm.user_id = m.id
    ) farm_data ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'name', COALESCE(s.trading_name, s.legal_name), 'status', s.status,
        'supplier_type', s.supplier_type, 'county', s.county, 'town', s.town
      ) AS item
      FROM public.suppliers s
      WHERE s.user_id = m.id
      ORDER BY s.created_at DESC
      LIMIT 1
    ) supplier_data ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'name', d.full_name, 'status', d.verification_status,
        'is_active', d.is_active, 'vehicle_type', d.vehicle_type, 'availability', d.availability
      ) AS item
      FROM public.delivery_drivers d
      WHERE d.user_id = m.id
      ORDER BY d.created_at DESC
      LIMIT 1
    ) driver_data ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'name', v.full_name, 'status', v.verification_status,
        'qualification', v.qualification, 'registration_number', v.registration_number
      ) AS item
      FROM public.veterinarian_profiles v
      WHERE v.user_id = m.id
      ORDER BY v.created_at DESC
      LIMIT 1
    ) vet_data ON true
  )
  SELECT
    e.id,
    e.email,
    e.phone,
    e.display_name,
    e.created_at,
    e.last_sign_in_at,
    e.email_confirmed_at,
    (e.banned_until IS NOT NULL AND e.banned_until > now()) AS is_banned,
    e.platform_role,
    array_remove(ARRAY[
      CASE WHEN e.platform_role IS NOT NULL THEN 'PLATFORM'::text END,
      CASE WHEN jsonb_array_length(e.org_items) > 0 THEN 'ORGANISATION'::text END,
      CASE WHEN jsonb_array_length(e.farm_items) > 0 THEN 'FARM'::text END,
      CASE WHEN e.supplier_item IS NOT NULL THEN 'SUPPLIER'::text END,
      CASE WHEN e.driver_item IS NOT NULL THEN 'DRIVER'::text END,
      CASE WHEN e.vet_item IS NOT NULL THEN 'VETERINARIAN'::text END
    ], NULL)::text[],
    e.org_items,
    e.farm_items,
    e.supplier_item,
    e.driver_item,
    e.vet_item,
    count(*) OVER ()::bigint
  FROM enriched e
  ORDER BY e.created_at DESC, e.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 25), 100))
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_platform_user_directory(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_platform_user_directory(text, integer, integer) TO authenticated;

-- Platform access removal is restricted to Super Admins and System Admins.
DROP POLICY IF EXISTS delete_platform_users ON public.platform_users;
CREATE POLICY delete_platform_users
  ON public.platform_users
  FOR DELETE
  TO authenticated
  USING (public.can_manage_platform_users());

CREATE OR REPLACE FUNCTION public.remove_platform_user(p_target_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_id uuid := auth.uid();
  v_target_role text;
  v_super_admin_count integer;
BEGIN
  IF v_caller_id IS NULL OR NOT public.can_manage_platform_users() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only Super Admins and System Admins can remove platform access');
  END IF;

  IF p_target_user_id IS NULL OR p_target_user_id = v_caller_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'You cannot remove your own platform access');
  END IF;

  SELECT pu.platform_role
  INTO v_target_role
  FROM public.platform_users pu
  WHERE pu.user_id = p_target_user_id
  FOR UPDATE;

  IF v_target_role IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'This user does not have platform access');
  END IF;

  IF v_target_role = 'SUPER_ADMIN' THEN
    IF NOT public.is_super_admin() THEN
      RETURN jsonb_build_object('success', false, 'error', 'Only a Super Admin can remove another Super Admin');
    END IF;

    SELECT count(*) INTO v_super_admin_count
    FROM public.platform_users
    WHERE platform_role = 'SUPER_ADMIN';

    IF v_super_admin_count <= 1 THEN
      RETURN jsonb_build_object('success', false, 'error', 'The last Super Admin cannot be removed');
    END IF;
  END IF;

  DELETE FROM public.platform_users
  WHERE user_id = p_target_user_id;

  INSERT INTO public.platform_audit_log (user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_caller_id,
    'PLATFORM_USER_REMOVED',
    'platform_users',
    p_target_user_id,
    'Removed platform role ' || v_target_role || ' from user ' || p_target_user_id::text
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.remove_platform_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_platform_user(uuid) TO authenticated;
