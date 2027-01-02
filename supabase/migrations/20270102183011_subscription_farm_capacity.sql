-- Plan farm limits are a lifetime organisation capacity, not a periodic quota.
CREATE OR REPLACE FUNCTION public.subscription_farm_limit(p_entitlements jsonb)
RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE e jsonb; v text;
BEGIN
 e:=coalesce(p_entitlements->'max_farms',p_entitlements->'maxf_arms',p_entitlements->'farm',p_entitlements->'farms',p_entitlements->'multi_farm');
 IF e IS NULL OR e->>'enabled' IS DISTINCT FROM 'true' THEN RETURN 1; END IF;
 v:=e->>'limit';
 IF v IS NULL OR v !~ '^(-1|[0-9]{1,9})$' THEN RETURN 1; END IF;
 RETURN v::integer;
END; $$;
REVOKE ALL ON FUNCTION public.subscription_farm_limit(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.subscription_farm_limit(jsonb) TO service_role;
INSERT INTO public.subscription_entitlement_definitions(entitlement_key,display_name,description,entitlement_type,unit,default_period,is_active)
VALUES('max_farms','Farm allowance','Maximum number of farms in the subscribed organisation.','LIMIT','farms','LIFETIME',true)
ON CONFLICT(entitlement_key) DO UPDATE SET display_name=excluded.display_name,description=excluded.description,entitlement_type=excluded.entitlement_type,unit=excluded.unit,default_period=excluded.default_period,is_active=true;
UPDATE public.subscription_entitlement_definitions SET is_active=false WHERE entitlement_key='multi_farm';
-- Respect already-configured aliases and custom plans. Fill missing standard tier
-- settings from production's established allowances; unconfigured custom plans allow one farm.
UPDATE public.subscription_plans p
SET entitlements=(coalesce(p.entitlements,'{}'::jsonb)-ARRAY['maxf_arms','farm','farms','multi_farm']) ||
 jsonb_build_object('max_farms',jsonb_build_object('enabled',true,'limit',
 CASE WHEN p.entitlements ?| ARRAY['max_farms','maxf_arms','farm','farms','multi_farm'] THEN public.subscription_farm_limit(p.entitlements)
 ELSE CASE lower(p.name) WHEN 'growth' THEN 2 WHEN 'professional' THEN 5 WHEN 'enterprise' THEN -1 ELSE 1 END END,
 'unit','farms','period','LIFETIME'));
CREATE OR REPLACE FUNCTION public.get_org_farm_capacity(p_org_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer; lim integer; plan_name text; can_manage boolean; active boolean; org_status text;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.org_memberships m WHERE m.org_id=p_org_id AND m.user_id=auth.uid() AND m.status='ACTIVE') THEN
   RETURN jsonb_build_object('org_id',p_org_id,'can_manage',false,'can_add',false);
 END IF;
 SELECT status INTO org_status FROM public.organisations WHERE id=p_org_id;
 SELECT EXISTS(SELECT 1 FROM public.org_memberships m WHERE m.org_id=p_org_id AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('ORG_OWNER','ORG_ADMIN')) INTO can_manage;
 SELECT count(*)::integer INTO n FROM public.farms WHERE org_id=p_org_id;
 SELECT p.name,public.subscription_farm_limit(p.entitlements) INTO plan_name,lim
 FROM public.org_subscriptions s JOIN public.subscription_plans p ON p.id=s.plan_id AND p.is_active WHERE s.org_id=p_org_id;
 active:=coalesce(org_status='ACTIVE' AND public.has_active_subscription(p_org_id) AND lim IS NOT NULL,false);
 RETURN jsonb_build_object('org_id',p_org_id,'can_manage',can_manage,'active_farms',n,'max_farms',lim,'plan_name',plan_name,
 'has_access',active,'can_add',can_manage AND active AND (lim=-1 OR n<lim));
END; $$;
REVOKE ALL ON FUNCTION public.get_org_farm_capacity(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_org_farm_capacity(uuid) TO authenticated,service_role;
-- Keep first-farm bootstrap and signup recovery, but never mint a second
-- self-service organisation to evade the current subscription allowance.
CREATE OR REPLACE FUNCTION public.guard_self_service_organisation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
   IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN RAISE EXCEPTION 'Organisation ownership changes require support.' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.owner_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Organisation owner must match the signed-in user.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('farm-org:'||auth.uid()::text,0));
 IF EXISTS(SELECT 1 FROM public.organisations o WHERE o.owner_user_id=auth.uid()) THEN
  RAISE EXCEPTION 'Use your existing organisation and subscription to add farms.' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.guard_self_service_organisation() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_self_service_organisation BEFORE INSERT OR UPDATE OF owner_user_id ON public.organisations
FOR EACH ROW EXECUTE FUNCTION public.guard_self_service_organisation();
CREATE OR REPLACE FUNCTION public.auto_create_org_for_farm()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidates uuid[]; n integer; lim integer; org_status text;
BEGIN
 IF auth.uid() IS NULL THEN
  -- Existing trusted import/admin pathway (not callable by signed-in clients).
  IF NEW.org_id IS NULL THEN
   INSERT INTO public.organisations(name,owner_user_id,country,currency) VALUES(NEW.name||' Organisation',NEW.user_id,NEW.country,NEW.currency) RETURNING id INTO NEW.org_id;
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Farm owner must match the signed-in user.' USING ERRCODE='42501'; END IF;
 IF NEW.org_id IS NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('farm-org:'||auth.uid()::text,0));
  SELECT array_agg(id ORDER BY id) INTO candidates FROM public.organisations WHERE owner_user_id=auth.uid() AND status='ACTIVE';
  IF coalesce(cardinality(candidates),0)>1 THEN RAISE EXCEPTION 'Select an existing organisation before adding a farm.' USING ERRCODE='42501'; END IF;
  IF cardinality(candidates)=1 THEN NEW.org_id:=candidates[1];
  ELSE INSERT INTO public.organisations(name,owner_user_id,country,currency) VALUES(NEW.name||' Organisation',NEW.user_id,NEW.country,NEW.currency) RETURNING id INTO NEW.org_id;
  END IF;
 END IF;
 -- Serialize against concurrent additions, herd writes and plan changes.
 SELECT status INTO org_status FROM public.organisations WHERE id=NEW.org_id FOR UPDATE;
 IF org_status IS DISTINCT FROM 'ACTIVE' OR NOT EXISTS(SELECT 1 FROM public.org_memberships m WHERE m.org_id=NEW.org_id AND m.user_id=auth.uid() AND m.status='ACTIVE' AND m.role IN ('ORG_OWNER','ORG_ADMIN')) THEN
  RAISE EXCEPTION 'Only an active organisation owner or admin can add a farm.' USING ERRCODE='42501';
 END IF;
 SELECT public.subscription_farm_limit(p.entitlements) INTO lim FROM public.org_subscriptions s JOIN public.subscription_plans p ON p.id=s.plan_id AND p.is_active WHERE s.org_id=NEW.org_id;
 IF lim IS NULL OR NOT public.has_active_subscription(NEW.org_id) THEN RAISE EXCEPTION 'Choose or renew an eligible subscription before adding farms.' USING ERRCODE='42501'; END IF;
 SELECT count(*)::integer INTO n FROM public.farms WHERE org_id=NEW.org_id;
 IF lim<>-1 AND n>=lim THEN RAISE EXCEPTION 'Farm allowance reached (% of %). Choose an eligible plan with more farms.',n,lim USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
