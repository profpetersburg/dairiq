# DairiQ veterinary test suite

This suite is designed for the isolated `feat/veterinary-platform-enhancements` branch and a disposable local Supabase database. It does not connect to or mutate production.

## Prerequisites

- Node.js version supported by the project (Node 20 recommended).
- npm.
- Supabase CLI installed and available as `supabase`.
- Docker running for local Supabase.
- No production Supabase credentials in the local environment.

## Run the tests

```bash
npm ci
npm run test:vet
npm run typecheck
npm run lint
```

For database catalog tests, start the local Supabase stack and apply migrations:

```bash
supabase start
supabase db reset
supabase test db
```

`supabase db reset` rebuilds the local database from repository migrations and seed data. It is destructive to the local Supabase database, so use only the disposable local stack.

## What is covered

- Static migration checks: balanced SQL dollar quoting, invalid JSONB operator regression, consultation payload shape checks, idempotency scoping, clinic membership guardrails, treatment withdrawal timezone and duration rules.
- Database catalog checks: expected tables, columns, RLS enablement, RPC signatures, membership trigger and direct-write privilege restriction.
- Authenticated clinic RLS integration checks: clinic owner, clinic administrator, ordinary veterinarian and unrelated-user visibility/write boundaries; self-promotion and administrator-role escalation are rejected.
- Farm-level veterinary integration checks: farm owner and staff access, approved + accepted vet access, pending/unverified vet denial, unrelated-user denial, platform-superadmin support access and cross-farm isolation.\n- Veterinary data boundary checks: appointed vets can read animal profiles and the legacy health timeline but cannot write directly to those legacy tables; clinical changes go through the consultation RPC.\n- Clinical RPC integration checks: an appointed consulting vet can save a diagnosis and mirror it into the farm health timeline; an unrelated user cannot complete another vet's consultation.\n- Treatment administration integration checks: only authorised farm members/appointed vets can record doses through the RPC; direct administration writes are denied; milk/meat withdrawal windows are independently calculated from the farm-local date; zero-day and cancelled-treatment cases are covered.\n- Veterinary commercial schema and workflow checks (19 disposable pgTAP assertions): individual/clinic billing accounts, configurable monthly/annual subscription pricing and consultation commission, immutable invoice commission snapshots, payment reference uniqueness, RLS, service-role-only invoice issuance, exact payment confirmation, payout-ledger release and idempotent webhook processing. A disposable pgTAP workflow test covers consultation invoice-to-ledger calculation and subscription payment activation/paid-through dates; Paystack itself remains a sandbox integration test.\n- Veterinary billing administration checks: platform superadmin-only pricing and commission updates through a guarded RPC; ordinary users cannot change platform commercial settings.
- AI health-summary checks: the farm-scoped summary reads diagnoses, active milk/meat withdrawal windows and overdue follow-ups; it explicitly labels the output as a record-based summary rather than a diagnosis and directs clinical decisions to the appointed veterinarian.
- Application checks remain separate: `npm run typecheck`, `npm run lint`, and a production build in an isolated checkout.

## Important limitations

The clinic and farm integration tests create disposable auth users and fixtures, then switch to the authenticated database role with JWT subject claims. They exercise clinic membership boundaries, farm membership and veterinarian approval/appointment decisions, platform-superadmin access, cross-farm isolation, read-only access to legacy animal/health data, read access across all clinical history tables, revoked/ended access, and the consultation-save RPC. Storage tests currently verify private bucket configuration and policy definitions; authenticated object upload/download/delete behaviour still needs an application-level test. Duplicate-dose/idempotency edge cases and full farmer/employee/veterinarian UI workflows are not yet exhaustively exercised. The product-specific interpretation of whether a withdrawal end date is inclusive or exclusive still requires veterinary sign-off before production use. The commercial migration establishes protected billing records, monthly/annual pricing configuration, service-role-only invoice issuance and idempotent payment confirmation. Paystack checkout for consultation invoices is implemented and routed through the existing signed webhook; this still requires end-to-end sandbox testing. Individual and clinic subscription checkout/activation is implemented through an authenticated Paystack Edge Function and signed webhook; the veterinary billing screen displays pricing and confirmed subscription status. A superadmin-only configuration screen and guarded RPC manage currency, monthly/annual prices, consultation commission and grace-period settings. It still requires Paystack sandbox testing. M-Pesa support for vet invoices, payout execution/reconciliation, and automated renewal/notification workflows remain outstanding. Do not charge customers or release payouts until those workflows are completed and tested.

The withdrawal tests must also verify the product-specific inclusive/exclusive day-counting convention with a veterinary professional. The suite does not infer a clinical rule.

## Expected release gates

1. Static tests pass.
2. Local migrations apply from an empty database.
3. Database catalog tests pass.
4. RLS integration tests cover clinic roles (owner, admin, veterinarian, unrelated user), farm roles (farmer, employee), approved/appointed vets, platform superadmin and cross-farm isolation.
5. Clinical tests cover multiple administrations, separate milk/meat windows, zero-day and invalid negative durations.
6. Existing farmer, animal, health and payment workflows pass regression testing.


## Payout reconciliation coverage

The commercial workflow now tests the manual payout reconciliation RPC: ordinary veterinarians cannot reconcile ledger entries; platform superadmins can record an external bank/M-Pesa reference only for an AVAILABLE entry; the same reference is idempotent; and a paid ledger entry cannot be silently changed to another reference. This is reconciliation evidence only and does not initiate or transfer funds. Provider-side disbursement execution and bank/M-Pesa statement reconciliation remain external operational steps.


## Subscription lifecycle coverage

The scheduled `subscription-notifications` worker now invokes the veterinary lifecycle processor. Disposable database tests cover idempotent trial reminders, expiry after the configured grace period, and protection against expiry while a provider payment remains pending. The worker queues in-app and email reminders; the vet billing page displays in-app reminders and supports marking them read. No automatic card charge is performed; renewal remains a user-initiated Paystack checkout.
