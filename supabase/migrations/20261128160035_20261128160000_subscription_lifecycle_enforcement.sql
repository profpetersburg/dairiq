/*
# Subscription Lifecycle Enforcement — Part 1: Schema & Functions

Adds lifecycle columns, notification outbox, entitlement check functions,
background monitoring, and updated activation function. RLS policy changes
are in a separate migration to keep this one focused.

## Changes:
1. `org_subscriptions` + `updated_at` column and lifecycle columns
2. `site_settings` + `subscription_grace_period_days`
3. New `subscription_notifications` outbox table
4. `has_active_subscription(org_id)` — RLS-callable entitlement check
5. `check_subscription_entitlement(org_id)` — detailed status for frontend
6. `enqueue_subscription_notification(...)` — deduplicated notification insert
7. `process_subscription_lifecycle()` — pg_cron background monitor
8. Updated `activate_subscription` to set `paid_through_at`
9. pg_cron schedule for lifecycle processing
*/

-- ═══════════════════════════════════════════════════════════════════════
-- 1. Add columns to org_subscriptions
-- ═══════════════════════════════════════════════════════════════════════

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'org_subscriptions' AND column_name = 'updated_at') THEN
    ALTER TABLE public.org_subscriptions ADD COLUMN updated_at timestamptz DEFAULT now();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'org_subscriptions' AND column_name = 'paid_through_at') THEN
    ALTER TABLE public.org_subscriptions ADD COLUMN paid_through_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'org_subscriptions' AND column_name = 'grace_period_ends_at') THEN
    ALTER TABLE public.org_subscriptions ADD COLUMN grace_period_ends_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'org_subscriptions' AND column_name = 'access_restricted_at') THEN
    ALTER TABLE public.org_subscriptions ADD COLUMN access_restricted_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'org_subscriptions' AND column_name = 'last_notification_at') THEN
    ALTER TABLE public.org_subscriptions ADD COLUMN last_notification_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'org_subscriptions' AND column_name = 'last_notification_type') THEN
    ALTER TABLE public.org_subscriptions ADD COLUMN last_notification_type text;
  END IF;
END $$;

-- Backfill paid_through_at from renews_at for existing ACTIVE subscriptions
UPDATE public.org_subscriptions
  SET paid_through_at = renews_at
  WHERE paid_through_at IS NULL
    AND status = 'ACTIVE'
    AND renews_at IS NOT NULL;

-- ═══════════════════════════════════════════════════════════════════════
-- 2. Grace period config
-- ═══════════════════════════════════════════════════════════════════════

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'site_settings' AND column_name = 'subscription_grace_period_days') THEN
    ALTER TABLE public.site_settings ADD COLUMN subscription_grace_period_days integer NOT NULL DEFAULT 7;
  END IF;
END $$;

-- ═══════════════════════════════════════════════════════════════════════
-- 3. Subscription notification outbox
-- ═══════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.subscription_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  channel text NOT NULL DEFAULT 'IN_APP',
  subject text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING',
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  dedupe_key text NOT NULL,
  scheduled_for timestamptz DEFAULT now(),
  sent_at timestamptz,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.subscription_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_subscription_notifications" ON public.subscription_notifications;
CREATE POLICY "select_own_subscription_notifications"
  ON public.subscription_notifications FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.org_memberships om
      WHERE om.org_id = subscription_notifications.org_id
        AND om.user_id = auth.uid()
        AND om.status = 'ACTIVE'
    )
  );

GRANT SELECT ON public.subscription_notifications TO authenticated;
GRANT INSERT, UPDATE ON public.subscription_notifications TO service_role;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_notifications_dedupe
  ON public.subscription_notifications (dedupe_key);

CREATE INDEX IF NOT EXISTS idx_subscription_notifications_pending
  ON public.subscription_notifications (status, scheduled_for)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_subscription_notifications_org
  ON public.subscription_notifications (org_id, created_at DESC);

