# DairiQ Marketplace Refunds & Disputes

This feature is deliberately isolated so it can be promoted independently of marketplace checkout and delivery changes.

## Components

- Buyer request panel: `components/marketplace/refund-request-panel.tsx`
- Buyer order integration: `app/app/marketplace/orders/[id]/page.tsx`
- Supplier response integration: `app/app/supplier/orders/[id]/page.tsx`
- Super-admin workspace: `app/app/platform/marketplace/refunds/page.tsx`
- Admin entry point: `app/app/platform/marketplace/page.tsx`
- Edge Function: `supabase/functions/marketplace-refund/index.ts`
- Regression tests: `supabase/tests/marketplace_refunds.test.sql`

## Database migrations

Apply these migrations in timestamp order:

1. `20261208220000_standalone_marketplace_refunds_disputes.sql`
2. `20261208223000_restrict_refund_approvals_to_super_admins.sql`
3. `20261208224000_allow_reopened_and_cancelled_order_refund_requests.sql`
4. `20261208225000_scope_refund_case_read_access.sql`
5. `20261208226000_restrict_legacy_refund_and_dispute_entrypoints.sql`
6. `20261208227000_guard_refund_order_status_transitions.sql`
7. `20261208228000_keep_platform_finance_reconciliation_access.sql`
8. `20261208229000_notify_refund_case_participants.sql`
9. `20261208229100_fix_supplier_refund_notification_recipient.sql`
10. `20261208229200_restore_finance_reconciliation_column_resolution.sql`

The first migration creates the case and event tables, RLS, participant RPCs, admin queue, decision and confirmation functions. The second restricts admin actions to SUPER_ADMIN and SYSTEM_ADMIN. The third supports paid orders cancelled by a supplier and allows a new request after a prior request is rejected, while keeping only one active case per order. The fourth narrows case and event visibility to the buyer, the supplier and super/system administrators. The fifth closes older refund/dispute RPC paths to non-super admins. The sixth prevents non-super admins from moving orders into refund statuses through legacy status-transition functions. The seventh preserves the existing platform finance reconciliation read access while keeping refund issuance restricted. The eighth queues email notifications for supplier requests, supplier responses and buyer decisions; the ninth corrects the supplier recipient identity in that notification queue. The tenth reapplies the existing ambiguous-column fix for finance reconciliation after preserving its original platform-admin access rules.

## Edge Function and secrets

Deploy `marketplace-refund` with JWT verification enabled. It uses the existing `PAYSTACK_SECRET_KEY` secret. Never expose the Paystack or service-role secrets to the browser. Refund events enter the existing deduplicated marketplace notification outbox and are delivered by the established once-per-minute scheduled worker; the worker requires `RESEND_API_KEY` for email delivery.

- Paystack-collected transactions: the function initiates a refund using the original successful transaction reference, uses a stable DairiQ refund reference to avoid duplicate requests, and checks the Paystack refund status.
- A Paystack refund is reconciled to the DairiQ ledger only after Paystack reports `processed`.
- Direct M-Pesa or other non-Paystack payment rails use the manual provider reversal flow in the admin workspace. The administrator records the provider reference only after funds have actually been returned.

## Permissions

- Buyers create a request for their own paid order.
- Suppliers can read and respond only to cases for their supplier account.
- Only SUPER_ADMIN and SYSTEM_ADMIN can view the platform queue, approve/reject cases, initiate/verify Paystack refunds, or confirm manual reversals.
- Browser clients cannot insert or update case records directly. Changes go through guarded RPCs or the server-side Edge Function.
- Case events preserve actor, role, transition and decision evidence.

## Promotion checklist

1. Merge only this feature branch/PR after CI passes.
2. Apply all ten migrations to production in order, checking production migration history first.
3. Deploy the `marketplace-refund` Edge Function to production with JWT verification enabled.
4. Confirm `PAYSTACK_SECRET_KEY` and `RESEND_API_KEY` are present in the production function secrets.
5. Verify the production frontend build includes the three route integrations.
6. Run a Paystack test-mode refund using a dedicated test transaction; do not test against a real customer payment.
7. Test direct M-Pesa manual reversal as a separate operational workflow.
8. Verify refund case status, provider reference, order status, ledger entries and supplier settlement reconciliation.

## Operational guardrails

- Approval is not proof of payment return.
- Do not confirm a manual refund until the payment provider confirms the reversal.
- A provider response of pending/processing is not a completed refund.
- Do not create test refunds against real payments.
- The existing ledger refund function supports one refund ledger event per order; this module permits one active case and one final refund event per order. Partial refunds are supported as the final approved amount for that case.
- Partial refunds use the existing pro-rata supplier-payable reduction and configured commission-refund policy. Driver earnings are not automatically clawed back; any recovery from a driver must be handled separately under an agreed delivery-failure policy. Refunds of delivery-fee components are not separately allocated by this module.

## Production release record

- Released to production on 2026-12-08 in commit `deacf4c1d9b22dd078ea597ad27130a38940ff2b` (PR #14).
- All ten feature migrations were applied to the production Supabase project.
- `marketplace-refund` Edge Function is active with JWT verification enabled.
- Production smoke checks confirmed the refund tables, status guard, notification outbox trigger, scheduled notification worker and finance reconciliation fix.
- No real customer refund was initiated during deployment.
