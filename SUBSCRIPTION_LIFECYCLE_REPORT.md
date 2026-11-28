# DairiQ — Subscription Lifecycle, Access Control & Expiry Notifications

## Implementation Report

---

## 1. Existing Subscription Architecture

Before this work, the subscription system had these components:

- **`org_subscriptions`** table — one row per organisation, tracking `status` (TRIAL, ACTIVE, CANCELLED, EXPIRED), `plan_id`, `billing_cycle`, `trial_ends_at`, `renews_at`, and `payment_method`.
- **`subscription_plans`** table — plan definitions with monthly/annual pricing, animal limits, and feature flags.
- **`payments`** table — payment records linked to subscriptions.
- **Activation functions** — `activate_subscription` (free plan), `activate_or_extend_subscription` (M-Pesa), `activate_stripe_subscription` (Stripe/card), `activate_paystack_subscription` (Paystack/card). Each upserts the org subscription to ACTIVE and sets `renews_at`.
- **`cancel_subscription`** function — sets status to CANCELLED, preserves access until `renews_at`.
- **Frontend** — Settings page displays subscription status, trial end date, renewal date, and offers plan selection + payment. A `max_animals` database trigger enforced plan animal limits.

## 2. Problems Identified

| # | Problem | Impact |
|---|---------|--------|
| 1 | **No access enforcement on expired subscriptions** | EXPIRED users could use all farm management features indefinitely — write to animals, milk records, health events, etc. |
| 2 | **No `paid_through_at` concept** | Access decisions relied on `renews_at`, which is the *next renewal* date, not the *paid-until* date. After a failed payment, `renews_at` could still be in the future. |
| 3 | **No grace period mechanism** | When a payment failed or a subscription expired, access was cut immediately (in theory) or never cut (in practice). No configurable buffer. |
| 4 | **No proactive expiry notifications** | Users received no warning before trial or subscription expiry. They discovered the problem only when features stopped working (or didn't, per problem #1). |
| 5 | **No background lifecycle monitoring** | No automated process transitioned TRIAL → EXPIRED, set grace periods, or dispatched notifications. State transitions were manual or didn't happen. |
| 6 | **No reactivation notification** | When a user renewed after expiry, they received no confirmation that access was restored. |
| 7 | **Payment activation functions didn't set lifecycle fields** | Only the free-plan `activate_subscription` was updated to set `paid_through_at`. The M-Pesa, Stripe, and Paystack activation functions only set `renews_at`. |
| 8 | **No restriction screen** | Expired users had no clear UI telling them their access was restricted, why, and how to renew. |

## 3. Database Changes

### 3.1 New columns on `org_subscriptions`

| Column | Type | Purpose |
|--------|------|---------|
| `paid_through_at` | timestamptz | The date through which the org has paid. This is the **source of truth** for access decisions, not `renews_at`. |
| `grace_period_ends_at` | timestamptz | When set, the subscription is in a grace period — access continues but a payment is overdue. After this date, access is restricted. |
| `access_restricted_at` | timestamptz | Timestamp when access was actually restricted (set when status transitions to EXPIRED). |
| `last_notification_at` | timestamptz | When the last lifecycle notification was sent. |
| `last_notification_type` | text | The type of the last notification (e.g., `trial_7d`, `payment_overdue`, `access_restricted`). Prevents duplicate notifications. |
| `updated_at` | timestamptz | Row modification timestamp. |

### 3.2 New column on `site_settings`

| Column | Type | Default | Purpose |
|--------|------|---------|---------|
| `subscription_grace_period_days` | integer | 7 | Configurable number of days after `paid_through_at` before access is restricted. |

### 3.3 New table: `subscription_notifications`

Notification outbox table for the subscription lifecycle.

| Column | Type | Purpose |
|--------|------|---------|
| `id` | uuid PK | Unique ID |
| `org_id` | uuid FK | Organisation the notification is about |
| `user_id` | uuid | The org owner who receives it |
| `event_type` | text | Type of event (trial_expiring_7d, trial_expired, payment_overdue, access_restricted, reactivated, etc.) |
| `channel` | text | IN_APP, EMAIL, or SMS |
| `subject` | text | Notification subject line |
| `body` | text | Notification body text |
| `status` | text | PENDING, SENT, FAILED, SKIPPED |
| `dedupe_key` | text UNIQUE | Idempotency key — prevents duplicate notifications for the same event |
| `scheduled_for` | timestamptz | When the notification should be sent |
| `sent_at` | timestamptz | When it was actually sent |
| `attempts` | integer | Delivery attempt count |
| `last_error` | text | Last delivery error message |
| `created_at` | timestamptz | Row creation time |

**RLS**: Enabled with service_role-only access (the table is an internal outbox managed by background jobs and edge functions).

### 3.4 New functions

| Function | Purpose |
|----------|---------|
| `has_active_subscription(org_id)` | Returns `true` if the org has an ACTIVE or TRIAL subscription with valid access (within `paid_through_at` or `trial_ends_at`, or within grace period). Called by RLS policies on farm data tables. SECURITY DEFINER. |
| `check_subscription_entitlement(org_id)` | Returns `jsonb` with `has_access`, `status`, `paid_through_at`, `grace_period_ends_at`. Called by the frontend to determine whether to show the restriction screen. |
| `enqueue_subscription_notification(...)` | Inserts a notification row into `subscription_notifications` with deduplication via `dedupe_key` unique constraint. |
| `process_subscription_lifecycle()` | Background monitor — runs hourly via pg_cron. Transitions trial → expired, sets grace periods, restricts access, and enqueues all notification types. |
| `farm_org_id(farm_id)` | Helper — returns the `org_id` for a given farm. Used by RLS policies. |
| `user_has_farm_access_with_subscription(farm_id)` | Combines farm membership check + subscription check. Used by INSERT/UPDATE RLS policies on farm data tables. |

### 3.5 Modified RLS policies

INSERT and UPDATE policies on **11 farm data tables** now require `user_has_farm_access_with_subscription(farm_id)` instead of just `user_has_farm_access(farm_id)`:

1. `animals`
2. `milk_records`
3. `health_events`
4. `expenses`
5. `milk_sales`
6. `farm_tasks`
7. `breeding_events`
8. `feed_inventory`
9. `feed_transactions`
10. `ration_plans`
11. `ration_components`

**SELECT and DELETE policies are unchanged** — expired users retain read-only access to their farm data. This is intentional: they can view their data, export it, and review it, but cannot add or modify records.

### 3.6 Updated activation functions

All four activation functions now:
- Set `paid_through_at = renews_at` (access granted through the paid period)
- Clear `grace_period_ends_at`, `access_restricted_at` (no longer restricted)
- Clear `last_notification_type`, `last_notification_at` (reset notification cycle)
- Set `updated_at = now()`

| Function | Trigger |
|----------|---------|
| `activate_subscription` | Free plan activation (frontend) |
| `activate_or_extend_subscription` | M-Pesa payment callback |
| `activate_stripe_subscription` | Stripe payment confirmation |
| `activate_paystack_subscription` | Paystack payment verification |

The three paid-plan functions also enqueue a **reactivation notification** (IN_APP) when the org was previously EXPIRED or had `access_restricted_at` set, informing the user that access is restored.

## 4. Background Monitoring

### 4.1 Lifecycle processor — `process_subscription_lifecycle()`

Runs **hourly** via pg_cron (`5 * * * *`). Processes:

**TRIAL subscriptions:**
- Trial expired → set status to EXPIRED, set `access_restricted_at`, enqueue `trial_expired` notifications (IN_APP + EMAIL)
- Trial expires in 7 days → enqueue `trial_expiring_7d` notifications
- Trial expires in 3 days → enqueue `trial_expiring_3d` notifications
- Trial expires in 1 day → enqueue `trial_expiring_1d` notifications

**ACTIVE subscriptions:**
- `paid_through_at` has passed, no grace period set → set `grace_period_ends_at`, enqueue `payment_overdue` notifications
- Grace period expired → set status to EXPIRED, set `access_restricted_at`, enqueue `access_restricted` notifications
- Subscription expires in 7/3/1 days → enqueue `subscription_expiring_*d` notifications

**CANCELLED subscriptions:**
- `paid_through_at` has passed → set status to EXPIRED, set `access_restricted_at`, enqueue `subscription_expired` notifications

All notifications use `last_notification_type` on the subscription row to prevent duplicates — each notification type is sent at most once per lifecycle phase.

### 4.2 Notification dispatcher — `subscription-notifications` edge function

Runs **every 5 minutes** via pg_cron (`*/5 * * * *`). The cron job calls the edge function via `net.http_post` with the service-role key.

The edge function:
1. Claims pending `subscription_notifications` rows (status=PENDING, scheduled_for <= now)
2. For **IN_APP** notifications: marks as SENT (the app's notification query reads these rows directly)
3. For **EMAIL** notifications: sends via Resend API, looks up user email via `supabase.auth.admin.getUserById`
4. For **SMS** notifications: sends via Twilio API, looks up phone from `user_2fa_settings.two_factor_phone`
5. Marks each row as SENT, SKIPPED (provider not configured), or FAILED

The function is deployed at `supabase/functions/subscription-notifications/index.ts` with `verify_jwt = false` (it's an internal worker, not user-facing — it authenticates via the service-role key).

## 5. Frontend Changes

### 5.1 Subscription restriction screen

A new component (`components/app/subscription-restriction.tsx`) is shown when:
- The user is a farm member (not a platform admin, supplier, or driver)
- The subscription is expired/restricted (`subscriptionAccessRestricted` is true)
- The user is not on an allowlisted path (`/app/settings`, `/app/help`, `/app/contact`)

The screen displays:
- A lock icon and clear title
- Plan name and status
- A message confirming farm data is safe and preserved
- A "Renew Subscription" button linking to `/app/settings`
- A "Contact Support" button linking to `/app/help`

The guard is implemented in `app/app/app-shell.tsx` — it runs after the 2FA check and before the verify-2fa path check.

### 5.2 Farm context — entitlement check

`lib/farm-context.tsx` now calls `supabase.rpc('check_subscription_entitlement', { p_org_id })` during `loadFarms()` and exposes:
- `subscriptionAccessRestricted` boolean — true when the server says access is restricted
- Extended `SubscriptionStatus` type with `paid_through_at`, `grace_period_ends_at`, and `has_access`

### 5.3 Settings page — grace period warning

`app/app/settings/page.tsx` now shows a grace period warning banner when the subscription is ACTIVE but `grace_period_ends_at` is set — a yellow/amber alert showing how many days remain before access is restricted.

### 5.4 Internationalization

24 new i18n keys added to `lib/i18n/pages/settings.ts` in both English and Swahili:
- Restriction screen: title, body, trial body, plan, status, expired, data safe, renew, support
- Grace period: title, body, pay now
- Notification messages: trial 7d/3d/1d/expired, subscription 7d/3d/1d/expired, overdue, restricted, reactivated

## 6. Payment Integration Changes

### 6.1 Paystack marketplace checkout (earlier in session)

- Marketplace checkout page now offers Paystack as a standalone payment option alongside M-Pesa
- When Paystack is selected, no `channels` restriction is sent — Paystack's hosted checkout shows all available methods (M-Pesa, card, Apple Pay, bank transfer, etc.)
- Removed Apple Pay detection and direct Apple Pay UI — Paystack handles method selection on its hosted page

### 6.2 Subscription payment activation functions

All four activation functions (free plan, M-Pesa, Stripe, Paystack) now consistently:
- Set `paid_through_at` alongside `renews_at`
- Clear all restriction-related fields (`grace_period_ends_at`, `access_restricted_at`, `last_notification_type`, `last_notification_at`)
- The three paid-plan functions enqueue a reactivation notification when the org was previously expired/restricted

## 7. Exemptions

The following user types are **exempt** from subscription enforcement:
- **Platform admins** — they manage the platform and need to access any org for support
- **Suppliers** — they use the marketplace portal, not farm management
- **Drivers** — they use the delivery portal, not farm management

The app-shell guard checks `isSubjectToSubscription = isFarmMember && !isPlatformAdmin && !isSupplier && !isDriver` before showing the restriction screen.

## 8. Security Considerations

- **Database is the source of truth**: Access decisions are made by RLS policies calling `has_active_subscription()`, not by the frontend. Even if a user bypasses the frontend restriction screen, the database rejects INSERT/UPDATE on farm data tables.
- **SECURITY DEFINER functions**: All entitlement and lifecycle functions use `SECURITY DEFINER` with `search_path = public` to prevent search path injection.
- **Notification outbox is service_role-only**: The `subscription_notifications` table has RLS enabled with no anon/authenticated policies — only the service role (background jobs, edge functions) can read/write.
- **Idempotent notifications**: The `dedupe_key` unique constraint on `subscription_notifications` prevents duplicate notifications even if `process_subscription_lifecycle()` runs multiple times.
- **Read-only access preserved**: SELECT and DELETE policies on farm data tables are unchanged. Expired users can still view and export their data — they just can't add or modify records.
- **Edge function authentication**: The `subscription-notifications` edge function requires the service-role key as a bearer token. `verify_jwt = false` because it's an internal worker called by pg_cron, not by users.

## 9. Migration Summary

| Migration | Status | Description |
|-----------|--------|-------------|
| `20261128160000_subscription_lifecycle_enforcement` | Applied | Lifecycle columns, entitlement functions, notification outbox, background monitor, RLS policy updates, pg_cron schedule |
| `20261128161000_schedule_subscription_notification_dispatcher` | Applied | pg_cron schedule for notification dispatcher edge function (every 5 min) |
| `20261128162000_update_payment_activation_functions_for_lifecycle` | Applied | Updated M-Pesa, Stripe, and Paystack activation functions to set `paid_through_at`, clear restriction fields, and enqueue reactivation notifications |

## 10. Build Verification

TypeScript type-check (`tsc --noEmit --skipLibCheck`) passes cleanly with no errors after all changes.

## 11. Outstanding Items

| # | Item | Priority |
|---|------|----------|
| 1 | **In-app notification display** — The `subscription_notifications` table stores IN_APP notifications, but the app doesn't yet display them in a notification bell/panel. They are marked as SENT by the dispatcher but aren't surfaced to the user in the UI. | Medium |
| 2 | **Entitlement enforcement for AI requests, reports, and multi-farm features** — Currently only farm data INSERT/UPDATE is restricted by subscription. AI feature calls, report generation, and multi-farm features are not yet gated by subscription status. Only `max_animals` is enforced via a DB trigger. | Medium |
| 3 | **Admin UI for grace period configuration** — The `subscription_grace_period_days` setting in `site_settings` is configurable via SQL but has no admin UI. A platform admin should be able to change this from the admin panel. | Low |
| 4 | **Admin UI for trial extensions** — Platform admins cannot extend trial periods from the UI. This would require a new function and admin panel control. | Low |
| 5 | **End-to-end testing** — The 20 scenarios listed in section 12 of the specification should be tested end-to-end with real data to verify each lifecycle transition, notification, and restriction works as expected. | High |
| 6 | **Email notification content** — Email notifications currently use a simple text body. Rich HTML email templates with branding, action buttons, and links would improve the user experience. | Low |

---

*This report covers the full subscription lifecycle enforcement implementation as specified in the DAIRIQ — SUBSCRIPTION LIFECYCLE, ACCESS CONTROL AND EXPIRY NOTIFICATIONS specification.*
