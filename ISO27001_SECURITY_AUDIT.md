# DairiQ — ISO/IEC 27001:2022 Security Audit

**Report date:** 30 October 2026
**Scope:** DairiQ web application — Next.js front end, Supabase database (row level security, functions, storage), and the 19 deployed edge functions
**Type:** Read-only assessment. No code, configuration, or database object was modified.
**Method:** Static review of the repository plus direct inspection of the live database catalog (`pg_policies`, `pg_proc`, `pg_class`, storage buckets) and Supabase's security linter.

---

## 1. Important scope note

ISO/IEC 27001 is a management-system standard, not a code checklist. Certification assesses an organisation's Information Security Management System — governance, risk treatment, supplier management, incident response, training, physical security, business continuity. A source-code audit can only evidence part of it: principally the **Technological controls (Annex A clause 8)** and the access-control and supplier clauses of clause 5.

This report therefore states what the application's implementation does and does not support. It is **not** a certification, and a clean result here would not mean the organisation is compliant, nor would these findings alone prevent certification.

No penetration testing was performed. Findings are confirmed against source and database configuration; where a finding depends on runtime state it is labelled as such.

---

## 2. Executive summary

The application's **database layer is, on the whole, well built**. Row level security is enabled on all 83 tables, no table is exposed without it, storage buckets are correctly private where they hold sensitive documents, and the dangerous server-side money functions are correctly revoked from public roles and limited to the service role. That is a materially better position than most applications at this stage.

The weaknesses are concentrated in two places: **the edge-function perimeter** and **the enforcement of two-factor authentication**.

Three issues are critical and should be treated as live risk:

1. A buyer can forge an M-Pesa callback and settle their own marketplace order without paying.
2. An internal email function can be called by anyone on the internet and acts with full administrative rights.
3. Any farm owner or farm administrator can change global platform pricing, plan entitlements, and system settings directly through the API.

A recurring root cause runs through most findings: **privilege is checked in the browser rather than at the boundary.** The user interface hides what a person should not do, but the interface is not a control. Where the database independently re-checks (farm data, marketplace orders, KYC documents) the design holds. Where it does not (two-factor authentication, platform settings, several edge functions) the check is absent entirely.

### Risk profile

| Severity | Count |
|---|---|
| Critical | 3 |
| High | 6 |
| Medium | 7 |
| Low | 5 |
| Positive controls verified | 9 |

---

## 3. Findings

### CRITICAL

---

**C-1 — Marketplace M-Pesa callback is unauthenticated and unverified; orders can be settled without payment**

*Control reference: A.8.20 (networks security), A.8.26 (application security requirements), A.5.19 (information security in supplier relationships)*

`supabase/functions/marketplace-mpesa-callback/index.ts` is deployed with `verify_jwt = false` (it must be — Safaricom cannot present a JWT) and contains **no signature, secret, or token check of any kind**. A search of the file for `signature`, `verify`, or `CALLBACK_SECRET` returns nothing.

The function's own comment states the safety argument:

> 1. The CheckoutRequestID must match a payment row this platform created and stored at initiation. An attacker cannot guess one, and an unknown id is dropped.
> 2. The credited amount must equal the order total frozen at order time.

Neither holds. The same `CheckoutRequestID` is returned to the buyer in the initiation response, so it is not secret:

```
marketplace-payment/index.ts:113   checkoutRequestId: existing.provider_checkout_id,
marketplace-payment/index.ts:263   checkoutRequestId: stkData.CheckoutRequestID,
```

and the "amount" comes from the request body the attacker controls, so the equality check is satisfied by supplying the order total.

**Impact:** any buyer can initiate an order, then POST a forged callback with the correct `CheckoutRequestID`, the order total as `Amount`, and any `MpesaReceiptNumber`. `confirm_marketplace_payment` then runs with the service-role key and the order is settled and stock released. This is free goods at the platform's expense, repeatable at will.

**Recommended treatment (not applied):** verify the transaction server-side against Safaricom's Daraja STK status endpoint before settling, or issue a per-payment unguessable callback token at initiation that is not returned to the buyer, and require it on the callback.

---

**C-2 — `send-payment-receipt` accepts any `Bearer` string and then acts with service-role privileges**

*Control reference: A.8.2 (privileged access rights), A.5.15 (access control), A.8.3 (information access restriction)*

