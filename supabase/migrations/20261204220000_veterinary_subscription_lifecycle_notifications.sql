-- Veterinary subscription lifecycle reminders and expiry enforcement.
-- Payments remain user-initiated; this job never charges a payment method.
CREATE TABLE IF NOT EXISTS public.vet_subscription_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES public.vet_subscriptions(id) ON DELETE CASCADE,
  billing_account_id uuid NOT NULL REFERENCES public.vet_billing_accounts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('IN_APP','EMAIL')),
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED','SKIPPED')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  dedupe_key text NOT NULL UNIQUE,
  scheduled_for timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vet_subscription_notifications_queue
  ON public.vet_subscription_notifications(status, scheduled_for, created_at);
CREATE INDEX IF NOT EXISTS idx_vet_subscription_notifications_user
  ON public.vet_subscription_notifications(user_id, created_at DESC);

ALTER TABLE public.vet_subscription_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vet_subscription_notifications_read_own ON public.vet_subscription_notifications;
CREATE POLICY vet_subscription_notifications_read_own
  ON public.vet_subscription_notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_super_admin());
DROP POLICY IF EXISTS vet_subscription_notifications_update_read_own ON public.vet_subscription_notifications;
CREATE POLICY vet_subscription_notifications_update_read_own
  ON public.vet_subscription_notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.vet_subscription_notifications FROM anon, authenticated;
GRANT SELECT ON public.vet_subscription_notifications TO authenticated;
GRANT UPDATE (read_at) ON public.vet_subscription_notifications TO authenticated;
GRANT ALL ON public.vet_subscription_notifications TO service_role;

CREATE OR REPLACE FUNCTION public.process_vet_subscription_lifecycle()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub record;
  v_user_id uuid;
  v_deadline timestamptz;
  v_grace_end timestamptz;
  v_days integer;
  v_event text;
  v_subject text;
  v_body text;
  v_channel text;
  v_grace_days integer;
  v_pending boolean;
  v_queued integer := 0;
  v_expired integer := 0;
