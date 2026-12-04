-- End-to-end commercial ledger test using a disposable local database.
-- No real Paystack calls or live payouts are made.

BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(24);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) VALUES
  ('41000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'commercial-owner@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('41000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'commercial-vet@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('41000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'payout-admin@vet-test.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = replica;
INSERT INTO public.farms (id, name, location, user_id)
VALUES ('42000000-0000-4000-8000-000000000001', 'Commercial Test Farm', 'Nakuru', '41000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.farm_memberships (farm_id, user_id, role, status)
VALUES ('42000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', 'FARM_OWNER', 'ACTIVE')
ON CONFLICT (farm_id, user_id) DO NOTHING;

INSERT INTO public.veterinarian_profiles (
  user_id, full_name, registration_number, qualification,
  verification_status, reviewed_by, reviewed_at
) VALUES (
  '41000000-0000-4000-8000-000000000002', 'Commercial Test Vet',
  'VET-COMM-002', 'DVM', 'APPROVED',
  '41000000-0000-4000-8000-000000000001', now()
)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.farm_veterinarians (
  farm_id, veterinarian_user_id, relationship_type, status, requested_by
) VALUES (
  '42000000-0000-4000-8000-000000000001',
  '41000000-0000-4000-8000-000000000002',
  'APPOINTMENT', 'ACCEPTED', '41000000-0000-4000-8000-000000000001'
)
ON CONFLICT (farm_id, veterinarian_user_id, relationship_type) DO NOTHING;

INSERT INTO public.vet_consultations (
  id, farm_id, veterinarian_user_id, scheduled_at, reason, status, created_by, completed_at
) VALUES (
  '43000000-0000-4000-8000-000000000001',
  '42000000-0000-4000-8000-000000000001',
  '41000000-0000-4000-8000-000000000002',
  now() - interval '1 day', 'Commercial invoice test', 'COMPLETED',
  '41000000-0000-4000-8000-000000000002', now()
)
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = origin;

UPDATE public.vet_platform_settings
SET currency = 'KES', consultation_commission_percent = 10
WHERE id = 1;

INSERT INTO public.vet_billing_accounts (id, account_type, owner_user_id)
VALUES ('44000000-0000-4000-8000-000000000001', 'INDIVIDUAL', '41000000-0000-4000-8000-000000000002')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.platform_users (user_id, platform_role)
VALUES ('41000000-0000-4000-8000-000000000003', 'SUPER_ADMIN')
ON CONFLICT (user_id) DO NOTHING;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '41000000-0000-4000-8000-000000000001', true);
SELECT throws_ok(
  $$sql$SELECT public.update_vet_platform_settings('KES', 100, 1000, 200, 2000, 10, 7)$$,
  '42501', NULL,
  'ordinary farm owner cannot change platform veterinary pricing'
);
RESET ROLE;

SET LOCAL ROLE service_role;
-- A service-role webhook/edge-function call has no end-user JWT subject.
-- Clear the farm owner's earlier test claim so the self-scope access helper
-- evaluates the veterinarian as a trusted service operation, not a user probe.
SELECT set_config('request.jwt.claim.sub', '', true);
-- Keep later assertions well-formed even if invoice issuance regresses.
SELECT set_config('test.vet_invoice_id', '00000000-0000-4000-8000-000000000000', true);

SELECT lives_ok(
  $$sql$SELECT set_config('test.vet_invoice_id',
    public.issue_vet_consultation_invoice(
      '43000000-0000-4000-8000-000000000001',
      '44000000-0000-4000-8000-000000000001',
      1000.00,
      now() + interval '14 days'
    )::text, true)$$,
  'trusted service role can issue an invoice for a completed consultation'
);

SELECT is(
  (SELECT gross_amount FROM public.vet_consultation_invoices WHERE id = current_setting('test.vet_invoice_id')::uuid),
  1000.00::numeric,
  'invoice snapshots the consultation gross amount'
);
SELECT is(
  (SELECT platform_commission FROM public.vet_consultation_invoices WHERE id = current_setting('test.vet_invoice_id')::uuid),
  100.00::numeric,
  'invoice snapshots the configured 10 percent platform commission'
);
SELECT is(
  (SELECT vet_net_amount FROM public.vet_consultation_invoices WHERE id = current_setting('test.vet_invoice_id')::uuid),
  900.00::numeric,
  'invoice calculates the veterinarian net amount'
);
SELECT is(
  (SELECT status FROM public.vet_payout_ledger WHERE invoice_id = current_setting('test.vet_invoice_id')::uuid),
  'PENDING',
  'payout ledger remains pending until successful payment'
);

SELECT lives_ok(
  $sql$INSERT INTO public.vet_payment_transactions (
    id, invoice_id, provider, provider_reference, amount, currency, status
  ) VALUES (
    '45000000-0000-4000-8000-000000000001',
    current_setting('test.vet_invoice_id')::uuid,
    'PAYSTACK', 'VET-COMM-PAYMENT-001', 1000.00, 'KES', 'PENDING'
  )$sql$,
  'trusted service role can create a pending provider transaction'
);

SELECT lives_ok(
  $$sql$SELECT public.confirm_vet_consultation_payment(
    '45000000-0000-4000-8000-000000000001',
    'VET-COMM-PAYMENT-001', 1000.00, 'KES', '{"status":"success"}'::jsonb
  )$$,
  'verified provider payment can be confirmed'
);

SELECT is(
  (SELECT status FROM public.vet_payment_transactions WHERE id = '45000000-0000-4000-8000-000000000001'),
  'SUCCEEDED',
  'provider transaction is marked succeeded'
);
SELECT is(
  (SELECT status FROM public.vet_consultation_invoices WHERE id = current_setting('test.vet_invoice_id')::uuid),
  'PAID',
  'invoice is marked paid'
);
SELECT is(
  (SELECT status FROM public.vet_payout_ledger WHERE invoice_id = current_setting('test.vet_invoice_id')::uuid),
  'AVAILABLE',
  'veterinarian net amount becomes available in the payout ledger'
);
SELECT is(
  (SELECT public.confirm_vet_consultation_payment(
    '45000000-0000-4000-8000-000000000001',
    'VET-COMM-PAYMENT-001', 1000.00, 'KES', '{"status":"success"}'::jsonb
  )->>'already_processed'),
  'true',
  'duplicate payment confirmation is idempotent'
);


SELECT lives_ok(
  $sql$INSERT INTO public.vet_subscriptions (
    id, billing_account_id, status, billing_cycle, currency, amount
  ) VALUES (
    '46000000-0000-4000-8000-000000000001',
    '44000000-0000-4000-8000-000000000001',
    'PAST_DUE', 'monthly', 'KES', 1500.00
  )$sql$,
  'trusted service role can provision a veterinary subscription'
);

SELECT lives_ok(
  $sql$INSERT INTO public.vet_payment_transactions (
    id, subscription_id, provider, provider_reference, amount, currency, status
  ) VALUES (
    '47000000-0000-4000-8000-000000000001',
    '46000000-0000-4000-8000-000000000001',
    'PAYSTACK', 'VET-SUB-PAYMENT-001', 1500.00, 'KES', 'PENDING'
  )$sql$,
  'trusted service role can create a pending subscription payment'
);

SELECT lives_ok(
  $sql$sql$SELECT public.confirm_vet_subscription_payment(
    '47000000-0000-4000-8000-000000000001',
    'VET-SUB-PAYMENT-001', 1500.00, 'KES', '{"status":"success"}'::jsonb
  )$sql$,
  'verified subscription payment can activate the subscription'
);

SELECT is(
  (SELECT status FROM public.vet_subscriptions WHERE id = '46000000-0000-4000-8000-000000000001'),
  'ACTIVE',
  'subscription is activated only after successful payment confirmation'
);
SELECT is(
  (SELECT status FROM public.vet_payment_transactions WHERE id = '47000000-0000-4000-8000-000000000001'),
  'SUCCEEDED',
  'subscription payment transaction is marked succeeded'
);
SELECT ok(
  (SELECT paid_through_at > now() AND current_period_ends_at > current_period_starts_at
   FROM public.vet_subscriptions WHERE id = '46000000-0000-4000-8000-000000000001'),
  'successful payment establishes a future paid-through date'
);
SELECT is(
  (SELECT public.confirm_vet_subscription_payment(
    '47000000-0000-4000-8000-000000000001',
    'VET-SUB-PAYMENT-001', 1500.00, 'KES', '{"status":"success"}'::jsonb
  )->>'already_processed'),
  'true',
  'duplicate subscription webhook confirmation is idempotent'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '41000000-0000-4000-8000-000000000002', true);
SELECT throws_ok(
  $sql$SELECT public.record_vet_payout_reconciliation(
    (SELECT id FROM public.vet_payout_ledger WHERE invoice_id = current_setting('test.vet_invoice_id')::uuid),
    'BANK-TRANSFER-TEST-001'
  )$sql$,
  '42501', NULL,
  'ordinary veterinarian cannot reconcile their own payout'
);

SELECT set_config('request.jwt.claim.sub', '41000000-0000-4000-8000-000000000003', true);
SELECT lives_ok(
  $sql$SELECT public.record_vet_payout_reconciliation(
    (SELECT id FROM public.vet_payout_ledger WHERE invoice_id = current_setting('test.vet_invoice_id')::uuid),
    'BANK-TRANSFER-TEST-001'
  )$sql$,
  'platform superadmin can record an external payout reference'
);
SELECT is(
  (SELECT status FROM public.vet_payout_ledger WHERE invoice_id = current_setting('test.vet_invoice_id')::uuid),
  'PAID',
  'payout ledger is marked paid only after reconciliation'
);
SELECT is(
  (SELECT public.record_vet_payout_reconciliation(
    (SELECT id FROM public.vet_payout_ledger WHERE invoice_id = current_setting('test.vet_invoice_id')::uuid),
    'BANK-TRANSFER-TEST-001'
  )->>'already_reconciled'),
  'true',
  'repeating the same payout reference is idempotent'
);
SELECT throws_ok(
  $sql$SELECT public.record_vet_payout_reconciliation(
    (SELECT id FROM public.vet_payout_ledger WHERE invoice_id = current_setting('test.vet_invoice_id')::uuid),
    'DIFFERENT-REFERENCE'
  )$sql$,
  '22023', NULL,
  'a paid payout cannot be silently changed to another reference'
);
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
