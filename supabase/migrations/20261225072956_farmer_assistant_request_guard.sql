-- Farmer assistant guard: authenticated farm members only; one atomic entitlement
-- consumption per accepted request, with bounded model request throughput.
CREATE SCHEMA IF NOT EXISTS farmer_assistant;
REVOKE ALL ON SCHEMA farmer_assistant FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE farmer_assistant.request_window (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count BETWEEN 1 AND 8)
);
ALTER TABLE farmer_assistant.request_window ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON farmer_assistant.request_window FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.reserve_farmer_assistant_request(p_farm_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  actor uuid := auth.uid();
  sid text := auth.jwt()->>'session_id';
  org uuid;
  farm_role text;
  window_at timestamptz := date_trunc('minute',now());
  reserved integer;
  quota jsonb;
BEGIN
  IF actor IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR sid IS NULL OR sid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN RETURN jsonb_build_object('allowed',false,'reason','authentication_required'); END IF;
  -- Check the actual Auth session so a revoked or foreign session cannot
  -- continue reading data merely because an old access token has not expired.
  IF NOT EXISTS (
    SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
    WHERE s.id=sid::uuid AND s.user_id=actor
      AND (s.not_after IS NULL OR s.not_after>now())
      AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous,false)
      AND (u.banned_until IS NULL OR u.banned_until<=now())
  ) THEN RETURN jsonb_build_object('allowed',false,'reason','authentication_required'); END IF;
  -- Explicit membership/legacy owner check; a platform support session is not
  -- permission to send a customer's farm questions to an AI service.
  SELECT f.org_id, CASE WHEN f.user_id=actor THEN 'FARM_OWNER' ELSE fm.role END
    INTO org,farm_role
  FROM public.farms f
  LEFT JOIN public.farm_memberships fm ON fm.farm_id=f.id AND fm.user_id=actor AND fm.status='ACTIVE'
  WHERE f.id=p_farm_id AND (f.user_id=actor OR fm.user_id IS NOT NULL)
  LIMIT 1;
  IF org IS NULL OR farm_role IS NULL THEN
    RETURN jsonb_build_object('allowed',false,'reason','farm_access_required');
  END IF;
  IF NOT public.has_active_subscription(org) THEN
    RETURN jsonb_build_object('allowed',false,'reason','subscription_required');
  END IF;
  INSERT INTO farmer_assistant.request_window AS w(user_id,window_start,request_count)
  VALUES(actor,window_at,1)
  ON CONFLICT(user_id) DO UPDATE SET
    window_start=excluded.window_start,
    request_count=CASE WHEN w.window_start=excluded.window_start THEN w.request_count+1 ELSE 1 END
  WHERE w.window_start<excluded.window_start OR (w.window_start=excluded.window_start AND w.request_count<8)
  RETURNING request_count INTO reserved;
  IF NOT FOUND THEN RETURN jsonb_build_object('allowed',false,'reason','rate_limit'); END IF;
  quota:=public.consume_org_entitlement(org,'ai_assistant',1);
  IF coalesce((quota->>'allowed')::boolean,false) IS NOT TRUE THEN
    RETURN jsonb_build_object('allowed',false,'reason','plan_limit');
  END IF;
  RETURN jsonb_build_object('allowed',true,
    'finance_allowed',farm_role IN ('FARM_OWNER','FARM_ADMIN','ACCOUNTANT'),
    'draft_allowed',farm_role IN ('FARM_OWNER','FARM_ADMIN','FARM_MANAGER','STAFF'),
    'remaining',quota->'remaining');
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_farmer_assistant_request(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.reserve_farmer_assistant_request(uuid) TO authenticated;