-- ═══════════════════════════════════════════════════════════════════════
-- 4. Entitlement check (called by RLS)
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.has_active_subscription(p_org_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sub record;
BEGIN
  IF public.is_platform_admin() THEN
    RETURN true;
  END IF;

  SELECT os.status, os.trial_ends_at, os.paid_through_at, os.grace_period_ends_at
    INTO sub
    FROM public.org_subscriptions os
    WHERE os.org_id = p_org_id
    LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF sub.status = 'TRIAL' THEN
    RETURN sub.trial_ends_at IS NULL OR sub.trial_ends_at > now();
  END IF;

  IF sub.status = 'ACTIVE' THEN
    IF sub.grace_period_ends_at IS NOT NULL AND sub.grace_period_ends_at > now() THEN
      RETURN true;
    END IF;
    IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at > now() THEN
      RETURN true;
    END IF;
    RETURN false;
  END IF;

  IF sub.status = 'CANCELLED' THEN
    IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at > now() THEN
      RETURN true;
    END IF;
    RETURN false;
  END IF;

  RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.has_active_subscription(uuid) TO authenticated;

-- ═══════════════════════════════════════════════════════════════════════
-- 5. Detailed entitlement for frontend
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.check_subscription_entitlement(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sub record;
  grace_days integer;
  has_access boolean;
  reason text;
BEGIN
  SELECT os.status, os.trial_ends_at, os.paid_through_at, os.grace_period_ends_at,
         os.renews_at, os.cancelled_at, os.billing_cycle,
         sp.name AS plan_name
    INTO sub
    FROM public.org_subscriptions os
    LEFT JOIN public.subscription_plans sp ON sp.id = os.plan_id
    WHERE os.org_id = p_org_id
    LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'has_access', false, 'status', 'NONE',
      'reason', 'No subscription found for this organisation.'
    );
  END IF;

  grace_days := COALESCE(
    (SELECT subscription_grace_period_days FROM public.site_settings WHERE id = 1),
    7
  );

  has_access := public.has_active_subscription(p_org_id);

  reason := CASE
    WHEN sub.status = 'TRIAL' AND NOT has_access THEN 'Your free trial has expired.'
    WHEN sub.status = 'ACTIVE' AND NOT has_access THEN 'Your subscription has expired.'
    WHEN sub.status = 'CANCELLED' AND NOT has_access THEN 'Your cancelled subscription has ended.'
    WHEN sub.status = 'EXPIRED' THEN 'Your subscription has expired.'
    ELSE NULL
  END;

  RETURN jsonb_build_object(
    'has_access', has_access,
    'status', sub.status,
    'reason', reason,
    'plan_name', sub.plan_name,
    'trial_ends_at', sub.trial_ends_at,
    'paid_through_at', sub.paid_through_at,
    'grace_period_ends_at', sub.grace_period_ends_at,
    'renews_at', sub.renews_at,
    'billing_cycle', sub.billing_cycle,
    'grace_period_days', grace_days
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_subscription_entitlement(uuid) TO authenticated;

-- ═══════════════════════════════════════════════════════════════════════
-- 6. Notification enqueue
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.enqueue_subscription_notification(
  p_org_id uuid,
  p_user_id uuid,
  p_event_type text,
  p_channel text DEFAULT 'IN_APP',
  p_subject text DEFAULT '',
  p_body text DEFAULT '',
  p_dedupe_key text DEFAULT NULL,
  p_scheduled_for timestamptz DEFAULT now()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  dedupe text;
  notif_id uuid;
BEGIN
  dedupe := COALESCE(p_dedupe_key, p_org_id || ':' || p_event_type || ':' || p_channel || ':' || extract(epoch from p_scheduled_for)::bigint::text);

  INSERT INTO public.subscription_notifications (org_id, user_id, event_type, channel, subject, body, dedupe_key, scheduled_for)
  VALUES (p_org_id, p_user_id, p_event_type, p_channel, p_subject, p_body, dedupe, p_scheduled_for)
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id INTO notif_id;

  RETURN notif_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.enqueue_subscription_notification(uuid, uuid, text, text, text, text, text, timestamptz) TO service_role;

-- ═══════════════════════════════════════════════════════════════════════
-- 7. Background lifecycle monitor
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.process_subscription_lifecycle()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  grace_days integer;
  sub record;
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
    7
  );

  trial_7d := now() + interval '7 days';
  trial_3d := now() + interval '3 days';
  trial_1d := now() + interval '1 day';
  sub_7d := now() + interval '7 days';
  sub_3d := now() + interval '3 days';
  sub_1d := now() + interval '1 day';

  -- ── TRIAL subscriptions ──
  FOR sub IN
    SELECT os.id, os.org_id, os.status, os.trial_ends_at, os.paid_through_at,
           os.grace_period_ends_at, os.last_notification_at, os.last_notification_type
      FROM public.org_subscriptions os
      WHERE os.status = 'TRIAL'
      ORDER BY os.org_id
  LOOP
    SELECT o.owner_user_id INTO org_owner_id
      FROM public.organisations o WHERE o.id = sub.org_id;

    -- Trial expired
    IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= now() THEN
      UPDATE public.org_subscriptions
        SET status = 'EXPIRED', access_restricted_at = now(), updated_at = now()
        WHERE id = sub.id AND status = 'TRIAL';

      PERFORM public.enqueue_subscription_notification(
        sub.org_id, org_owner_id, 'trial_expired', 'IN_APP',
        'Your free trial has expired',
        'Your DairiQ free trial has expired. Renew your subscription to restore full access to your farm management features.',
        sub.org_id || ':trial_expired:IN_APP'
      );
      PERFORM public.enqueue_subscription_notification(
        sub.org_id, org_owner_id, 'trial_expired', 'EMAIL',
        'Your DairiQ free trial has expired',
        'Your DairiQ free trial has expired. Renew your subscription to restore full access to your farm management features.',
        sub.org_id || ':trial_expired:EMAIL'
      );
      UPDATE public.org_subscriptions
        SET last_notification_at = now(), last_notification_type = 'trial_expired'
        WHERE id = sub.id;
      CONTINUE;
    END IF;

    -- Trial 7-day warning
    IF sub.trial_ends_at IS NOT NULL AND sub.trial_ends_at <= trial_7d AND sub.trial_ends_at > trial_3d THEN
      IF sub.last_notification_type IS DISTINCT FROM 'trial_7d' THEN
        PERFORM public.enqueue_subscription_notification(
          sub.org_id, org_owner_id, 'trial_expiring_7d', 'IN_APP',
          'Your free trial expires in 7 days',
          'Your DairiQ free trial expires in 7 days. Choose a plan to continue using all features after your trial ends.',
          sub.org_id || ':trial_7d:IN_APP'
        );
        PERFORM public.enqueue_subscription_notification(
          sub.org_id, org_owner_id, 'trial_expiring_7d', 'EMAIL',
          'Your DairiQ free trial expires in 7 days',
          'Your DairiQ free trial expires in 7 days. Choose a plan to continue using all features after your trial ends.',
          sub.org_id || ':trial_7d:EMAIL'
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
          sub.org_id || ':trial_3d:IN_APP'
        );
        PERFORM public.enqueue_subscription_notification(
          sub.org_id, org_owner_id, 'trial_expiring_3d', 'EMAIL',
          'Your DairiQ free trial expires in 3 days',
          'Your DairiQ free trial expires in 3 days. Choose a plan now to avoid losing access.',
          sub.org_id || ':trial_3d:EMAIL'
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
          sub.org_id || ':trial_1d:IN_APP'
        );
        PERFORM public.enqueue_subscription_notification(
          sub.org_id, org_owner_id, 'trial_expiring_1d', 'EMAIL',
          'Your DairiQ free trial expires tomorrow',
          'Your DairiQ free trial expires tomorrow. Choose a plan now to keep your farm management features.',
          sub.org_id || ':trial_1d:EMAIL'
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
      ORDER BY os.org_id
  LOOP
    SELECT o.owner_user_id INTO org_owner_id
      FROM public.organisations o WHERE o.id = sub.org_id;

    -- Set grace period if paid_through_at has passed but no grace period yet
    IF sub.paid_through_at IS NOT NULL AND sub.paid_through_at <= now()
       AND sub.grace_period_ends_at IS NULL THEN
      UPDATE public.org_subscriptions
        SET grace_period_ends_at = now() + (grace_days || ' days')::interval,
            updated_at = now()
        WHERE id = sub.id;

      PERFORM public.enqueue_subscription_notification(
        sub.org_id, org_owner_id, 'payment_overdue', 'IN_APP',
        'Your subscription payment is overdue',
        'Your DairiQ subscription payment is overdue. You have ' || grace_days || ' days to pay before access is restricted.',
        sub.org_id || ':payment_overdue:IN_APP'
      );
      PERFORM public.enqueue_subscription_notification(
        sub.org_id, org_owner_id, 'payment_overdue', 'EMAIL',
        'Your subscription payment is overdue',
        'Your DairiQ subscription payment is overdue. You have ' || grace_days || ' days to pay before access is restricted.',
        sub.org_id || ':payment_overdue:EMAIL'
      );
      UPDATE public.org_subscriptions
        SET last_notification_at = now(), last_notification_type = 'payment_overdue'
        WHERE id = sub.id;
      CONTINUE;
    END IF;

    -- Grace period expired → restrict
    IF sub.grace_period_ends_at IS NOT NULL AND sub.grace_period_ends_at <= now() THEN
      UPDATE public.org_subscriptions
        SET status = 'EXPIRED', access_restricted_at = now(), updated_at = now()
        WHERE id = sub.id AND status = 'ACTIVE';

      PERFORM public.enqueue_subscription_notification(
        sub.org_id, org_owner_id, 'access_restricted', 'IN_APP',
        'Your DairiQ access is now restricted',
        'Your subscription has expired and access to farm management features is now restricted. Renew your subscription to restore full access.',
        sub.org_id || ':access_restricted:IN_APP'
      );
      PERFORM public.enqueue_subscription_notification(
        sub.org_id, org_owner_id, 'access_restricted', 'EMAIL',
        'Your DairiQ access is now restricted',
        'Your subscription has expired and access to farm management features is now restricted. Renew your subscription to restore full access.',
        sub.org_id || ':access_restricted:EMAIL'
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
            sub.org_id || ':sub_7d:IN_APP'
          );
          PERFORM public.enqueue_subscription_notification(
            sub.org_id, org_owner_id, 'subscription_expiring_7d', 'EMAIL',
            'Your subscription expires in 7 days',
            'Your DairiQ subscription expires in 7 days. Renew now to keep your farm management features.',
            sub.org_id || ':sub_7d:EMAIL'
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
            sub.org_id || ':sub_3d:IN_APP'
          );
          PERFORM public.enqueue_subscription_notification(
            sub.org_id, org_owner_id, 'subscription_expiring_3d', 'EMAIL',
            'Your subscription expires in 3 days',
            'Your DairiQ subscription expires in 3 days. Renew now to avoid losing access.',
            sub.org_id || ':sub_3d:EMAIL'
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
            sub.org_id || ':sub_1d:IN_APP'
          );
          PERFORM public.enqueue_subscription_notification(
            sub.org_id, org_owner_id, 'subscription_expiring_1d', 'EMAIL',
            'Your subscription expires tomorrow',
            'Your DairiQ subscription expires tomorrow. Renew now to keep your farm management features.',
            sub.org_id || ':sub_1d:EMAIL'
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
        sub.org_id || ':sub_expired_cancelled:IN_APP'
      );
      PERFORM public.enqueue_subscription_notification(
        sub.org_id, org_owner_id, 'subscription_expired', 'EMAIL',
        'Your subscription has expired',
        'Your cancelled DairiQ subscription has now expired. Access to farm management features is restricted. Renew anytime to restore access.',
        sub.org_id || ':sub_expired_cancelled:EMAIL'
      );
      UPDATE public.org_subscriptions
        SET last_notification_at = now(), last_notification_type = 'sub_expired_cancelled'
        WHERE id = sub.id;
    END IF;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_subscription_lifecycle() TO service_role;

-- ═══════════════════════════════════════════════════════════════════════
-- 8. Updated activate_subscription (adds paid_through_at)
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.activate_subscription(
  p_org_id uuid,
  p_plan_id uuid,
  p_billing_cycle text,
  p_payment_method text,
  p_amount numeric,
  p_currency text DEFAULT 'KES'::text,
  p_provider_ref text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_renews_at timestamptz;
  v_actual_amount numeric;
  v_is_free boolean;
BEGIN
  IF NOT public.is_org_manager(p_org_id) AND NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only an organisation owner or admin can activate a plan.');
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE id = p_plan_id AND is_active = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected plan is not available.');
  END IF;

  v_is_free := COALESCE(v_plan.monthly_price, 0) = 0 AND COALESCE(v_plan.annual_price, 0) = 0;
  IF NOT v_is_free THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paid plans must be activated through checkout.');
  END IF;

  v_actual_amount := 0;
  v_renews_at := CASE
    WHEN p_billing_cycle = 'annual' THEN now() + interval '1 year'
    ELSE now() + interval '1 month'
  END;

  INSERT INTO public.org_subscriptions (org_id, plan_id, status, billing_cycle, started_at, renews_at, paid_through_at, payment_method, cancelled_at, trial_ends_at, grace_period_ends_at, access_restricted_at, updated_at)
  VALUES (p_org_id, p_plan_id, 'ACTIVE', p_billing_cycle, now(), v_renews_at, v_renews_at, p_payment_method, NULL, NULL, NULL, NULL, now())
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

  INSERT INTO public.payments (org_id, subscription_id, amount, currency, payment_method, provider, provider_ref, status, billing_cycle, plan_id, completed_at)
  VALUES (p_org_id, v_sub.id, v_actual_amount, p_currency, p_payment_method, COALESCE(p_payment_method, 'free'), p_provider_ref, 'COMPLETED', p_billing_cycle, p_plan_id, now());

  RETURN jsonb_build_object('success', true, 'subscription_id', v_sub.id, 'renews_at', v_renews_at, 'paid_through_at', v_renews_at);
END;
$function$;

-- Re-grant execute on activate_subscription
REVOKE EXECUTE ON FUNCTION public.activate_subscription(uuid, uuid, text, text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_subscription(uuid, uuid, text, text, numeric, text, text) TO authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════
-- 9. Helper functions for RLS policies
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.farm_org_id(p_farm_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT org_id FROM public.farms WHERE id = p_farm_id;
$$;

GRANT EXECUTE ON FUNCTION public.farm_org_id(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.user_has_farm_access_with_subscription(p_farm_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  org_id uuid;
BEGIN
  IF NOT public.user_has_farm_access(p_farm_id) THEN
    RETURN false;
  END IF;

  org_id := public.farm_org_id(p_farm_id);
  IF org_id IS NULL THEN
    RETURN false;
  END IF;

  RETURN public.has_active_subscription(org_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.user_has_farm_access_with_subscription(uuid) TO authenticated;

-- ═══════════════════════════════════════════════════════════════════════
-- 10. RLS policy updates on farm data tables (INSERT + UPDATE only)
-- ═══════════════════════════════════════════════════════════════════════

-- animals
DROP POLICY IF EXISTS "insert_own_animals" ON public.animals;
CREATE POLICY "insert_own_animals" ON public.animals FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_animals" ON public.animals;
CREATE POLICY "update_own_animals" ON public.animals FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- milk_records
DROP POLICY IF EXISTS "insert_own_milk" ON public.milk_records;
CREATE POLICY "insert_own_milk" ON public.milk_records FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_milk" ON public.milk_records;
CREATE POLICY "update_own_milk" ON public.milk_records FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- health_events
DROP POLICY IF EXISTS "insert_own_health" ON public.health_events;
CREATE POLICY "insert_own_health" ON public.health_events FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_health" ON public.health_events;
CREATE POLICY "update_own_health" ON public.health_events FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- expenses
DROP POLICY IF EXISTS "insert_own_expenses" ON public.expenses;
CREATE POLICY "insert_own_expenses" ON public.expenses FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_expenses" ON public.expenses;
CREATE POLICY "update_own_expenses" ON public.expenses FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- milk_sales
DROP POLICY IF EXISTS "insert_own_milk_sales" ON public.milk_sales;
CREATE POLICY "insert_own_milk_sales" ON public.milk_sales FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_milk_sales" ON public.milk_sales;
CREATE POLICY "update_own_milk_sales" ON public.milk_sales FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- farm_tasks
DROP POLICY IF EXISTS "insert_own_farm_tasks" ON public.farm_tasks;
CREATE POLICY "insert_own_farm_tasks" ON public.farm_tasks FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_farm_tasks" ON public.farm_tasks;
CREATE POLICY "update_own_farm_tasks" ON public.farm_tasks FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- breeding_events
DROP POLICY IF EXISTS "insert_own_breeding" ON public.breeding_events;
CREATE POLICY "insert_own_breeding" ON public.breeding_events FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_breeding" ON public.breeding_events;
CREATE POLICY "update_own_breeding" ON public.breeding_events FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- feed_inventory
DROP POLICY IF EXISTS "insert_own_feed_inventory" ON public.feed_inventory;
CREATE POLICY "insert_own_feed_inventory" ON public.feed_inventory FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_feed_inventory" ON public.feed_inventory;
CREATE POLICY "update_own_feed_inventory" ON public.feed_inventory FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- feed_transactions
DROP POLICY IF EXISTS "insert_own_feed_transactions" ON public.feed_transactions;
CREATE POLICY "insert_own_feed_transactions" ON public.feed_transactions FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_feed_transactions" ON public.feed_transactions;
CREATE POLICY "update_own_feed_transactions" ON public.feed_transactions FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- ration_plans
DROP POLICY IF EXISTS "insert_own_ration_plans" ON public.ration_plans;
CREATE POLICY "insert_own_ration_plans" ON public.ration_plans FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_ration_plans" ON public.ration_plans;
CREATE POLICY "update_own_ration_plans" ON public.ration_plans FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- ration_components
DROP POLICY IF EXISTS "insert_own_ration_components" ON public.ration_components;
CREATE POLICY "insert_own_ration_components" ON public.ration_components FOR INSERT
  TO authenticated WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));
DROP POLICY IF EXISTS "update_own_ration_components" ON public.ration_components;
CREATE POLICY "update_own_ration_components" ON public.ration_components FOR UPDATE
  TO authenticated USING (public.user_has_farm_access_with_subscription(farm_id))
  WITH CHECK (public.user_has_farm_access_with_subscription(farm_id));

-- ═══════════════════════════════════════════════════════════════════════
-- 11. Schedule background job
-- ═══════════════════════════════════════════════════════════════════════

SELECT cron.schedule(
  'process-subscription-lifecycle-hourly',
  '5 * * * *',
  $$SELECT public.process_subscription_lifecycle();$$
);

CREATE INDEX IF NOT EXISTS idx_org_subscriptions_status
  ON public.org_subscriptions (status);
