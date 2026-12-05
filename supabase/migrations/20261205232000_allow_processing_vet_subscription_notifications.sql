ALTER TABLE public.vet_subscription_notifications
  DROP CONSTRAINT IF EXISTS vet_subscription_notifications_status_check;
ALTER TABLE public.vet_subscription_notifications
  ADD CONSTRAINT vet_subscription_notifications_status_check
  CHECK (status IN ('PENDING','PROCESSING','SENT','FAILED','SKIPPED'));