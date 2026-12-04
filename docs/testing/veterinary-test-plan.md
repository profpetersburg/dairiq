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
- Application checks remain separate: `npm run typecheck`, `npm run lint`, and a production build in an isolated checkout.

## Important limitations

The SQL file currently checks database objects and grants. It does not yet simulate authenticated farmer, veterinarian, clinic owner, clinic administrator and platform administrator sessions. Those require disposable auth users and seeded farm/animal/consultation fixtures, and should be added as transactional integration tests before release.

The withdrawal tests must also verify the product-specific inclusive/exclusive day-counting convention with a veterinary professional. The suite does not infer a clinical rule.

## Expected release gates

1. Static tests pass.
2. Local migrations apply from an empty database.
3. Database catalog tests pass.
4. RLS integration tests cover all five roles and cross-farm isolation.
5. Clinical tests cover multiple administrations, separate milk/meat windows, zero-day and invalid negative durations.
6. Existing farmer, animal, health and payment workflows pass regression testing.