`supabase/config.toml` deploys this function with `verify_jwt = false`. Its own guard checks only that a header *exists*, never that it is valid:

```ts
// supabase/functions/send-payment-receipt/index.ts:51-58
// Only callable with the service-role key (internal calls from other edge functions)
const authHeader = req.headers.get("Authorization");
if (!authHeader || !authHeader.startsWith("Bearer ")) {
  return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, ... });
}

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,   // line 60-63: full administrative client
);
```

The `paymentId` is taken from the request body and never checked against a caller, because there is no caller identity to check. The response returns the payment owner's email address:

```ts
// index.ts:229
JSON.stringify({ success: true, emailSent: true, recipient: recipientEmail, invoiceNumber })
```

**Impact:** an anonymous internet caller sending `Authorization: Bearer x` can read any payment record with administrative rights, learn the account holder's email address, and trigger unlimited outbound email to them. The comment describes an intent the code does not implement.

**Recommended treatment (not applied):** compare the presented token against `SUPABASE_SERVICE_ROLE_KEY` in constant time, or restrict the function at the gateway and call it only from other functions with a shared internal secret.

---

**C-3 — Any farm owner or farm administrator can change global pricing, plan entitlements, and platform settings** — *RESOLVED*

*Control reference: A.8.2 (privileged access rights), A.5.18 (access rights), A.8.3 (information access restriction)*

> **Status: fixed.** Remediated after this report was issued, at the request of the system owner. See "Remediation applied" at the end of this finding.

The write policies on two platform-level tables authorised on **farm** membership rather than platform administrator status. Verified directly from `pg_policies`:

| Table | Policy | Predicate |
|---|---|---|
| `site_settings` | `admin_update_site_settings` | `EXISTS (SELECT 1 FROM farm_memberships fm WHERE fm.user_id = auth.uid() AND fm.role = ANY (ARRAY['FARM_OWNER','FARM_ADMIN']) AND fm.status = 'ACTIVE')` |
| `site_settings` | `admin_insert_site_settings` | same |
| `site_settings` | `admin_delete_site_settings` | same |
| `subscription_plans` | `update_plans` | `is_platform_admin()` — **correct** |

`subscription_plans` was correct at the time of review. `site_settings` was not, and the columns it exposes are platform-wide:

```
contact_email, contact_phone, office_address, from_email, promo_enabled,
promo_text, promo_link_url, promo_link_label, auto_logout_minutes,
promo_start_at, promo_end_at, receipt_emails_enabled,
support_hours_start, support_hours_end, support_days, support_timezone,
support_team_override
```

The client shows this screen only to platform administrators (`app/app/platform/page.tsx:227`), but that is a rendering decision, not an enforcement one. The table is in the exposed `public` schema and the policy grants `UPDATE` to the `authenticated` role.

**Impact:** every farm owner in the product — a routine, self-service role — can, by calling the API directly, change the platform's sender email address (enabling spoofed mail from the trusted domain), disable receipt emails, alter promotional content shown to all users, and change `auto_logout_minutes` (weakening a session control). The client-side platform-admin gate provides no protection.

**Recommended treatment (not applied at the time of review):** change the three `site_settings` write policies to a platform-administrator predicate, matching `subscription_plans`.

**Remediation applied** (migration `restrict_platform_settings_writes_to_super_admins`):

The owner's instruction was to restrict these controls to **super admins**, which is stricter than the recommendation above, so that is what was implemented.

1. A new helper, `public.is_super_admin()`, returns true only for a `platform_users` row with `platform_role = 'SUPER_ADMIN'`. It mirrors the existing `is_platform_admin()` (which also returns true for the four non-super platform roles) and is granted to `authenticated` and `service_role` only.
2. The three `site_settings` write policies (`admin_insert_site_settings`, `admin_update_site_settings`, `admin_delete_site_settings`) now require `is_super_admin()` instead of any active farm owner or administrator. The `UPDATE` policy carries both `USING` and `WITH CHECK`.
3. The same predicate was applied to the three write policies on `subscription_plans` (`insert_plans`, `update_plans`, `delete_plans`). These previously used `is_platform_admin()`, which allowed the support, billing, operations, and analyst roles to change customer-facing prices. This is a deliberate tightening beyond the original finding, taken because the instruction was "only super admins".
4. The three write policies on `marketplace_commission_configs` were tightened the same way. This table holds the platform-wide commission rate, so it is pricing in the same sense as a subscription plan. It was not part of the original finding.
5. Least privilege on grants: `anon` retains `SELECT` on all three tables but lost `INSERT`, `UPDATE`, `DELETE`, and `TRUNCATE`. No policy ever applied to `anon`, so nothing that worked before stopped working.
6. Read access is unchanged. `public_read_site_settings` and `select_plans` remain `TO anon, authenticated USING (true)`, so the public pricing page, contact page, promo banner, and support-hours display are unaffected. Edge functions that read `from_email` and `receipt_emails_enabled` run as `service_role` and bypass row rules, so outgoing mail and receipts are unaffected.

