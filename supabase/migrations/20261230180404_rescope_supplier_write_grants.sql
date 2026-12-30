/*
# Re-scope supplier business writes to safe columns

1. Security
- A later migration re-granted table-wide INSERT/UPDATE on `suppliers` to the
  `authenticated` role, which let a supplier set `status = 'APPROVED'` (self-approving
  its own verification) and `commission_override_pct = 0` (removing platform commission)
  in the same request that saves its business details.
- This migration revokes the table-wide write privileges and re-grants INSERT and UPDATE
  only on the columns the supplier onboarding and delivery screens actually send.

2. Columns intentionally NOT writable by the client
- `status`, `status_reason`, `reviewed_by`, `reviewed_at`, `verification_expires_at`,
  `commission_override_pct`, `rating_avg`, `rating_count`, `user_id` (on update).

3. Notes
- Approval and commission changes continue to work through the existing
  administrator RPCs, which run with definer rights.
*/

REVOKE INSERT, UPDATE ON public.suppliers FROM anon, authenticated;

GRANT INSERT (
  user_id, supplier_type, legal_name, trading_name, contact_person, contact_phone,
  contact_email, physical_address, country, county, town, registration_number,
  tax_pin, location_lat, location_lng, terms_accepted_at, updated_at
) ON public.suppliers TO authenticated;

GRANT UPDATE (
  supplier_type, legal_name, trading_name, contact_person, contact_phone,
  contact_email, physical_address, country, county, town, registration_number,
  tax_pin, location_lat, location_lng, terms_accepted_at,
  marketplace_delivery_enabled, updated_at
) ON public.suppliers TO authenticated;
