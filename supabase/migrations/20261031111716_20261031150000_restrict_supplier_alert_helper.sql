/*
# Restrict the internal supplier-alert helper

## What and why
`enqueue_supplier_alert` is an internal helper: every supplier alert is raised by a
database trigger calling it. It was granted to `authenticated` alongside the public
supplier functions, which would have let any signed-in user enqueue alert emails and
SMS messages to any supplier — a spam and address-injection vector.

## Change
Revoke EXECUTE from `authenticated` and `PUBLIC`, leaving it with `service_role` only.

## Why the triggers still work
The functions that call it (`alert_supplier_stock_change`, `alert_supplier_payout_change`,
`alert_supplier_payout_account_change`, `notify_order_status_change`) are SECURITY DEFINER
and owned by the same role that owns `enqueue_supplier_alert`, and an owner always holds
EXECUTE on its own function. No application code calls it directly.

## Security
No table changes, no policy changes, no data changes.
*/

REVOKE ALL ON FUNCTION public.enqueue_supplier_alert(uuid, text, text, text, text, text, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_supplier_alert(uuid, text, text, text, text, text, text, uuid, text)
  TO service_role;
