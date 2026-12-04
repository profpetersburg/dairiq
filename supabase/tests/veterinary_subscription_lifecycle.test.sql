-- Veterinary subscription reminder and grace-period lifecycle tests.
BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(6);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  ('51000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'trial-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('51000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'expired-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('51000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pending-payment-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.vet_billing_accounts (id, account_type, owner_user_id)
VALUES
  ('52000000-0000-4000-8000-000000000001', 'INDIVIDUAL', '51000000-0000-4000-8000-000000000001'),
  ('52000000-0000-4000-8000-000000000002', 'INDIVIDUAL', '51000000-0000-4000-8000-000000000002'),
  ('52000000-0000-4000-8000-000000000003', 'INDIVIDUAL', '51000000-0000-4000-8000-000000000003')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.vet_subscriptions (
  id, billing_account_id, status, billing_cycle, currency, amount,
  trial_ends_at, paid_through_at
) VALUES
  ('53000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000001', 'TRIALING', 'monthly', 'KES', 1500, now() + interval '7 days', NULL),
  ('53000000-0000-4000-8000-000000000002', '52000000-0000-4000-8000-000000000002', 'TRIALING', 'monthly', 'KES', 1500, now() - interval '10 days', NULL),
  ('53000000-0000-4000-8000-000000000003', '52000000-0000-4000-8000-000000000003', 'ACTIVE', 'monthly', 'KES', 1500, NULL, now() - interval '1 day')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.vet_payment_transactions (
  id, subscription_id, provider, provider_reference, amount, currency, status
) VALUES (
  '54000000-0000-4000-8000-000000000001',
  '53000000-0000-4000-8000-000000000003',
  'PAYSTACK', 'VET-LIFECYCLE-PENDING', 1500, 'KES', 'PENDING'
)
ON CONFLICT (id) DO NOTHING;

SELECT public.process_vet_subscription_lifecycle();

SELECT is(
  (SELECT count(*)::integer FROM public.vet_subscription_notifications
   WHERE subscription_id = '53000000-0000-4000-8000-000000000001'),
  2,
  'trial ending in seven days queues one in-app and one email reminder'
);
SELECT public.process_vet_subscription_lifecycle();
SELECT is(
  (SELECT count(*)::integer FROM public.vet_subscription_notifications
   WHERE subscription_id = '53000000-0000-4000-8000-000000000001'),
  2,
  'repeated lifecycle runs do not duplicate reminders'
);
SELECT is(
  (SELECT status FROM public.vet_subscriptions WHERE id = '53000000-0000-4000-8000-000000000002'),
  'EXPIRED',
  'trial past the configured grace period is expired'
);
SELECT is(
  (SELECT count(*)::integer FROM public.vet_subscription_notifications
   WHERE subscription_id = '53000000-0000-4000-8000-000000000002'),
  2,
  'subscription expiry queues in-app and email notifications'
);
SELECT is(
  (SELECT status FROM public.vet_subscriptions WHERE id = '53000000-0000-4000-8000-000000000003'),
  'ACTIVE',
  'a recent pending payment prevents automatic subscription expiry'
);
SELECT is(
  (SELECT count(*)::integer FROM public.vet_subscription_notifications
   WHERE subscription_id = '53000000-0000-4000-8000-000000000001' AND status = 'PENDING'),
  2,
  'notification worker receives pending in-app and email queue entries'
);

SELECT * FROM finish();
ROLLBACK;
