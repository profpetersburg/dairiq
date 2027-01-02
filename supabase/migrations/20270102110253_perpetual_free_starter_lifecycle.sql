-- Free Starter is a true ongoing entitlement, not an artificial paid period.
-- Keep helpers invoker-only and executable by trusted server roles. Existing
-- SECURITY DEFINER entitlement RPCs protect their own caller scope.
CREATE OR REPLACE FUNCTION public.is_eligible_perpetual_starter(p_org_id uuid, p_plan_id uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.organisations o CROSS JOIN public.subscription_plans p
   WHERE o.id=p_org_id AND o.status='ACTIVE' AND p.id=p_plan_id
     AND p.name='Starter' AND p.is_active=true
     AND p.monthly_price=0 AND p.annual_price=0
     AND public.subscription_herd_limit(p.entitlements) IS NOT NULL
     AND (public.subscription_herd_limit(p.entitlements)=-1 OR
          (SELECT count(*) FROM public.animals a JOIN public.farms f ON f.id=a.farm_id
           WHERE f.org_id=o.id AND lower(coalesce(a.status,'')) NOT IN ('sold','deceased'))
           <= public.subscription_herd_limit(p.entitlements))
 );
$$;
REVOKE ALL ON FUNCTION public.is_eligible_perpetual_starter(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.is_eligible_perpetual_starter(uuid,uuid) TO service_role;

-- Recognise only Starter with genuine free/legacy-trial provenance. A deliberate
-- cancellation or previously paid subscription is never silently converted.
CREATE OR REPLACE FUNCTION public.is_starter_free_candidate(p_sub public.org_subscriptions)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT COALESCE(
   (p_sub).status IN ('TRIAL','ACTIVE','EXPIRED') AND (p_sub).cancelled_at IS NULL
   AND ((p_sub).payment_method='free' OR
        ((p_sub).payment_method IS NULL AND (p_sub).trial_ends_at IS NOT NULL))
   AND EXISTS (SELECT 1 FROM public.subscription_plans p
               WHERE p.id=(p_sub).plan_id AND p.name='Starter'), false);
$$;
REVOKE ALL ON FUNCTION public.is_starter_free_candidate(public.org_subscriptions) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.is_starter_free_candidate(public.org_subscriptions) TO service_role;

-- Skip only unsent notices tied to the obsolete Starter billing/trial window.
-- Sent history, payments and unrelated events are preserved.
CREATE OR REPLACE FUNCTION public.skip_obsolete_starter_notifications(p_org_id uuid)
RETURNS void LANGUAGE sql SET search_path TO '' AS $$
 UPDATE public.subscription_notifications
 SET status='SKIPPED', last_error='Superseded by eligible ongoing free Starter access',
     claimed_at=NULL
 WHERE org_id=p_org_id AND status='PENDING' AND event_type IN
 ('trial_expiring_7d','trial_expiring_3d','trial_expiring_1d','trial_expired',
  'subscription_expiring_7d','subscription_expiring_3d','subscription_expiring_1d',
  'payment_overdue','access_restricted','subscription_expired');
$$;
REVOKE ALL ON FUNCTION public.skip_obsolete_starter_notifications(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.skip_obsolete_starter_notifications(uuid) TO service_role;

-- Keep existing trigger identity; no new 14-day trial for an eligible new farm.
CREATE OR REPLACE FUNCTION public.auto_create_trial_subscription()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_starter uuid;
BEGIN
  IF NEW.status <> 'ACTIVE' THEN RETURN NEW; END IF;
  SELECT p.id INTO v_starter FROM public.subscription_plans p
  WHERE p.name='Starter' AND p.is_active=true AND p.monthly_price=0 AND p.annual_price=0
    AND public.subscription_herd_limit(p.entitlements) IS NOT NULL
  ORDER BY p.id LIMIT 1;
  -- The new organisation cannot already own farm/animal rows (FKs).
  IF v_starter IS NULL THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.org_subscriptions
    (org_id,plan_id,status,billing_cycle,started_at,payment_method,trial_started_at,
     trial_ends_at,renews_at,paid_through_at)
  VALUES (NEW.id,v_starter,'ACTIVE','monthly',now(),'free',NULL,NULL,NULL,NULL)
  ON CONFLICT (org_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.has_active_subscription(p_org_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  sub public.org_subscriptions%ROWTYPE;
  v_grace_days integer;
BEGIN
  IF public.is_platform_admin() THEN
    RETURN true;
  END IF;

  SELECT os.*
  INTO sub
  FROM public.org_subscriptions os
  WHERE os.org_id = p_org_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF public.is_starter_free_candidate(sub) THEN
    IF public.is_eligible_perpetual_starter(sub.org_id,sub.plan_id) THEN RETURN true; END IF;
    -- An ineligible legacy trial still has only its originally granted trial
    -- access. Free ACTIVE/EXPIRED rows may never rely on obsolete dates.
    IF sub.status <> 'TRIAL' THEN RETURN false; END IF;
  END IF;
  IF sub.status = 'TRIAL' THEN
    RETURN sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at > now();
  END IF;

  IF sub.status IN ('ACTIVE', 'CANCELLED') THEN
    IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at > now() THEN RETURN true; END IF;
    -- Respect explicitly configured paid grace, never invent grace for Starter
    -- or cancelled subscriptions. Zero days continues to restrict immediately.
    IF sub.status='ACTIVE' AND sub.paid_through_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.subscription_plans p
      WHERE p.id=sub.plan_id AND (p.monthly_price>0 OR p.annual_price>0)
    ) THEN
      v_grace_days:=COALESCE((SELECT subscription_grace_period_days FROM public.site_settings WHERE id=1),0);
      IF v_grace_days>0 THEN
        RETURN least(coalesce(sub.grace_period_ends_at,sub.paid_through_at+make_interval(days=>v_grace_days)),
                     sub.paid_through_at+make_interval(days=>v_grace_days))>now();
      END IF;
    END IF;
    RETURN false;
  END IF;

  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_subscription_entitlement(p_org_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  sub record;
  grace_days integer;
  has_access boolean;
  reason text;
  starter_candidate boolean;
  perpetual_starter boolean;
BEGIN
  IF auth.uid() IS NULL OR (
    NOT public.is_platform_admin()
    AND NOT EXISTS (
      SELECT 1
      FROM public.farms f
      WHERE f.org_id = p_org_id
        AND public.user_has_farm_access(f.id)
    )
  ) THEN
    RETURN jsonb_build_object(
      'has_access', false,
      'status', 'UNAUTHORIZED',
      'reason', 'You do not have access to this organisation.'
    );
  END IF;

  SELECT os.status, os.trial_ends_at, os.paid_through_at, os.grace_period_ends_at,
         os.renews_at, os.cancelled_at, os.billing_cycle,
         sp.name AS plan_name,
         public.is_starter_free_candidate(os) AS starter_candidate,
         public.is_eligible_perpetual_starter(os.org_id,os.plan_id) AS starter_eligible
  INTO sub
  FROM public.org_subscriptions os
  LEFT JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = p_org_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'has_access', false,
      'status', 'NONE',
      'reason', 'No subscription found for this organisation.'
    );
  END IF;

  grace_days := COALESCE(
    (SELECT subscription_grace_period_days FROM public.site_settings WHERE id = 1),
    0
  );

  has_access := public.has_active_subscription(p_org_id);

  starter_candidate := sub.starter_candidate;
  perpetual_starter := starter_candidate AND sub.starter_eligible;
  reason := CASE
    WHEN perpetual_starter THEN NULL
    WHEN starter_candidate AND sub.status='ACTIVE' AND NOT has_access THEN 'Your farm does not currently qualify for the free Starter plan. Choose an eligible plan.'
    WHEN sub.status = 'TRIAL' AND NOT has_access THEN 'Your free trial has expired.'
    WHEN sub.status = 'ACTIVE' AND NOT has_access THEN 'Your subscription has expired.'
    WHEN sub.status = 'CANCELLED' AND NOT has_access THEN 'Your cancelled subscription has ended.'
    WHEN sub.status = 'EXPIRED' THEN 'Your subscription has expired.'
    ELSE NULL
  END;

  RETURN jsonb_build_object(
    'has_access', has_access,
    'status', CASE WHEN perpetual_starter THEN 'ACTIVE' ELSE sub.status END,
    'perpetual_starter', perpetual_starter,
    'starter_eligibility_required', starter_candidate AND sub.status='ACTIVE' AND NOT has_access,
    'reason', reason,
    'plan_name', sub.plan_name,
    'trial_ends_at', CASE WHEN perpetual_starter THEN NULL ELSE sub.trial_ends_at END,
    'paid_through_at', CASE WHEN perpetual_starter THEN NULL ELSE sub.paid_through_at END,
    'grace_period_ends_at', CASE WHEN perpetual_starter THEN NULL ELSE sub.grace_period_ends_at END,
    'renews_at', CASE WHEN perpetual_starter THEN NULL ELSE sub.renews_at END,
    'billing_cycle', sub.billing_cycle,
    'grace_period_days', grace_days
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_org_subscription_entitlements(p_org_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_plan_id uuid;
  v_plan_name text;
  v_entitlements jsonb;
  v_status text;
  v_has_access boolean;
  v_perpetual_starter boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.org_memberships om
      WHERE om.org_id = p_org_id
        AND om.user_id = auth.uid()
        AND om.status = 'ACTIVE'
    )
    OR EXISTS (
      SELECT 1 FROM public.farms f
      WHERE f.org_id = p_org_id
        AND public.user_has_farm_access(f.id)
    )
  ) THEN
    RAISE EXCEPTION 'You do not have access to this organisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT os.plan_id, os.status, sp.name, COALESCE(sp.entitlements, '{}'::jsonb),
         public.is_starter_free_candidate(os) AND public.is_eligible_perpetual_starter(os.org_id,os.plan_id)
    INTO v_plan_id, v_status, v_plan_name, v_entitlements, v_perpetual_starter
  FROM public.org_subscriptions os
  LEFT JOIN public.subscription_plans sp ON sp.id = os.plan_id
  WHERE os.org_id = p_org_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'has_subscription', false,
      'has_access', false,
      'status', 'NONE',
      'entitlements', '{}'::jsonb
    );
  END IF;

  v_has_access := public.has_active_subscription(p_org_id);

  RETURN jsonb_build_object(
    'has_subscription', true,
    'has_access', v_has_access,
    'status', CASE WHEN v_perpetual_starter THEN 'ACTIVE' ELSE v_status END,
    'perpetual_starter', v_perpetual_starter,
    'plan_id', v_plan_id,
    'plan_name', v_plan_name,
    'entitlements', CASE WHEN v_has_access THEN v_entitlements ELSE '{}'::jsonb END
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.activate_subscription(p_org_id uuid, p_plan_id uuid, p_billing_cycle text, p_payment_method text, p_amount numeric, p_currency text DEFAULT 'KES'::text, p_provider_ref text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_renews_at timestamptz;
  v_actual_amount numeric;
  v_is_free boolean;
  v_perpetual_starter boolean;
  v_decision jsonb;
BEGIN
  IF NOT public.is_org_manager(p_org_id) AND NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only an organisation owner or admin can activate a plan.');
  END IF;

  PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = p_plan_id AND is_active = true FOR SHARE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  v_is_free := v_plan.monthly_price = 0 AND v_plan.annual_price = 0;

  IF v_is_free IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paid plans must be activated through checkout.');
  END IF;

  -- Plan changes and herd additions use the same organisation lock.
  v_decision := public.subscription_plan_decision(p_org_id,p_plan_id,p_billing_cycle);
  IF v_decision->>'eligible' IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('success',false,'error',v_decision->>'error');
  END IF;
  IF v_decision->>'action' = 'schedule' THEN
    RETURN jsonb_build_object('success',false,'error','Schedule this downgrade for the end of your paid period.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.payments WHERE org_id=p_org_id AND coalesce(provider,'')<>'free'
      AND status IN ('PENDING','PROCESSING')) THEN
    RETURN jsonb_build_object('success',false,'error','A previous payment is unresolved. Check its status before changing plan.');
  END IF;
  v_perpetual_starter := v_plan.name='Starter';
  IF v_perpetual_starter AND NOT public.is_eligible_perpetual_starter(p_org_id,p_plan_id) THEN
    RETURN jsonb_build_object('success',false,'error','Your farm does not currently qualify for free Starter.');
  END IF;
  -- A repeat action on a perpetual Starter is idempotent; no new zero-value receipt.
  IF v_perpetual_starter THEN
    SELECT * INTO v_sub FROM public.org_subscriptions WHERE org_id=p_org_id AND plan_id=p_plan_id
      AND status='ACTIVE' AND payment_method='free' AND paid_through_at IS NULL AND renews_at IS NULL
      AND trial_ends_at IS NULL AND cancelled_at IS NULL AND pending_plan_id IS NULL;
    IF FOUND THEN
      PERFORM public.skip_obsolete_starter_notifications(p_org_id);
      RETURN jsonb_build_object('success',true,'already_processed',true,'subscription_id',v_sub.id,
          'renews_at',NULL,'paid_through_at',NULL,'perpetual_starter',true);
    END IF;
  END IF;
  -- Free checkout must never masquerade as another payment provider.
  p_payment_method := 'free';
  p_currency := v_plan.currency;
  p_provider_ref := NULL;
  p_billing_cycle := lower(p_billing_cycle);

  v_actual_amount := 0;
  IF v_perpetual_starter THEN
    v_renews_at := NULL;
  ELSE
  SELECT greatest(now(),coalesce(paid_through_at,now())) INTO v_renews_at FROM public.org_subscriptions WHERE org_id=p_org_id AND plan_id=p_plan_id AND status IN ('ACTIVE','CANCELLED');
  -- A free period may not accumulate paid value. Preserve a longer current period without banking additional years.
  v_renews_at := greatest(coalesce(v_renews_at,now()),now() + CASE WHEN p_billing_cycle='annual' THEN interval '1 year' ELSE interval '1 month' END);

  END IF;

  INSERT INTO public.org_subscriptions (
    org_id, plan_id, status, billing_cycle, started_at, renews_at,
    paid_through_at, payment_method, cancelled_at, trial_ends_at,
    grace_period_ends_at, access_restricted_at, updated_at
  )
  VALUES (
    p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), v_renews_at,
    v_renews_at, p_payment_method, NULL, NULL, NULL, NULL, now()
  )
  ON CONFLICT (org_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'ACTIVE',
    billing_cycle = EXCLUDED.billing_cycle,
    renews_at = EXCLUDED.renews_at,
    paid_through_at = EXCLUDED.paid_through_at,
    payment_method = EXCLUDED.payment_method,
    cancelled_at = NULL,
    trial_ends_at = NULL,
    grace_period_ends_at = NULL,
    access_restricted_at = NULL,
    pending_plan_id = NULL,
    pending_billing_cycle = NULL,
    pending_change_requested_at = NULL,
    last_notification_type = NULL,
    last_notification_at = NULL,
    updated_at = now()
  RETURNING * INTO v_sub;

  INSERT INTO public.payments (
    org_id, subscription_id, amount, currency, payment_method, provider,
    provider_ref, status, billing_cycle, plan_id, completed_at
  )
  VALUES (
    p_org_id, v_sub.id, v_actual_amount, p_currency, p_payment_method,
    COALESCE(p_payment_method, 'free'), p_provider_ref, 'COMPLETED',
    p_billing_cycle, p_plan_id, now()
  );

  IF v_perpetual_starter THEN PERFORM public.skip_obsolete_starter_notifications(p_org_id); END IF;
  RETURN jsonb_build_object(
    'success', true,
    'subscription_id', v_sub.id,
    'renews_at', v_renews_at,
    'paid_through_at', v_renews_at,
    'perpetual_starter', v_perpetual_starter
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_subscription(p_org_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_sub public.org_subscriptions%ROWTYPE;
BEGIN
IF NOT EXISTS (
SELECT 1 FROM org_memberships om
WHERE om.org_id = p_org_id
AND om.user_id = auth.uid()
AND om.role = 'ORG_OWNER'
AND om.status = 'ACTIVE'
) AND NOT is_platform_admin() THEN
RETURN jsonb_build_object('success', false, 'error', 'Only the organisation owner can cancel the subscription.');
END IF;

PERFORM 1 FROM public.organisations WHERE id=p_org_id FOR UPDATE;
SELECT * INTO v_sub FROM org_subscriptions WHERE org_id = p_org_id FOR UPDATE;
IF NOT FOUND THEN
RETURN jsonb_build_object('success', false, 'error', 'No subscription found for this organisation.');
END IF;

IF public.is_starter_free_candidate(v_sub) AND public.is_eligible_perpetual_starter(v_sub.org_id,v_sub.plan_id) THEN
RETURN jsonb_build_object('success',false,'error','Starter is free and has no billing period to cancel. You can change plans at any time.');
END IF;

IF v_sub.status = 'CANCELLED' THEN
RETURN jsonb_build_object('success', false, 'error', 'Subscription is already cancelled.');
END IF;

IF v_sub.status = 'EXPIRED' THEN
RETURN jsonb_build_object('success', false, 'error', 'Subscription has already expired.');
END IF;

UPDATE org_subscriptions SET
status = 'CANCELLED',
cancelled_at = now(),
pending_plan_id = NULL,
pending_billing_cycle = NULL,
pending_change_requested_at = NULL
WHERE org_id = p_org_id;

RETURN jsonb_build_object(
'success', true,
'message', 'Subscription cancelled. Access continues until the current billing period ends.',
'renews_at', v_sub.renews_at
);
END;
$function$;

CREATE OR REPLACE FUNCTION public.process_subscription_lifecycle()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
grace_days integer;
sub record;
starter_org record;
starter_sub public.org_subscriptions%ROWTYPE;
org_owner_id uuid;
trial_7d timestamptz;
trial_3d timestamptz;
trial_1d timestamptz;
sub_7d timestamptz;
sub_3d timestamptz;
sub_1d timestamptz;
BEGIN
grace_days := COALESCE(
(SELECT subscription_grace_period_days FROM public.site_settings WHERE id = 1),
0
);

trial_7d := now() + interval '7 days';
trial_3d := now() + interval '3 days';
trial_1d := now() + interval '1 day';
sub_7d := now() + interval '7 days';
sub_3d := now() + interval '3 days';
sub_1d := now() + interval '1 day';

-- Normalise only individually eligible legacy Starter rows, during the existing
-- lifecycle run. Do not update payments or run an upfront blanket migration.
-- Lock the organisation first, in the same order as payment and herd writes.
FOR starter_org IN
 SELECT o.id FROM public.organisations o
 JOIN public.org_subscriptions os ON os.org_id=o.id
 WHERE o.status='ACTIVE' AND public.is_starter_free_candidate(os)
   AND (os.status<>'ACTIVE' OR os.payment_method IS DISTINCT FROM 'free'
        OR os.trial_ends_at IS NOT NULL OR os.renews_at IS NOT NULL
        OR os.paid_through_at IS NOT NULL OR os.grace_period_ends_at IS NOT NULL
        OR os.access_restricted_at IS NOT NULL
        OR EXISTS (SELECT 1 FROM public.subscription_notifications n WHERE n.org_id=os.org_id AND n.status='PENDING'
          AND n.event_type IN ('trial_expiring_7d','trial_expiring_3d','trial_expiring_1d','trial_expired',
           'subscription_expiring_7d','subscription_expiring_3d','subscription_expiring_1d','payment_overdue','access_restricted','subscription_expired')))
 ORDER BY o.id FOR UPDATE OF o SKIP LOCKED
LOOP
 SELECT * INTO starter_sub FROM public.org_subscriptions
 WHERE org_id=starter_org.id FOR UPDATE SKIP LOCKED;
 IF NOT FOUND OR NOT public.is_starter_free_candidate(starter_sub)
     OR NOT public.is_eligible_perpetual_starter(starter_sub.org_id,starter_sub.plan_id)
 THEN CONTINUE; END IF;
 -- Free Starter access is already valid. Obsolete PENDING notices must not
 -- survive a deferred conversion caused by an unresolved paid attempt.
 PERFORM public.skip_obsolete_starter_notifications(starter_sub.org_id);
 IF starter_sub.pending_plan_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.payments p WHERE p.org_id=starter_sub.org_id
                AND coalesce(p.provider,'')<>'free' AND p.status IN ('PENDING','PROCESSING'))
 THEN CONTINUE; END IF;
 IF starter_sub.status='ACTIVE' AND starter_sub.payment_method='free'
    AND starter_sub.trial_ends_at IS NULL AND starter_sub.renews_at IS NULL
    AND starter_sub.paid_through_at IS NULL AND starter_sub.grace_period_ends_at IS NULL
    AND starter_sub.access_restricted_at IS NULL THEN CONTINUE; END IF;
 UPDATE public.org_subscriptions
 SET status='ACTIVE',payment_method='free',trial_ends_at=NULL,
     renews_at=NULL,paid_through_at=NULL,grace_period_ends_at=NULL,
     access_restricted_at=NULL,last_notification_at=NULL,last_notification_type=NULL,
     updated_at=now()
 WHERE id=starter_sub.id;
END LOOP;

-- Process true expiry with the shared, trial-only cron function.
PERFORM public.expire_trials();

-- ── TRIAL subscriptions ──
FOR sub IN
SELECT os.id, os.org_id, os.status, os.trial_ends_at, os.paid_through_at,
os.grace_period_ends_at, os.last_notification_at, os.last_notification_type
FROM public.org_subscriptions os
WHERE os.status = 'TRIAL' AND os.trial_ends_at>now()
  AND NOT (public.is_starter_free_candidate(os) AND public.is_eligible_perpetual_starter(os.org_id,os.plan_id))
ORDER BY os.org_id
FOR UPDATE OF os SKIP LOCKED
LOOP
SELECT o.owner_user_id INTO org_owner_id
FROM public.organisations o WHERE o.id = sub.org_id;

-- Trial 7-day warning
IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= trial_7d AND sub.trial_ends_at > trial_3d THEN
IF sub.last_notification_type IS DISTINCT FROM 'trial_7d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_7d', 'IN_APP',
'Your free trial expires in 7 days',
'Your DairiQ free trial expires in 7 days. Choose a plan to continue using all features after your trial ends.',
sub.org_id || ':trial_7d:IN_APP:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_7d', 'EMAIL',
'Your DairiQ free trial expires in 7 days',
'Your DairiQ free trial expires in 7 days. Choose a plan to continue using all features after your trial ends.',
sub.org_id || ':trial_7d:EMAIL:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'trial_7d'
WHERE id = sub.id;
END IF;
CONTINUE;
END IF;

-- Trial 3-day warning
IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= trial_3d AND sub.trial_ends_at > trial_1d THEN
IF sub.last_notification_type IS DISTINCT FROM 'trial_3d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_3d', 'IN_APP',
'Your free trial expires in 3 days',
'Your DairiQ free trial expires in 3 days. Choose a plan now to avoid losing access.',
sub.org_id || ':trial_3d:IN_APP:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_3d', 'EMAIL',
'Your DairiQ free trial expires in 3 days',
'Your DairiQ free trial expires in 3 days. Choose a plan now to avoid losing access.',
sub.org_id || ':trial_3d:EMAIL:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'trial_3d'
WHERE id = sub.id;
END IF;
CONTINUE;
END IF;

-- Trial 1-day warning
IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= trial_1d AND sub.trial_ends_at > now() THEN
IF sub.last_notification_type IS DISTINCT FROM 'trial_1d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_1d', 'IN_APP',
'Your free trial expires tomorrow',
'Your DairiQ free trial expires tomorrow. Choose a plan now to keep your farm management features.',
sub.org_id || ':trial_1d:IN_APP:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expiring_1d', 'EMAIL',
'Your DairiQ free trial expires tomorrow',
'Your DairiQ free trial expires tomorrow. Choose a plan now to keep your farm management features.',
sub.org_id || ':trial_1d:EMAIL:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'trial_1d'
WHERE id = sub.id;
END IF;
END IF;
END LOOP;

-- ── ACTIVE subscriptions ──
FOR sub IN
SELECT os.id, os.org_id, os.status, os.trial_ends_at, os.paid_through_at,
os.grace_period_ends_at, os.renews_at, os.last_notification_at, os.last_notification_type
FROM public.org_subscriptions os
WHERE os.status = 'ACTIVE'
  AND NOT public.is_starter_free_candidate(os)
ORDER BY os.org_id
FOR UPDATE OF os SKIP LOCKED
LOOP
SELECT o.owner_user_id INTO org_owner_id
FROM public.organisations o WHERE o.id = sub.org_id;

-- Set grace period if paid_through_at has passed but no grace period yet
IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at <= now()
AND sub.grace_period_ends_at IS NULL AND grace_days > 0
AND sub.paid_through_at+make_interval(days=>grace_days)>now() THEN
UPDATE public.org_subscriptions
SET grace_period_ends_at = sub.paid_through_at + (grace_days || ' days')::interval,
updated_at = now()
WHERE id = sub.id;

PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'payment_overdue', 'IN_APP',
'Your subscription payment is overdue',
'Your DairiQ subscription payment is overdue. You have ' || grace_days || ' days to pay before access is restricted.',
sub.org_id || ':payment_overdue:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'payment_overdue', 'EMAIL',
'Your subscription payment is overdue',
'Your DairiQ subscription payment is overdue. You have ' || grace_days || ' days to pay before access is restricted.',
sub.org_id || ':payment_overdue:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'payment_overdue'
WHERE id = sub.id;
CONTINUE;
END IF;

-- Grace period expired → restrict
IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at <= now()
AND (grace_days <= 0 OR least(coalesce(sub.grace_period_ends_at,sub.paid_through_at+make_interval(days=>grace_days)),
                             sub.paid_through_at+make_interval(days=>grace_days)) <= now()) THEN
UPDATE public.org_subscriptions
SET status = 'EXPIRED', access_restricted_at = now(), updated_at = now()
WHERE id = sub.id AND status = 'ACTIVE';

PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'access_restricted', 'IN_APP',
'Your DairiQ access is now restricted',
'Your subscription has expired and access to farm management features is now restricted. Renew your subscription to restore full access.',
sub.org_id || ':access_restricted:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'access_restricted', 'EMAIL',
'Your DairiQ access is now restricted',
'Your subscription has expired and access to farm management features is now restricted. Renew your subscription to restore full access.',
sub.org_id || ':access_restricted:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'access_restricted'
WHERE id = sub.id;
CONTINUE;
END IF;

-- Subscription expiry warnings (7d, 3d, 1d before paid_through_at)
IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at > now() THEN
IF sub.paid_through_at <= sub_7d AND sub.paid_through_at > sub_3d THEN
IF sub.last_notification_type IS DISTINCT FROM 'sub_7d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_7d', 'IN_APP',
'Your subscription expires in 7 days',
'Your DairiQ subscription expires in 7 days. Renew now to keep your farm management features.',
sub.org_id || ':sub_7d:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_7d', 'EMAIL',
'Your subscription expires in 7 days',
'Your DairiQ subscription expires in 7 days. Renew now to keep your farm management features.',
sub.org_id || ':sub_7d:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'sub_7d'
WHERE id = sub.id;
END IF;
ELSIF sub.paid_through_at <= sub_3d AND sub.paid_through_at > sub_1d THEN
IF sub.last_notification_type IS DISTINCT FROM 'sub_3d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_3d', 'IN_APP',
'Your subscription expires in 3 days',
'Your DairiQ subscription expires in 3 days. Renew now to avoid losing access.',
sub.org_id || ':sub_3d:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_3d', 'EMAIL',
'Your subscription expires in 3 days',
'Your DairiQ subscription expires in 3 days. Renew now to avoid losing access.',
sub.org_id || ':sub_3d:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'sub_3d'
WHERE id = sub.id;
END IF;
ELSIF sub.paid_through_at <= sub_1d AND sub.paid_through_at > now() THEN
IF sub.last_notification_type IS DISTINCT FROM 'sub_1d' THEN
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_1d', 'IN_APP',
'Your subscription expires tomorrow',
'Your DairiQ subscription expires tomorrow. Renew now to keep your farm management features.',
sub.org_id || ':sub_1d:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expiring_1d', 'EMAIL',
'Your subscription expires tomorrow',
'Your DairiQ subscription expires tomorrow. Renew now to keep your farm management features.',
sub.org_id || ':sub_1d:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'sub_1d'
WHERE id = sub.id;
END IF;
END IF;
END IF;
END LOOP;

-- ── CANCELLED subscriptions past paid_through_at ──
FOR sub IN
SELECT os.id, os.org_id, os.status, os.paid_through_at, os.renews_at,
os.last_notification_at, os.last_notification_type
FROM public.org_subscriptions os
WHERE os.status = 'CANCELLED'
ORDER BY os.org_id
FOR UPDATE OF os SKIP LOCKED
LOOP
IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at <= now() THEN
SELECT o.owner_user_id INTO org_owner_id
FROM public.organisations o WHERE o.id = sub.org_id;

UPDATE public.org_subscriptions
SET status = 'EXPIRED', access_restricted_at = now(), updated_at = now()
WHERE id = sub.id AND status = 'CANCELLED';

PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expired', 'IN_APP',
'Your subscription has expired',
'Your cancelled DairiQ subscription has now expired. Access to farm management features is restricted. Renew anytime to restore access.',
sub.org_id || ':sub_expired_cancelled:IN_APP:' || extract(epoch from sub.paid_through_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'subscription_expired', 'EMAIL',
'Your subscription has expired',
'Your cancelled DairiQ subscription has now expired. Access to farm management features is restricted. Renew anytime to restore access.',
sub.org_id || ':sub_expired_cancelled:EMAIL:' || extract(epoch from sub.paid_through_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'sub_expired_cancelled'
WHERE id = sub.id;
END IF;
END LOOP;
END;
$function$;

-- The legacy minute-0 cron used to mark trials expired before the reminder
-- lifecycle ran at minute 5. Keep this function trial-only, but share the
-- exact expiry transition/notifications with the main lifecycle.
CREATE OR REPLACE FUNCTION public.expire_trials()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE sub record; org_owner_id uuid; v_count integer:=0;
BEGIN
 FOR sub IN
  SELECT os.id,os.org_id,os.trial_ends_at FROM public.org_subscriptions os
  WHERE os.status='TRIAL' AND os.trial_ends_at<=now()
    AND NOT (public.is_starter_free_candidate(os) AND public.is_eligible_perpetual_starter(os.org_id,os.plan_id))
  ORDER BY os.org_id FOR UPDATE OF os SKIP LOCKED
 LOOP
  SELECT o.owner_user_id INTO org_owner_id FROM public.organisations o WHERE o.id=sub.org_id;
UPDATE public.org_subscriptions
SET status = 'EXPIRED', access_restricted_at = now(), updated_at = now()
WHERE id = sub.id AND status = 'TRIAL';

PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expired', 'IN_APP',
'Your free trial has expired',
'Your DairiQ free trial has ended. Choose a plan that covers your herd to restore access. Starter is free when your farm qualifies.',
sub.org_id || ':trial_expired:IN_APP:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
PERFORM public.enqueue_subscription_notification(
sub.org_id, org_owner_id, 'trial_expired', 'EMAIL',
'Your DairiQ free trial has expired',
'Your DairiQ free trial has ended. Choose a plan that covers your herd to restore access. Starter is free when your farm qualifies.',
sub.org_id || ':trial_expired:EMAIL:' || extract(epoch from sub.trial_ends_at)::bigint::text
);
UPDATE public.org_subscriptions
SET last_notification_at = now(), last_notification_type = 'trial_expired'
WHERE id = sub.id;
  v_count:=v_count+1;
 END LOOP;
 RETURN v_count;
END;
$$;

-- Preserve and explicitly narrow existing server-only execution grants.
REVOKE ALL ON FUNCTION public.auto_create_trial_subscription() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.process_subscription_lifecycle() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.expire_trials() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.has_active_subscription(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.auto_create_trial_subscription(),public.process_subscription_lifecycle(),public.expire_trials(),public.has_active_subscription(uuid) TO service_role;