BEGIN
  SELECT grace_period_days INTO v_grace_days
  FROM public.vet_platform_settings WHERE id = 1;
  v_grace_days := COALESCE(v_grace_days, 7);

  FOR v_sub IN
    SELECT s.id, s.billing_account_id, s.status, s.trial_ends_at,
           s.paid_through_at, s.current_period_ends_at, s.grace_period_ends_at,
           ba.account_type, ba.owner_user_id, ba.clinic_id
    FROM public.vet_subscriptions s
    JOIN public.vet_billing_accounts ba ON ba.id = s.billing_account_id
    WHERE s.status IN ('TRIALING','ACTIVE','PAST_DUE')
    ORDER BY s.updated_at
    FOR UPDATE OF s SKIP LOCKED
  LOOP
    v_event := NULL;
    IF v_sub.status = 'TRIALING' THEN
      v_deadline := v_sub.trial_ends_at;
    ELSIF v_sub.status = 'PAST_DUE' THEN
      v_deadline := v_sub.grace_period_ends_at;
    ELSE
      v_deadline := COALESCE(v_sub.paid_through_at, v_sub.current_period_ends_at);
    END IF;

    IF v_deadline IS NULL THEN
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.vet_payment_transactions p
      WHERE p.subscription_id = v_sub.id
        AND p.status = 'PENDING'
        AND p.created_at > now() - interval '30 minutes'
    ) INTO v_pending;

    IF v_deadline <= now() AND NOT v_pending THEN
      IF v_sub.status IN ('TRIALING','ACTIVE') THEN
        v_grace_end := COALESCE(v_sub.grace_period_ends_at, v_deadline + make_interval(days => v_grace_days));
        IF v_grace_end <= now() THEN
          UPDATE public.vet_subscriptions
          SET status = 'EXPIRED', grace_period_ends_at = v_grace_end, updated_at = now()
          WHERE id = v_sub.id;
          v_event := 'SUBSCRIPTION_EXPIRED';
          v_expired := v_expired + 1;
        ELSE
          UPDATE public.vet_subscriptions
          SET status = 'PAST_DUE', grace_period_ends_at = v_grace_end, updated_at = now()
          WHERE id = v_sub.id;
          v_event := 'PAYMENT_PAST_DUE';
        END IF;
      ELSIF v_sub.status = 'PAST_DUE' THEN
        UPDATE public.vet_subscriptions
        SET status = 'EXPIRED', updated_at = now()
        WHERE id = v_sub.id;
        v_event := 'SUBSCRIPTION_EXPIRED';
        v_expired := v_expired + 1;
      END IF;
    ELSE
      v_days := ceil(extract(epoch FROM (v_deadline - now())) / 86400.0)::integer;
      IF v_days IN (7,3,1,0) THEN
        IF v_sub.status = 'TRIALING' THEN
          v_event := 'TRIAL_ENDS_' || v_days::text || 'D';
        ELSIF v_sub.status = 'ACTIVE' THEN
          v_event := 'RENEWAL_DUE_' || v_days::text || 'D';
        ELSIF v_sub.status = 'PAST_DUE' THEN
          v_event := 'GRACE_PERIOD_' || v_days::text || 'D';
        END IF;
      END IF;
    END IF;

    IF v_event IS NULL THEN
      CONTINUE;
    END IF;

    v_subject := CASE v_event
      WHEN 'SUBSCRIPTION_EXPIRED' THEN 'Your DairiQ veterinary subscription has expired'
      WHEN 'PAYMENT_PAST_DUE' THEN 'Your DairiQ veterinary subscription payment is overdue'
      ELSE 'DairiQ veterinary subscription reminder'
    END;
    v_body := CASE v_event
      WHEN 'SUBSCRIPTION_EXPIRED' THEN 'Your veterinary subscription has expired after the grace period. Renew your plan to restore subscription-gated features.'
      WHEN 'PAYMENT_PAST_DUE' THEN 'Your veterinary subscription payment is overdue. Please renew your plan before the grace period ends.'
      ELSE 'Your veterinary subscription is approaching its renewal or trial end date. Open Veterinary Billing to review your plan and complete payment.'
    END;

    IF v_sub.account_type = 'INDIVIDUAL' AND v_sub.owner_user_id IS NOT NULL THEN
      v_user_id := v_sub.owner_user_id;
      FOREACH v_channel IN ARRAY ARRAY['IN_APP','EMAIL'] LOOP
        INSERT INTO public.vet_subscription_notifications (
          subscription_id, billing_account_id, user_id, event_type, channel,
          subject, body, dedupe_key
        ) VALUES (
          v_sub.id, v_sub.billing_account_id, v_user_id, v_event, v_channel,
          v_subject, v_body, concat(v_sub.id, ':', v_user_id, ':', v_event, ':', v_channel)
        ) ON CONFLICT (dedupe_key) DO NOTHING;
        IF FOUND THEN v_queued := v_queued + 1; END IF;
      END LOOP;
    ELSIF v_sub.account_type = 'CLINIC' AND v_sub.clinic_id IS NOT NULL THEN
      FOR v_user_id IN
        SELECT m.user_id
        FROM public.vet_clinic_memberships m
        WHERE m.clinic_id = v_sub.clinic_id
          AND m.status = 'ACTIVE'
          AND m.role IN ('OWNER','CLINIC_ADMIN')
      LOOP
        FOREACH v_channel IN ARRAY ARRAY['IN_APP','EMAIL'] LOOP
          INSERT INTO public.vet_subscription_notifications (
            subscription_id, billing_account_id, user_id, event_type, channel,
            subject, body, dedupe_key
          ) VALUES (
            v_sub.id, v_sub.billing_account_id, v_user_id, v_event, v_channel,
            v_subject, v_body, concat(v_sub.id, ':', v_user_id, ':', v_event, ':', v_channel)
          ) ON CONFLICT (dedupe_key) DO NOTHING;
          IF FOUND THEN v_queued := v_queued + 1; END IF;
        END LOOP;
      END LOOP;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('queued', v_queued, 'expired', v_expired);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.process_vet_subscription_lifecycle()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_vet_subscription_lifecycle()
  TO service_role;

COMMENT ON FUNCTION public.process_vet_subscription_lifecycle() IS
  'Queues idempotent vet trial/renewal/grace notifications and expires subscriptions after grace. It never charges a payment method.';
