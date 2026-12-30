/*
# Remove client write access to supplier payout accounts

1. Security
- `supplier_payout_accounts` held table-wide INSERT/UPDATE for the `authenticated` role,
  so a supplier could set `status = 'VERIFIED'`, `verified_at` and `verified_by` on its
  own payout destination and have money released to an unchecked account.
- The application never writes this table directly; it calls the
  `upsert_supplier_payout_account` function, which runs with definer rights.

2. Changes
- Revoke INSERT and UPDATE from `anon` and `authenticated`.
- SELECT and DELETE remain for `authenticated` because the supplier UI lists and removes
  its own destinations.
*/

REVOKE INSERT, UPDATE ON public.supplier_payout_accounts FROM anon, authenticated;
GRANT SELECT, DELETE ON public.supplier_payout_accounts TO authenticated;