The change was verified against the live database by simulating both roles. A user holding an active `FARM_OWNER` membership and no platform role resolved `is_super_admin()` as false and changed **0** rows in `site_settings`. A `SUPER_ADMIN` changed **1** row in `site_settings` and **1** row in `subscription_plans`. The platform screen was also updated so that a non-super platform administrator sees these tabs as read-only, with an explanatory note, rather than a save button that would fail.

**Residual consideration:** the four non-super platform roles (`PLATFORM_SUPPORT`, `PLATFORM_BILLING`, `PLATFORM_OPERATIONS`, `PLATFORM_ANALYST`) retain full read access to pricing and settings, and can still read every organisation, subscription, and payment record. If billing staff are expected to change plan prices, they now cannot; if they are not, this is the intended least-privilege outcome. The wider grants on the platform tables (finding M-4) are unchanged.

---

### HIGH

---

**H-1 — Two-factor authentication is enforced only in the browser; nothing in the database requires it**

*Control reference: A.8.5 (secure authentication), A.5.17 (authentication information), A.5.15 (access control)*

2FA state is read exclusively by client code (`lib/auth-context.tsx:66-94`, calling `is_2fa_verified`, `user_2fa_settings`, and `is_user_2fa_required`). A search of all RLS policies in the `public` and `storage` schemas for any reference to `two_factor`, `2fa`, or `session_verif` returns **zero results**.

Consequently, a signed-in user who is *required* to complete 2FA can skip it entirely by calling the Supabase REST API or any edge function directly with their own access token. RLS authorises on the token, not on 2FA state, so every read and write succeeds. The client-side block at `app/app/app-shell.tsx:143-155` never applies to API traffic.

**Impact:** the control that exists to protect privileged accounts — including platform administrators, where it is mandatory — is bypassable by anyone who can open a developer console or use a script. A stolen password is therefore sufficient for full access.

**Recommended treatment (not applied):** add a database predicate requiring a live `two_factor_session_verifications` row to the policies protecting sensitive tables, or issue a short-lived elevated token after 2FA and require it for privileged operations.

---

**H-2 — The 2FA gate fails open on any error**

*Control reference: A.8.5 (secure authentication), A.8.31 (separation of environments — error handling)*

```ts
// lib/auth-context.tsx:95-99
} catch {
  setTwoFactorRequired(false);
  setTwoFactorVerified(false);
  setTwoFactorChecked(true);
}
```

The surrounding code also discards the `error` from each query (`:66-94`), so a failing RPC or a null result is treated as "2FA not required". Any transient database, network, or rate-limit failure admits the user.

**Impact:** a security control that silently disables itself under load or during an outage. This is the classic fail-open pattern and is explicitly contrary to the intent of A.8.5.

**Recommended treatment (not applied):** on error, treat the state as "required and unverified" — deny and retry — rather than "not required".

---

**H-3 — The subscription M-Pesa callback relies on an optional, non-constant-time shared secret**

*Control reference: A.8.24 (use of cryptography), A.8.20 (networks security)*

```ts
// supabase/functions/mpesa-callback/index.ts:28-39
// Optional: verify a shared secret header
const callbackSecret = Deno.env.get("MPESA_CALLBACK_SECRET");
if (callbackSecret) {
  const providedSecret = req.headers.get("X-MPesa-Callback-Secret");
  if (providedSecret !== callbackSecret) { ... 401 ... }
}
```

The secret *is* configured (verified in the deployed function secrets), so the check is active — but it is a guard that silently does nothing if the variable is ever unset or renamed, and the comparison is not constant-time.

