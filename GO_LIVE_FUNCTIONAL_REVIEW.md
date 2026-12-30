# Go-Live Functional Review Log

Date: 2026-12-30
Scope: full app review (farmer portal, marketplace, supplier, driver, vet, offline sync, payments, 2FA). No code was changed.

Verdict summary: **No blocking breakage from the recent security hardening** — all payment, payout, 2FA, subscription and offline-sync flows still work through their intended RPC/edge-function paths. The issues below are pre-existing functional/UX gaps worth fixing before or shortly after launch.

---

## HIGH — fix before launch

| # | Area | Location | Issue | User-visible symptom |
|---|------|----------|-------|----------------------|
| H1 | Farmer dashboard | `lib/use-dashboard-data.ts:56-75` | The nine parallel dashboard queries never check `error`; failures yield empty arrays. | Dashboard confidently shows "0 cows, 0 litres, 0 profit" on a network/permission hiccup — farmers could act on phantom data with no error banner. |
| H2 | Marketplace checkout | `app/app/marketplace/checkout/page.tsx:306-310` | If wallet application fails after the order is created, the error is swallowed, the basket is not cleared, and the order id is discarded. | Retrying "Place order" silently creates a duplicate order (double stock reservation / double charge) with no trace of the first order. |
| H3 | Farmer AI assistant | `lib/feature-availability.ts:5-12` + `app/app/ai/page.tsx` | If `platform_feature_registry` has no `ai_assistant` row, the page shows "temporarily unavailable" forever. | The flagship AI feature can be silently dead at go-live if the registry row isn't seeded. Verify the seed before launch. |
| H4 | Farmer breeding | `app/app/breeding/page.tsx:390-402` | Calf insert and pregnant-flag update results are not checked; the dialog closes as success regardless. | A calving can be recorded with no calf created in the herd — silent data loss in herd records. |

## MEDIUM — should fix at/near launch

| # | Area | Location | Issue |
|---|------|----------|-------|
| M1 | Marketplace checkout | `checkout/page.tsx:483-487` | On M-Pesa poll timeout (3 min) the user is stuck on a spinner screen; the retry input and Pay button only render at stage `'placed'`. Only escape is a round-trip via the order page. |
| M2 | Marketplace checkout | `checkout/page.tsx:569-599, 336-351` | If Paystack initialization fails before a checkout URL exists, no retry control appears and payment-recovery state can go stale from a previous attempt. |
| M3 | Marketplace checkout | `checkout/page.tsx:277, 283-291` | Raw database error text is surfaced to buyers, and wallet balance display can go stale after a failed payment step (only reconciled via the order page). |
| M4 | Refunds | `components/marketplace/refund-request-panel.tsx:86,102,114` | All three refund actions toast raw `error.message` to buyers/suppliers. |
| M5 | Farmer alerts | `breeding/page.tsx:407,411`; `health/page.tsx:453`; `food/page.tsx:1095` | `sendFarmAlert(...)` fire-and-forget — email alert failures are invisible to farmers. |
| M6 | Farmer alerts | `alerts/page.tsx:133-152, 181-201` | Preference toggles and "set all recipients" apply optimistic UI without checking DB results — silent failure, switch snaps back or shows success that didn't happen. |
| M7 | Supplier onboarding | `supplier/onboarding/page.tsx` | Pickup-location lookup error is never surfaced; "I'll collect" can silently stay disabled with no explanation (`checkout/page.tsx:142-149` has the same pattern). |
| M8 | Vet chat | `components/vet/vet-chat.tsx:285` | Send failure shows raw error text instead of the existing translated `sendFailed` message. |
| M9 | Offline sync | `lib/offline/sync-engine.ts:300-306, 350` | A failed queued mutation writes a FAILED idempotency row, and the retry pre-check then permanently refuses to retry it ("Previously failed"). One transient offline failure permanently kills that queued record. Pre-existing; recommend a retry-with-attempts policy. |
| M10 | Payments ops | `PAYSTACK_INTEGRATION_TODO.md:14-25` | Card payments depend on the `paystack-webhook` URL being registered in the Paystack dashboard. If skipped, card charges succeed but subscriptions never activate. Operational checklist item for launch day. |

## LOW — polish / i18n debt

| # | Area | Location | Issue |
|---|------|----------|-------|
| L1 | i18n | `checkout/page.tsx` (dozens of strings), `refund-request-panel.tsx` (whole component), `wallet/page.tsx`, `settings/driver-profile/page.tsx`, `marketplace/orders/[id]/page.tsx`, `vet/page.tsx` (nav, consultation dialog) | Largest English-only hotspots: the entire checkout, refund and wallet flows plus the main vet workspace bypass the translation dictionary — Swahili users get English in the most revenue-critical screens. |
| L2 | i18n | `dashboard/page.tsx:167, 266-268`; `use-dashboard-data.ts:111-126`; `insurance/page.tsx:103,267,564`; `food/page.tsx:725,753` | Dashboard hero/feed card, alert titles and insurance/food toasts hardcoded English or inline ternaries instead of dictionary keys. |
| L3 | i18n | Alert emails (`alerts/page.tsx:210`, breeding/health/food senders) | Alert email subject/body English-only regardless of member language preference. |
| L4 | UX | `supplier/payouts/page.tsx:123-129`, `paystack-mpesa-withdrawals.tsx` | Supplier settlement/withdrawal screens hardcoded English. |
| L5 | Dead code | `dashboard/page.tsx:464-520`; `lib/demo-data.ts` | Unused components and an unused demo-data module — no runtime impact. |
| L6 | Admin | `vet/admin/*` pages | Fully English, admin-only audience — acceptable to defer. |

## Verified sound (no action needed)

- Recent security hardening broke nothing user-facing: 2FA enrollment, driver/supplier payout requests, supplier withdrawals, org plan changes, vet consultation creation, subscription checkout and offline sync all route through RPCs or edge functions and still function.
- No dead internal links or orphaned pages found in any portal.
- No TODO/FIXME/mock data rendered as real anywhere in user-facing flows.
- Realtime listeners (delivery tracking, order notifications, refund cases) all target tables the respective roles can still read; vet chat deliberately uses polling.
- Farmer assistant degrades gracefully without `OPENAI_API_KEY` (built-in mode with a visible badge).
- Public service worker performs no data writes; reconnect sync only touches permitted entities.
