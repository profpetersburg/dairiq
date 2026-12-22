# Buyer collection confirmation

- Supplier accepts and prepares a paid self-collection order. Ready for collection uses the existing DISPATCHED state, not driver dispatch.
- Buyer opens My Orders for the six-digit challenge and shares it only after receiving goods. Configured email/SMS channels use the existing delivery-code settings, worker and providers. Code is resolved only at send time; no secret is in the general outbox or URL.
- Supplier selects Confirm collection and enters the buyer's code. Five wrong attempts lock for ten minutes. A successful verification atomically sets DELIVERED (displayed as Collected), buyer confirmation timestamp, and audit evidence. Repeated completion is idempotent.
- No driver assignment, additional charge or automatic cash transfer is created; Paystack split and M-PESA transfer funding/hold/fee rules are unchanged. A verified M-PESA pilot sale receives collection evidence, not payment or funding evidence.
- For pre-existing ready orders, the buyer obtains a code on first order view without replaying old notifications. No bulk completion or historical notification replay. Existing completed orders and dispute/refund paths are preserved.
- Test with synthetic paid collection: ready notice, buyer-only code, supplier cross-order rejection, incorrect attempts, correct verification, duplicate completion, payout eligibility, cancelled order. Confirm actual inbox/handset separately using approved test recipients.