The handler then marks a payment `COMPLETED` and activates the subscription (`:161-185`) from an unauthenticated payload. It also interpolates an unauthenticated value straight into a query filter:

```ts
// mpesa-callback/index.ts:64-68
.or(`checkout_request_id.eq.${checkoutRequestId},provider_ref.eq.${checkoutRequestId}`)
```

**Impact:** with the secret present this is not currently exploitable, but the design places a single header between an anonymous caller and subscription activation. The filter interpolation is a query-construction sink that should not exist.

**Recommended treatment (not applied):** fail closed when the secret is absent, compare in constant time, and pass the identifier as a parameter rather than interpolating it.

---

**H-4 — Any signed-in user can send unlimited SMS to any number worldwide**

*Control reference: A.8.20 (networks security), A.5.19 (supplier relationships), A.8.16 (monitoring)*

`send-sms` is deployed with `verify_jwt = true`, so any authenticated account can reach it. The function takes the destination and body directly from the request and performs no ownership check, no rate limit, and no quota:

```ts
// supabase/functions/send-sms/index.ts:27-29
const { phone_number, message, reference } = await req.json();
if (!phone_number || !message) { ... }
```

**Impact:** SMS toll fraud. A single low-privilege account can send unlimited messages to premium-rate or international numbers at the platform's expense, with no ceiling and no alerting.

**Recommended treatment (not applied):** rate limit per account and per IP, cap daily volume, restrict destination countries, and tie `reference` to a record the caller owns.

---

**H-5 — The sync endpoint lets the client choose the table and the columns**

*Control reference: A.8.3 (information access restriction), A.8.2 (privileged access rights)*

```ts
// supabase/functions/sync/index.ts:58
const { entity, entity_id, operation, payload, idempotency_key, version } = change;
...
// index.ts:80-84
const { data, error } = await userClient.from(entity).insert({ ...payload, version: 1, device_id })
// index.ts:113-118
await userClient.from(entity).update({ ...payload, version: (version || 0) + 1, ... })
```

`entity` is used directly as the table name and `payload` is spread into the write with no column allowlist. Writes go through the user's own token, so RLS still applies — this is not a full bypass — but any column not individually restricted by a policy can be set. Fields such as `role`, `status`, `user_id`, and `org_id` are prime candidates, and the pattern converts any single missing column restriction anywhere in the schema into a privilege escalation.

**Impact:** a column-level authorisation gap. The defence rests entirely on every table having column-level protection, which is not verified here.

**Recommended treatment (not applied):** restrict `entity` to a fixed allowlist of offline-syncable tables and validate `payload` against an explicit column allowlist per entity.

---

**H-6 — Paystack verification does not check that the caller belongs to the organisation**

*Control reference: A.8.3 (information access restriction), A.5.15 (access control)*

`paystack-verify` authenticates the user, then trusts `orgId`, `planId`, and `refPaymentId` — the last taken from the request body — without ever looking up `org_memberships`:

```ts
// supabase/functions/paystack-verify/index.ts:83-96
const orgId = metadata.org_id;
const planId = metadata.plan_id;
const refPaymentId = metadata.payment_id || paymentId;
...
// index.ts:136-143
const { error: rpcErr } = await supabase.rpc("activate_paystack_subscription", {
  p_org_id: orgId, p_plan_id: planId, p_payment_id: refPaymentId, ...
});
```

By contrast, `paystack-checkout`, `process-payment`, `marketplace-payment`, and `marketplace-paystack` all perform the membership or ownership lookup correctly. This is an inconsistency between paths to the same state change.

**Impact:** bounded, because Paystack must independently report the transaction as successful — but any authenticated user who obtains a paid reference can trigger activation and a receipt email for an organisation they do not belong to.

**Recommended treatment (not applied):** add the same `org_memberships` check the sibling functions use.

---

### MEDIUM

---

**M-1 — The 2FA function trusts a client-supplied session identifier and user identifier**

*Control reference: A.8.5 (secure authentication), A.5.17 (authentication information)*

`auth-2fa` is deployed with `verify_jwt = false`. `verify_otp` accepts `sessionId` from the body and writes it into the verification record; `use_recovery_code` accepts both `userId` and `sessionId`:

