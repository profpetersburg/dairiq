# DairiQ veterinary staging end-to-end checklist

Run this only against the isolated staging app and Supabase project. Never use production accounts, payment credentials, phone numbers or payout destinations.

## Preconditions

- The Bolt staging app is deployed from the exact commit under test.
- Supabase staging project ref is `qggzkwovufvxcqyuxzla`.
- The staging migration preview is clean; apply only after reviewing any new migrations.
- Test superuser `ecodropstechologies@gmail.com` can sign in and complete 2FA.
- A separate farmer test account owns a disposable test farm with at least two test animals.
- A separate veterinarian test account has submitted a profile and test registration documents.
- Paystack is configured with a rotated test key; M-Pesa uses Daraja sandbox credentials and a test callback.
- Email/SMS providers are configured with test-safe recipients. No live payout rails are enabled.

## Vet onboarding and approval

1. Sign in as the test veterinarian and complete the vet profile.
2. Upload registration and qualification evidence.
3. Sign in as the staging superuser and open Vet Verification.
4. Review the profile and documents; approve the vet.
5. Confirm the veterinarian can access the vet portal and an unapproved vet cannot access clinical workspaces.

## Farmer discovery and relationship

1. Sign in as the test farmer and open Health → Find a Vet.
2. Search by county/town, specialisation, service and emergency availability.
3. Confirm only approved vets appear.
4. Request an APPOINTMENT relationship with the test vet.
5. Confirm the farmer sees PENDING and cannot yet create a service request or conversation.
6. Sign in as the vet; accept the farm request.
7. Confirm both parties see the accepted relationship and the vet sees only that farm.

## Service request, appointment and messaging

1. Farmer submits a routine service request to the accepted vet.
2. Vet accepts it and schedules an appointment.
3. Confirm farmer and vet see consistent status, date, farm and animal details.
4. Open the chat from both sides and exchange messages.
5. Upload and download a permitted image/PDF/audio attachment.
6. Confirm another farm and an unrelated user cannot read the conversation or attachment.
7. Confirm unread counts and read receipts update.
8. Verify WhatsApp deep-link contact uses the verified veterinarian phone and does not send a message automatically.

## Herd and individual clinical history

1. Vet opens the accepted farm herd register.
2. Select an animal tag and open its individual clinical record.
3. Confirm animal identity, farm, breed, reproductive and milk profile fields.
4. Confirm the record shows health events, consultations, diagnoses, treatments, treatment administrations, vaccinations, procedures, lab results, follow-ups and withdrawal periods.
5. Schedule a consultation from the animal record.
6. Complete the consultation from the vet workspace, adding one test diagnosis and one test treatment.
7. Confirm the consultation RPC writes the clinical records and mirrors the appropriate event into the farmer health timeline.
8. Record a dose administration; verify milk and meat withdrawal periods are calculated from the administration timestamp and farm timezone.
9. Confirm the farmer sees the new clinical event and withdrawal restrictions for the same animal.
10. Confirm direct writes to legacy animal and health-event tables remain blocked for veterinarians.

## Revocation and isolation

1. Revoke or end the veterinarian's farm relationship.
2. Confirm the veterinarian can no longer open animal records, clinical history or send chat messages for that farm.
3. Confirm the farmer retains their own historical records and conversation history.
4. Confirm another farm's records remain invisible.
5. Re-issue a relationship request and verify the new pending/accepted lifecycle.

## Billing and payment sandbox

1. Configure veterinary pricing and commission as the staging superuser.
2. Start an individual or clinic subscription using Paystack test mode.
3. Verify the subscription remains pending until the signed provider webhook confirms payment.
4. Create a consultation invoice and confirm it appears under the farmer's Health → Invoices tab.
5. Test Paystack checkout with provider test cards; the invoice must remain unpaid until the signed webhook confirms the exact amount and currency.
6. Test M-Pesa from the invoice tab using Daraja sandbox credentials only; verify amount, KES currency, checkout ID and unique receipt validation through the shared staging callback.
7. Verify a pending payment locks the invoice against a second attempt until the provider callback resolves it; do not retry an unresolved payment because it could cause a duplicate charge.
8. Test duplicate webhook/callback delivery and verify the invoice, payment and payout ledger are not duplicated.
9. Do not execute a real payout. Reconcile ledger entries using a sandbox/mock payout adapter only.

## Notifications and renewals

1. Trigger a connection request, accepted service request, appointment change, consultation completion and chat message.
2. Verify the existing in-app notifications and configured email/SMS delivery.
3. For vet subscriptions, set test fixtures to trial/renewal end in 7, 3 and 1 days; verify one in-app and one email reminder per event, with no duplicates across repeated scheduler runs.
4. Confirm an unresolved provider payment prevents lifecycle expiry; confirm a past-due subscription moves to PAST_DUE and then EXPIRED only after its grace period.
5. Confirm the vet billing page shows in-app reminders and allows the recipient to mark them read.
6. Confirm an expired subscription is restricted according to the configured policy and restored only after verified payment.

## Payout reconciliation

1. Confirm a successfully paid consultation invoice creates an AVAILABLE payout ledger entry after its availability date.
2. Sign in as a normal veterinarian and confirm payout reconciliation is denied.
3. Sign in as the staging superuser and open Vet Admin → Billing → Payout reconciliation.
4. Complete a sandbox/mock external transfer outside DairiQ, then record its unique bank/M-Pesa reference.
5. Confirm the ledger becomes PAID, the timestamp and reference are retained, the same reference is idempotent, and a different reference cannot overwrite it.
6. Confirm this screen never initiates a transfer or exposes payout credentials.

## Evidence to retain

For each test, record the staging commit SHA, account role, test case, expected result, actual result, timestamps, and relevant request/response IDs. Redact tokens, phone numbers, email addresses and clinical personal data from screenshots and logs.

## Current staging limitation

The staging database currently contains no farm-veterinarian relationships, consultations, chat conversations or vet subscriptions. The automated CI suite creates disposable fixtures in a local Supabase instance and rolls them back. A true signed-in UI journey therefore requires a separate farmer account/farm and a veterinarian account/profile in the staging app, plus deployment of the tested feature branch to the Bolt staging host.
