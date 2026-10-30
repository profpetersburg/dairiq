/*
# Restrict platform-wide settings, pricing, and commission writes to super admins

## Plain-English explanation

The platform has a set of "global" settings that control things every customer sees:
the sender email address used for outgoing mail, whether receipt emails are sent,
the promotional banner, the contact details, the auto-logout timeout, and the
subscription prices. These live in three database tables that sit at the platform
level, not inside any single farm or organisation.

Until now, the rules that guard *writing* to those tables asked the wrong question.
They asked "is this person the owner or administrator of any farm?" — a routine,
self-service role that thousands of customers legitimately hold. They did not ask
"is this person a platform super admin?". The screen in the app that shows these
settings is only displayed to platform staff, but that is a display decision: it
does not stop anyone from sending the same request directly. So any farm owner or
farm administrator could change the platform's outgoing email address, turn receipt
emails off, rewrite the promotional banner, extend the auto-logout timeout, or change
subscription prices.

This migration changes those rules so that only a **super admin** can write. Everyone
can still *read* the settings, because the public website, the pricing page, the
contact page and the promo banner all depend on reading them.

## What changes

1. New helper function `public.is_super_admin()` — answers "is the signed-in user a
   platform super admin?" It is the strict counterpart of the existing
   `public.is_platform_admin()`, which also returns true for the four non-super
   platform roles (support, billing, operations, analyst).
2. `public.site_settings` — the three write rules (`admin_insert_site_settings`,
   `admin_update_site_settings`, `admin_delete_site_settings`) now require a super
   admin instead of any active farm owner/administrator.
3. `public.subscription_plans` — the three write rules (`insert_plans`,
   `update_plans`, `delete_plans`) now require a super admin. They previously used
   `is_platform_admin()`, which allowed the four non-super platform roles to change
   customer-facing prices.
4. `public.marketplace_commission_configs` — the three write rules
   (`insert_commission_configs`, `update_commission_configs`,
   `delete_commission_configs`) now require a super admin. This table holds the
   platform-wide commission rate, so it is pricing.
5. Least privilege on grants: the `anon` role keeps `SELECT` on all three tables but
   loses `INSERT`, `UPDATE`, `DELETE` and `TRUNCATE`. No rule ever allowed an
   anonymous visitor to write to these tables, so this only removes privileges that
   were unreachable and would become dangerous if a future rule were written carelessly.

## Tables and columns

- `public.site_settings` — platform-wide configuration. Columns include
  `contact_email`, `contact_phone`, `office_address`, `help_centre_url`, `from_email`,
  `promo_enabled`, `promo_text`, `promo_link_url`, `promo_link_label`,
  `promo_start_at`, `promo_end_at`, `auto_logout_minutes`, `receipt_emails_enabled`,
  `support_hours_start`, `support_hours_end`, `support_days`, `support_timezone`,
  `support_team_override`, `updated_at`, `updated_by`. No column is added, removed,
  or altered.
- `public.subscription_plans` — the sellable plans, their `monthly_price`,
  `annual_price`, `currency`, `is_active` and `entitlements`. No column is altered.
- `public.marketplace_commission_configs` — the platform commission rate applied to
  marketplace sales. No column is altered.
- `public.platform_users` — the source of truth for who is a platform admin. Read
  only; nothing is modified.

## Security changes

- RLS remains enabled on all three tables (unchanged, already on).
- New function `public.is_super_admin()` is `SECURITY DEFINER` with an explicit
  `search_path`, mirroring the existing `is_platform_admin()`. It must be
  `SECURITY DEFINER` so the read of `platform_users` inside a policy is not itself
  filtered by the row rules on `platform_users`.
- `EXECUTE` on the new function is revoked from `PUBLIC` and `anon` and granted to
  `authenticated` and `service_role` only. Postgres grants `EXECUTE` to `PUBLIC` by
  default on every new function, so this revoke is required.
- SELECT rules are untouched on all three tables:
  - `public_read_site_settings` — still `TO anon, authenticated USING (true)`.
  - `select_plans` — still `TO anon, authenticated USING (true)`.
  - `select_commission_configs` — still `TO authenticated USING (true)`.
- `service_role` grants are untouched. Edge functions that read `from_email` and
  `receipt_emails_enabled` run as `service_role`, which bypasses row rules, so
  outgoing mail and receipts are unaffected.

## Notes

1. Only `SUPER_ADMIN` is treated as a super admin. The four other platform roles —
   `PLATFORM_SUPPORT`, `PLATFORM_BILLING`, `PLATFORM_OPERATIONS`,
   `PLATFORM_ANALYST` — keep full read access and keep every other capability they
   have, but can no longer write to platform pricing or platform settings.
2. Farm and organisation ownership is deliberately no longer part of these rules.
   Being the owner of a farm has never implied authority over platform-wide settings.
3. This migration is safe to re-run. Every rule is dropped before it is created, and
   the function is created with `CREATE OR REPLACE`.
4. No data is deleted, no table is dropped, and no column type is changed.
5. The `UPDATE` rules carry both `USING` and `WITH CHECK`, so a super admin cannot
   hand the row to someone else, and the check is exactly as strict as the read rule.
*/

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_users pu
    WHERE pu.user_id = auth.uid()
      AND pu.platform_role = 'SUPER_ADMIN'
  );
$function$;

REVOKE EXECUTE ON FUNCTION public.is_super_admin() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_super_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO service_role;

-- site_settings: only a super admin may insert, update, or delete
DROP POLICY IF EXISTS "admin_insert_site_settings" ON public.site_settings;
CREATE POLICY "admin_insert_site_settings" ON public.site_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "admin_update_site_settings" ON public.site_settings;
CREATE POLICY "admin_update_site_settings" ON public.site_settings
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "admin_delete_site_settings" ON public.site_settings;
CREATE POLICY "admin_delete_site_settings" ON public.site_settings
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- subscription_plans: only a super admin may change customer-facing pricing
DROP POLICY IF EXISTS "insert_plans" ON public.subscription_plans;
CREATE POLICY "insert_plans" ON public.subscription_plans
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "update_plans" ON public.subscription_plans;
CREATE POLICY "update_plans" ON public.subscription_plans
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "delete_plans" ON public.subscription_plans;
CREATE POLICY "delete_plans" ON public.subscription_plans
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- marketplace_commission_configs: the platform commission rate is pricing
DROP POLICY IF EXISTS "insert_commission_configs" ON public.marketplace_commission_configs;
CREATE POLICY "insert_commission_configs" ON public.marketplace_commission_configs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "update_commission_configs" ON public.marketplace_commission_configs;
CREATE POLICY "update_commission_configs" ON public.marketplace_commission_configs
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "delete_commission_configs" ON public.marketplace_commission_configs;
CREATE POLICY "delete_commission_configs" ON public.marketplace_commission_configs
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- Least privilege: anonymous visitors may read these tables, never write them
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.site_settings FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.subscription_plans FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.marketplace_commission_configs FROM anon;