```ts
// supabase/functions/auth-2fa/index.ts:463-470
await supabase.from("two_factor_session_verifications").insert({
  user_id: challenge.user_id,
  session_id: sessionId,     // caller-supplied, never bound to a verified token
  ...
});
```

The OTP is still required, so this is not an unauthenticated bypass, but the verification record is not bound to the session that actually completed it.

**Impact:** weakens the integrity of the 2FA evidence. Requires runtime confirmation of exploitability.

**Recommended treatment (not applied):** derive the session identifier from a verified token rather than the request body.

---

**M-2 — Unauthenticated account-existence oracle and user identifier leak**

*Control reference: A.8.12 (data leakage prevention), A.5.34 (privacy and protection of PII)*

The comment states the intent, and the code contradicts it:

```ts
// supabase/functions/auth-2fa/index.ts:945-982
// Unauthenticated endpoint: checks if a given email requires 2FA.
// Does NOT reveal whether the email exists — returns requires_2fa: false for unknown emails.
...
return new Response(JSON.stringify({
  requires_2fa: requires2fa,
  method: settings?.two_factor_method || null,
  userId: foundUserId,          // present only when the email exists
}), ...);
```

An unknown email returns an object without `userId`; a known email returns one with it. The response shape is therefore an existence oracle, and it also discloses the internal user UUID and the 2FA method (SMS or email) for any address.

**Impact:** enables account enumeration at scale, and the leaked UUID plus 2FA channel is useful reconnaissance for targeted phishing.

**Recommended treatment (not applied):** return an identical response shape for both cases and drop `userId`.

---

**M-3 — Non-constant-time comparison of secrets and signatures**

*Control reference: A.8.24 (use of cryptography)*

| Location | Value compared |
|---|---|
| `paystack-webhook/index.ts:52` | HMAC-SHA512 webhook signature (`signature !== expectedSigHex`) |
| `marketplace-notifications/index.ts:145` | the service-role key itself |
| `marketplace-notifications/index.ts:156` | scheduler token hash |
| `mpesa-callback/index.ts:32` | shared callback secret |

All use `!==`, which short-circuits on the first differing byte. Each is theoretically subject to a timing attack; the service-role comparison is the most serious because that key bypasses every policy in the database.

**Impact:** low in practice over a network, but this is a well-understood cryptographic hygiene requirement and is trivially fixable.

**Recommended treatment (not applied):** use a constant-time comparison (`crypto.subtle.verify`, or an XOR-accumulate over the full byte array).

---

**M-4 — Privileges are far broader than the policies require (least-privilege failure)**

*Control reference: A.5.15 (access control), A.5.18 (access rights), A.8.2 (privileged access rights)*

Of 83 tables, **63 grant `SELECT, INSERT, UPDATE, DELETE` to `anon`** while having no policy that applies to `anon`. Row level security currently default-denies, so nothing is exposed today. The concern is structural: the only thing standing between the public internet and 63 tables of farm, financial, and personal data is the correctness of the policies. A single future policy mistake, or one table where RLS is accidentally disabled, becomes an immediate full breach rather than a contained one.

The pattern is almost certainly an artifact of a blanket grant in an early migration. It is also directly relevant to audit evidence for least privilege: a reviewer asking "what can an unauthenticated visitor read?" would be told "nothing", and would be right, but the grant table says otherwise.

**Recommended treatment (not applied):** revoke `anon` (and where unused, `authenticated`) privileges on tables with no matching policy, so that exposure is bounded by grants as well as by policies.

---

**M-5 — Internal error detail and third-party error bodies returned to callers**

*Control reference: A.8.12 (data leakage prevention), A.8.28 (secure coding)*

```ts
// sync/index.ts:186-189
JSON.stringify({ error: "Internal error", detail: String(err) })
// send-payment-receipt/index.ts:219-225
JSON.stringify({ success: true, emailSent: false, emailError: errText })
```

The same raw-error pattern appears in `send-invitation`, `send-driver-invite`, and `send-alert-email`. `send-payment-receipt` additionally returns the recipient's email address (`:229`).

**Impact:** error messages and upstream provider responses are a standard reconnaissance channel; combined with C-2 this leaks PII to anonymous callers.

**Recommended treatment (not applied):** log detail server-side, return a generic message and a correlation id.

---

**M-6 — Offline data survives some sign-out paths; local storage is never cleared**

*Control reference: A.8.1 (user endpoint devices), A.8.10 (information deletion), A.5.34 (privacy and protection of PII)*

