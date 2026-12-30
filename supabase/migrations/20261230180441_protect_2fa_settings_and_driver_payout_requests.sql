/*
# Protect two-step verification settings and driver payout requests

1. Security — `user_2fa_settings`
- The table allowed the signed-in user to update every column of their own row, so a
  staff account with an enforced two-step requirement could switch `two_factor_enabled`
  off, or point `two_factor_email` / `two_factor_phone` at another destination and mark
  it verified.
- All legitimate enrolment goes through the `auth-2fa` edge function, which uses the
  service role. Client writes are therefore removed entirely; the UPDATE policy is
  dropped as well so the intent is visible in the catalog.

2. Security — `driver_payout_requests`
- The table granted full CRUD on every column to `anon` and `authenticated`, and the
  INSERT policy only matched the caller's own driver id, so a driver could insert a
  request with any `amount` and even pre-set `status`, `processed_by` and `processed_at`.
- Payout requests are created by the `request_driver_payout` function, so direct client
  writes are revoked. SELECT is kept so drivers can see their own requests.
*/

REVOKE INSERT, UPDATE, DELETE ON public.user_2fa_settings FROM anon, authenticated;
GRANT SELECT ON public.user_2fa_settings TO authenticated;
DROP POLICY IF EXISTS "Users can update own 2FA settings" ON public.user_2fa_settings;

REVOKE INSERT, UPDATE, DELETE ON public.driver_payout_requests FROM anon, authenticated;
GRANT SELECT ON public.driver_payout_requests TO authenticated;