-- Prevent a client from bypassing capacity by moving/re-owning an existing farm.
CREATE OR REPLACE FUNCTION public.guard_farm_subscription_move()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NOT NULL AND (NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
 RAISE EXCEPTION 'Farm transfers require support.' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.guard_farm_subscription_move() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_farm_subscription_move BEFORE UPDATE OF org_id,user_id ON public.farms FOR EACH ROW EXECUTE FUNCTION public.guard_farm_subscription_move();
-- An organisation owner must be able to see farms created by their delegated org admin.
CREATE OR REPLACE FUNCTION public.provision_org_owner_new_farm()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NOT NULL THEN
  INSERT INTO public.farm_memberships(farm_id,user_id,role,status)
  SELECT NEW.id,o.owner_user_id,'FARM_OWNER','ACTIVE' FROM public.organisations o
  WHERE o.id=NEW.org_id AND o.owner_user_id<>NEW.user_id ON CONFLICT (farm_id,user_id) DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.provision_org_owner_new_farm() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER provision_org_owner_new_farm AFTER INSERT ON public.farms FOR EACH ROW EXECUTE FUNCTION public.provision_org_owner_new_farm();
CREATE OR REPLACE FUNCTION public.subscription_plan_decision(p_org_id uuid, p_plan_id uuid, p_billing_cycle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_target public.subscription_plans%ROWTYPE;
  v_current public.subscription_plans%ROWTYPE;
  v_sub public.org_subscriptions%ROWTYPE;
  v_count integer; v_limit integer; v_old_limit integer;
  v_farms integer; v_farm_limit integer; v_old_farm_limit integer;
  v_action text := 'activate';
  v_cycle text := lower(coalesce(p_billing_cycle,''));
BEGIN
  IF v_cycle NOT IN ('monthly','annual') THEN
    RETURN jsonb_build_object('eligible',false,'error','Select a valid billing cycle.');
  END IF;
  SELECT * INTO v_target FROM public.subscription_plans WHERE id=p_plan_id AND is_active;
  IF NOT FOUND THEN RETURN jsonb_build_object('eligible',false,'error','Selected plan is not available.'); END IF;
  IF v_target.monthly_price IS NULL OR v_target.annual_price IS NULL OR v_target.monthly_price<0 OR v_target.annual_price<0 THEN
    RETURN jsonb_build_object('eligible',false,'error','Plan pricing needs attention. Please contact support.');
  END IF;
  v_limit := public.subscription_herd_limit(v_target.entitlements);
  SELECT count(*)::integer INTO v_count FROM public.animals a JOIN public.farms f ON f.id=a.farm_id
    WHERE f.org_id=p_org_id AND lower(coalesce(a.status,'')) NOT IN ('sold','deceased');
  IF v_limit IS NULL THEN RETURN jsonb_build_object('eligible',false,'active_animals',v_count,'max_animals',null,'error','Plan herd allowance is not configured. Please contact support.'); END IF;
  IF v_limit <> -1 AND v_count > v_limit THEN
    RETURN jsonb_build_object('eligible',false,'active_animals',v_count,'max_animals',v_limit,
      'error',format('Your organisation has %s active animals. This plan allows %s. Choose a plan that covers your herd.',v_count,v_limit));
  END IF;
  v_farm_limit:=public.subscription_farm_limit(v_target.entitlements);
  SELECT count(*)::integer INTO v_farms FROM public.farms WHERE org_id=p_org_id;
  IF v_farm_limit<>-1 AND v_farms>v_farm_limit THEN
    RETURN jsonb_build_object('eligible',false,'active_farms',v_farms,'max_farms',v_farm_limit,'error',format('Your organisation has %s farms. This plan allows %s. Choose a plan that covers your farms.',v_farms,v_farm_limit));
  END IF;
  SELECT * INTO v_sub FROM public.org_subscriptions WHERE org_id=p_org_id;
  IF FOUND AND v_sub.plan_id IS DISTINCT FROM p_plan_id AND v_sub.status IN ('ACTIVE','CANCELLED')
     AND v_sub.paid_through_at > now() THEN
    SELECT * INTO v_current FROM public.subscription_plans WHERE id=v_sub.plan_id;
    IF FOUND AND (v_current.monthly_price>0 OR v_current.annual_price>0) THEN
      v_old_limit:=public.subscription_herd_limit(v_current.entitlements);
      v_old_farm_limit:=public.subscription_farm_limit(v_current.entitlements);
      IF v_old_limit IS NULL THEN RETURN jsonb_build_object('eligible',false,'active_animals',v_count,'max_animals',v_limit,'error','Current plan herd allowance needs attention. Please contact support.'); END IF;
      IF (v_farm_limit<>-1 AND (v_old_farm_limit=-1 OR v_farm_limit<v_old_farm_limit))
         OR (v_limit <> -1 AND (v_old_limit=-1 OR v_limit<v_old_limit))
         OR (v_limit=v_old_limit AND
              CASE WHEN v_cycle='annual' THEN v_target.annual_price/12 ELSE v_target.monthly_price END <
              CASE WHEN v_sub.billing_cycle='annual' THEN v_current.annual_price/12 ELSE v_current.monthly_price END)
         OR (v_target.monthly_price=0 AND v_target.annual_price=0) THEN
        v_action:='schedule';
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('eligible',true,'action',v_action,'active_animals',v_count,'max_animals',v_limit,'active_farms',v_farms,'max_farms',v_farm_limit);
END;
$function$
;

REVOKE ALL ON FUNCTION public.subscription_plan_decision(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.subscription_plan_decision(uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_platform_entitlement_usage(p_plan_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(org_id uuid, organisation_name text, plan_id uuid, plan_name text, entitlement_key text, display_name text, used bigint, configured_limit bigint, unit text, reset_period text, period_start timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin access is required.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    os.org_id,
    o.name::text,
    sp.id,
    sp.name::text,
    u.entitlement_key,
    COALESCE(d.display_name, replace(u.entitlement_key, '_', ' '))::text,
    u.usage_count,
    NULLIF(ent.value->>'limit', '')::bigint,
    COALESCE(NULLIF(ent.value->>'unit', ''), d.unit, '')::text,
    upper(COALESCE(ent.value->>'period', 'MONTH'))::text,
    u.period_start
  FROM public.org_subscriptions os
  JOIN public.organisations o ON o.id = os.org_id
  JOIN public.subscription_plans sp ON sp.id = os.plan_id
  CROSS JOIN LATERAL jsonb_each(COALESCE(sp.entitlements, '{}'::jsonb)) ent
  JOIN public.org_entitlement_usage u
    ON u.org_id = os.org_id
   AND u.entitlement_key = ent.key
  LEFT JOIN public.subscription_entitlement_definitions d
    ON d.entitlement_key = ent.key
  WHERE upper(os.status) IN ('ACTIVE', 'TRIAL')
    AND (p_plan_id IS NULL OR sp.id = p_plan_id)
    AND ent.key NOT IN ('max_animals','max_farms')
    AND COALESCE((ent.value->>'enabled')::boolean, false)
    AND u.period_start = CASE upper(COALESCE(ent.value->>'period', 'MONTH'))
      WHEN 'DAY' THEN date_trunc('day', now())
      WHEN 'YEAR' THEN date_trunc('year', now())
      WHEN 'LIFETIME' THEN timestamptz '2000-01-01 00:00:00+00'
      ELSE date_trunc('month', now())
    END
  ORDER BY o.name, sp.name, u.entitlement_key;

  RETURN QUERY
  SELECT
    os.org_id,
    o.name::text,
    sp.id,
    sp.name::text,
    'max_animals'::text,
    COALESCE(d.display_name, 'Active animals')::text,
    count(DISTINCT a.id)::bigint,
    NULLIF(ent.value->>'limit', '')::bigint,
    COALESCE(NULLIF(ent.value->>'unit', ''), d.unit, 'animals')::text,
    'ONGOING'::text,
    timestamptz '2000-01-01 00:00:00+00'
  FROM public.org_subscriptions os
  JOIN public.organisations o ON o.id = os.org_id
  JOIN public.subscription_plans sp ON sp.id = os.plan_id
  CROSS JOIN LATERAL jsonb_each(COALESCE(sp.entitlements, '{}'::jsonb)) ent
  LEFT JOIN public.subscription_entitlement_definitions d
    ON d.entitlement_key = ent.key
  LEFT JOIN public.farms f ON f.org_id = os.org_id
  LEFT JOIN public.animals a
    ON a.farm_id = f.id
   AND lower(coalesce(a.status, '')) NOT IN ('sold', 'deceased')
  WHERE upper(os.status) IN ('ACTIVE', 'TRIAL')
    AND (p_plan_id IS NULL OR sp.id = p_plan_id)
    AND ent.key = 'max_animals'
    AND COALESCE((ent.value->>'enabled')::boolean, false)
  GROUP BY os.org_id, o.name, sp.id, sp.name,
           ent.value->>'limit', ent.value->>'unit', d.display_name, d.unit;
  RETURN QUERY
  SELECT os.org_id,o.name::text,sp.id,sp.name::text,'max_farms'::text,'Farm allowance'::text,
    count(f.id)::bigint,public.subscription_farm_limit(sp.entitlements)::bigint,'farms'::text,'ONGOING'::text,
    timestamptz '2000-01-01 00:00:00+00'
  FROM public.org_subscriptions os JOIN public.organisations o ON o.id=os.org_id
  JOIN public.subscription_plans sp ON sp.id=os.plan_id LEFT JOIN public.farms f ON f.org_id=os.org_id
  WHERE upper(os.status) IN ('ACTIVE','TRIAL') AND (p_plan_id IS NULL OR sp.id=p_plan_id)
  GROUP BY os.org_id,o.name,sp.id,sp.name,sp.entitlements;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_plan_entitlement_impact(p_plan_id uuid, p_entitlements jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_org_count integer := 0;
  v_affected_org_count integer := 0;
  v_by_key jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Super Admin access is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_plan_id IS NULL OR jsonb_typeof(COALESCE(p_entitlements, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'A plan and valid entitlement configuration are required.';
  END IF;

  SELECT count(*)::integer INTO v_org_count
  FROM public.org_subscriptions os
  WHERE os.plan_id = p_plan_id
    AND upper(os.status) IN ('ACTIVE', 'TRIAL');

  WITH proposed AS (
    SELECT key AS entitlement_key,
           COALESCE((value->>'enabled')::boolean, false) AS enabled,
           NULLIF(value->>'limit', '')::bigint AS configured_limit,
           upper(COALESCE(value->>'period', 'MONTH')) AS reset_period
    FROM jsonb_each(COALESCE(p_entitlements, '{}'::jsonb))
  ),
  usage_impacts AS (
    SELECT p.entitlement_key, u.org_id
    FROM proposed p
    JOIN public.org_entitlement_usage u
      ON u.entitlement_key = p.entitlement_key
     AND u.period_start = CASE p.reset_period
       WHEN 'DAY' THEN date_trunc('day', now())
       WHEN 'YEAR' THEN date_trunc('year', now())
       WHEN 'LIFETIME' THEN timestamptz '2000-01-01 00:00:00+00'
       ELSE date_trunc('month', now())
     END
    JOIN public.org_subscriptions os ON os.org_id = u.org_id AND os.plan_id = p_plan_id
    WHERE p.enabled
      AND p.entitlement_key <> 'max_farms'
      AND p.configured_limit IS NOT NULL
      AND p.configured_limit >= 0
      AND u.usage_count > p.configured_limit
      AND upper(os.status) IN ('ACTIVE', 'TRIAL')
  ),
  animal_impacts AS (
    SELECT 'max_animals'::text AS entitlement_key, f.org_id
    FROM proposed p
    JOIN public.org_subscriptions os ON os.plan_id = p_plan_id
    JOIN public.farms f ON f.org_id = os.org_id
    JOIN public.animals a ON a.farm_id = f.id
    WHERE p.entitlement_key = 'max_animals'
      AND p.enabled
      AND p.configured_limit IS NOT NULL
      AND p.configured_limit >= 0
      AND upper(os.status) IN ('ACTIVE', 'TRIAL')
      AND lower(coalesce(a.status, '')) NOT IN ('sold', 'deceased')
    GROUP BY f.org_id, p.configured_limit
    HAVING count(*) > p.configured_limit
  ),
  farm_impacts AS (
    SELECT 'max_farms'::text AS entitlement_key,os.org_id
    FROM public.org_subscriptions os LEFT JOIN public.farms f ON f.org_id=os.org_id
    WHERE os.plan_id=p_plan_id AND upper(os.status) IN ('ACTIVE','TRIAL')
      AND public.subscription_farm_limit(p_entitlements)<>-1
    GROUP BY os.org_id HAVING count(f.id)>public.subscription_farm_limit(p_entitlements)
  ),
  all_impacts AS (
    SELECT entitlement_key, org_id FROM usage_impacts
    UNION
    SELECT entitlement_key, org_id FROM animal_impacts
    UNION
    SELECT entitlement_key,org_id FROM farm_impacts
  )
  SELECT
    COALESCE((SELECT jsonb_object_agg(entitlement_key, impacted_count)
      FROM (SELECT entitlement_key, count(DISTINCT org_id)::integer AS impacted_count
            FROM all_impacts GROUP BY entitlement_key) counts), '{}'::jsonb),
    COALESCE((SELECT count(DISTINCT org_id)::integer FROM all_impacts), 0)
  INTO v_by_key, v_affected_org_count;

  RETURN jsonb_build_object(
    'active_subscribers', v_org_count,
    'affected_organisations', v_affected_org_count,
    'affected_by_entitlement', v_by_key,
    'preview_scope', 'Current active-period quota usage and active animal and farm counts. Other feature-specific usage is included only after that module records usage through the shared entitlement engine.'
  );
END;
$function$
;