The shell's sign-out clears the IndexedDB cache (`lib/auth-context.tsx:42-48` → `clearLocalCache`). The 2FA page's sign-out does not — it calls Supabase directly and navigates away:

```tsx
// app/app/verify-2fa/page.tsx:324-331
sessionStorage.setItem('dairiq-signing-out', '1');
router.push('/signin');
await supabase.auth.signOut();
```

No sign-out path clears `localStorage`, which retains `activeFarmId`, `dairiq_language`, and the marketplace basket.

**Impact:** on a shared or resold device, farm records (animals, milk records, health events, feed inventory, pending sync queue) remain in the browser after a user abandons sign-in from the 2FA screen. The retained `localStorage` values are not privilege-bearing — `activeFarmId` is only ever resolved against the RLS-scoped farm list — so this is a data-residue issue rather than an escalation.

**Recommended treatment (not applied):** route all sign-out paths through one function that clears both stores.

---

**M-7 — No HTTP security headers are configured**

*Control reference: A.8.23 (web filtering), A.8.26 (application security requirements)*

`next.config.js` sets no `headers()` and no `middleware.ts` exists anywhere in the project, so there is no Content-Security-Policy, Strict-Transport-Security, `X-Frame-Options`, `Referrer-Policy`, or `Permissions-Policy`. `netlify.toml` adds none either.

**Impact:** no defence-in-depth against script injection, clickjacking, or referrer leakage. React's default escaping is the primary mitigation for injection and no unsafe rendering sink was found (see positives), so this is a hardening gap rather than an active vulnerability.

**Recommended treatment (not applied):** add a strict Content-Security-Policy and the standard header set at the hosting layer.

---

### LOW

---

**L-1 — Client-controlled post-payment redirect**

*Control reference: A.8.26 (application security requirements)*

`marketplace-paystack/index.ts:104-117` accepts `callbackOrigin` from the request and injects it into the Paystack `callback_url`; `paystack-checkout/index.ts:127` does the same with `callbackUrl`. Both are loosely validated with a regex (`^https?://[^/]+$`). After a successful payment the user is redirected to the supplied origin.

**Impact:** an open redirect used to lend credibility to a phishing page immediately after a payment. No token is placed in the URL.

---

**L-2 — Personal data written to logs**

*Control reference: A.5.34 (privacy and protection of PII), A.8.15 (logging)*

Recipient phone numbers (`send-sms/index.ts:51,82`) and M-Pesa receipt numbers (`marketplace-mpesa-callback/index.ts:141`) are logged in plain text. Raw provider responses are logged in `marketplace-payment`, `process-payment`, `paystack-checkout`, and `marketplace-paystack`. No secret or API key was found in any log statement.

---

**L-3 — Two inconsistent sources of truth for platform administrator status**

*Control reference: A.5.18 (access rights), A.8.2 (privileged access rights)*

Most policies authorise platform administrators through `is_platform_admin()`, which reads `platform_users.platform_role`. The `order_chat_messages` policies instead read `auth.users.raw_app_meta_data->>'role'` and test for `PLATFORM_ADMIN` or `PLATFORM_OWNER` — values that do not appear in `platform_users.platform_role` (which uses `SUPER_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_BILLING`, `PLATFORM_OPERATIONS`, `PLATFORM_ANALYST`). Using `app_metadata` is not itself unsafe — unlike `user_metadata`, it is not user-editable — but the predicate appears never to match, meaning platform administrators cannot read order chat through this path.

**Impact:** likely a functional defect rather than a security hole, and a governance concern: two divergent definitions of "platform administrator" will drift further.

---

**L-4 — `two_factor_challenges` and `two_factor_rate_limits` have RLS enabled with no policies**

*Control reference: A.8.5 (secure authentication), A.8.15 (logging)*

Reported by the Supabase linter. These tables are written only through the service role from `auth-2fa`, so default-deny is the correct posture and nothing is exposed. Recorded for completeness; no action implied beyond confirming the intent is deliberate.

---

**L-5 — Repository history could not be reviewed**

No `.git` directory is present in the workspace, so the check for previously committed and later removed secrets, reverted security fixes, or commented-out guards could not be performed. `.env` is present and correctly covered by `.gitignore`; it contains only the project URL and the publishable anonymous key, neither of which is a secret. No hardcoded credential, demo account, bypass flag, or dev-mode route was found in application source.

