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
- Application checks remain separate: `npm run typecheck`, `npm run lint`, and a production build in an isolated checkout.

## Important limitations

The clinic integration test creates disposable auth users and clinic fixtures, then switches to the authenticated database role with JWT subject claims. It exercises clinic membership visibility, branch permissions and privilege-escalation protections. It does not yet simulate farm-owner/farm-employee versus vet access to farm clinical data, platform-superadmin elevation, or the clinical RPCs. Those need separate transactional tests with valid farm, animal, veterinarian-profile and accepted-relationship fixtures before release.

The withdrawal tests must also verify the product-specific inclusive/exclusive day-counting convention with a veterinary professional. The suite does not infer a clinical rule.

## Expected release gates

1. Static tests pass.
2. Local migrations apply from an empty database.
3. Database catalog tests pass.
4. RLS integration tests cover clinic roles (owner, admin, veterinarian, unrelated user), farm roles (farmer, employee), approved/appointed vets, platform superadmin and cross-farm isolation.
5. Clinical tests cover multiple administrations, separate milk/meat windows, zero-day and invalid negative durations.
6. Existing farmer, animal, health and payment workflows pass regression testing.
