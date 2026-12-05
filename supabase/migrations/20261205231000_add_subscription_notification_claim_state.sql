ALTER TABLE public.subscription_notifications
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_subscription_notifications_stale_claims
  ON public.subscription_notifications(status,claimed_at)
  WHERE status='PROCESSING';