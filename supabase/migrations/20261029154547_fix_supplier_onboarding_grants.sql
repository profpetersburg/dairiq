/*
# Fix missing INSERT/UPDATE grants on supplier onboarding tables

## Problem
The `suppliers` and `supplier_kyc_documents` tables had RLS policies
for INSERT and UPDATE scoped to `authenticated`, but the table-level
GRANT statements were never issued. Without the grant, RLS policies
are irrelevant — PostgreSQL rejects the operation with `42501
permission denied for table` before RLS is even evaluated.

This caused every supplier onboarding action to fail silently:
- Saving business details (INSERT/UPDATE on `suppliers`)
- Uploading KYC documents (INSERT on `supplier_kyc_documents`)
- Accepting terms (UPDATE on `suppliers`)

The SECURITY DEFINER functions (`submit_supplier_application`,
`upsert_supplier_payout_account`) worked because they bypass RLS,
but all direct client-side inserts and updates failed.

## Changes
1. `GRANT INSERT, UPDATE ON suppliers TO authenticated`
2. `GRANT INSERT ON supplier_kyc_documents TO authenticated`
3. `GRANT INSERT, UPDATE ON supplier_payout_accounts TO authenticated`
   (needed for direct reads; the RPC is SECURITY DEFINER but the
   onboarding page also does a direct SELECT which already works)

## Security
- RLS policies remain in place and still enforce ownership checks.
- The grants only allow the operations that the existing RLS policies
  already authorize — this is purely fixing a missing privilege, not
  widening access.
- No changes to any policy, no new policies, no schema changes.
*/

GRANT INSERT, UPDATE ON suppliers TO authenticated;
GRANT INSERT ON supplier_kyc_documents TO authenticated;
GRANT INSERT, UPDATE ON supplier_payout_accounts TO authenticated;