---

## 4. Controls verified as correctly implemented

These are recorded as positive audit evidence.

| Area | Observation |
|---|---|
| RLS coverage | Enabled on all 83 public tables; none exposed without it. |
| Dangerous server functions | `activate_*_subscription`, `confirm_marketplace_payment`, `fail_marketplace_payment`, `record_marketplace_payment`, `hash_otp`, `get_user_email`, `support_ai_reply`, and 12 others are `SECURITY DEFINER` but executable **only** by `service_role` — verified with `has_function_privilege` for `anon`, `authenticated`, and `service_role`. |
| Search-path hardening | Every `SECURITY DEFINER` function in `public` has an explicit `search_path`. The 14 functions lacking one are Supabase's own `storage` helpers, none of which is `SECURITY DEFINER`. |
| Views | Both views (`stripe_user_orders`, `stripe_user_subscriptions`) use `security_invoker = true` and filter on `auth.uid()`. No RLS bypass. |
| Storage | `supplier-kyc` and `delivery-proof` are private; `marketplace-products` is public by design. Write policies scope the object path by supplier or driver identity, with matching `USING` and `WITH CHECK` on updates. |
| Payment amounts | No function trusts a client-supplied amount for the charge. `marketplace-payment`, `marketplace-paystack`, `paystack-checkout`, and `process-payment` all re-read the price from the database. |
| Marketplace authorisation | Buyer/supplier ownership is checked before any money action; order and payment read policies correctly scope to buyer, supplier, or platform administrator. |
| Webhook verification | `paystack-webhook` verifies the HMAC-SHA512 signature and aborts before touching the database; `paystack-verify` re-checks amount and currency server-to-server. |
| Injection review | No `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, or `document.write` in application code. The single `dangerouslySetInnerHTML` is in the chart component, fed only by the developer's own colour config. No client-side open redirect, no `postMessage` handler, no prototype-pollution sink. |

---

## 5. Recommended treatment order

No change was made to any file, database object, or configuration as part of this review. One finding, C-3, was subsequently remediated at the owner's request; that change is documented in full under the finding itself. The remaining findings are untouched. The order below reflects exploitability rather than effort:

1. **C-1, C-2** — both are reachable from the public internet by an unauthenticated caller and lead directly to financial loss or PII disclosure.
2. ~~**C-3**~~ — resolved. See the finding for the remediation and its verification.
3. **H-1, H-2** — 2FA is currently a presentation-layer control; the fix requires a database-side predicate and a fail-closed client.
4. **H-4** — add rate limits and quotas before any public launch; this is unbounded spend.
5. **H-3, H-5, H-6** — close the remaining edge-function authorisation gaps and align `paystack-verify` with its sibling functions.
6. **M-1 through M-7** — integrity of 2FA evidence, enumeration oracle, constant-time comparisons, privilege reduction, error hygiene, sign-out consistency, security headers.
7. **L-1 through L-5** — hardening and housekeeping.

### Beyond the code

For ISO/IEC 27001 the following are outside what a source audit can evidence, and would need to be established separately: a documented risk assessment and statement of applicability; an access-review process with evidence that privileged access is periodically re-certified; supplier agreements covering Supabase, Safaricom, Paystack, Twilio, Resend, and OpenAI (A.5.19–A.5.22); an incident-response procedure with a tested escalation path (A.5.24–A.5.28); security awareness training records (A.6.3); change-management evidence (A.8.32); vulnerability-management process including dependency scanning (A.8.8); and a data-retention and deletion policy for personal and payment data (A.5.34, A.8.10).

---

## 6. Limitations

- This is a static review of source and database configuration. No penetration test, dynamic analysis, or authenticated exploitation was performed.
- Findings that depend on runtime state — notably M-1 — are marked as requiring confirmation against a deployed instance.
- Dependency versions were read from the lockfile (Next.js 13.5.1, `@supabase/supabase-js` 2.58.0, zod 3.23.8); no automated vulnerability database lookup was performed against them.
- Repository history was unavailable, so the "previously committed secret" and "reverted security fix" checks could not run.
- Absence of a finding is not proof of absence. The review covered the areas listed in the method; it did not attempt exhaustive coverage of every one of the 154 database functions.
