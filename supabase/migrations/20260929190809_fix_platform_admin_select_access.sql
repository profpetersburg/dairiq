/*
# Fix platform admin SELECT access for orgs, subscriptions, payments

## Problem
The SELECT policies on `organisations`, `org_subscriptions`, and `payments`
only allow access via `user_has_org_access(org_id)`. Platform admins
(SUPER_ADMIN, PLATFORM_BILLING, PLATFORM_SUPPORT, etc.) need to see ALL
orgs, subscriptions, and payments to manage the platform — but the SELECT
policies don't include `is_platform_admin()` as an alternative.

The UPDATE and DELETE policies already include `is_platform_admin()`, so
this was simply missed when the SELECT policies were created.

## Fix
Replace the SELECT policies on all three tables to add `OR is_platform_admin()`.

Also add pending_plan_id, pending_billing_cycle, and pending_change_requested_at
to the org_subscriptions SELECT so the platform page can display pending
plan changes.
*/

-- Fix organisations SELECT
DROP POLICY IF EXISTS "select_organisations" ON organisations;
CREATE POLICY "select_organisations"
  ON organisations FOR SELECT
  TO authenticated
  USING (user_has_org_access(id) OR is_platform_admin());

-- Fix org_subscriptions SELECT
DROP POLICY IF EXISTS "select_subscriptions" ON org_subscriptions;
CREATE POLICY "select_subscriptions"
  ON org_subscriptions FOR SELECT
  TO authenticated
  USING (user_has_org_access(org_id) OR is_platform_admin());

-- Fix payments SELECT
DROP POLICY IF EXISTS "select_payments" ON payments;
CREATE POLICY "select_payments"
  ON payments FOR SELECT
  TO authenticated
  USING (user_has_org_access(org_id) OR is_platform_admin());
