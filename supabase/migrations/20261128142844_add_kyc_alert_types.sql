/*
# Add KYC_APPROVED and KYC_REJECTED supplier alert types

1. Modified Functions
- `supplier_alert_preferences(p_supplier_id)` — adds KYC_APPROVED and KYC_REJECTED
  to the VALUES list so suppliers can toggle notifications for document approval
  and rejection events. Previously these lifecycle events had no alert entries,
  so suppliers were never notified when their KYC documents were rejected.

2. Security
- No security changes. The function is already SECURITY DEFINER with ownership
  checks. Only the event_type list is extended.
*/

CREATE OR REPLACE FUNCTION supplier_alert_preferences(p_supplier_id uuid)
RETURNS TABLE(event_type text, email_enabled boolean, sms_enabled boolean, is_customised boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
BEGIN
IF NOT (
is_platform_admin()
OR EXISTS (SELECT 1 FROM suppliers s WHERE s.id = p_supplier_id AND s.user_id = auth.uid())
) THEN
RAISE EXCEPTION 'You may only view your own alert settings' USING ERRCODE = '42501';
END IF;

RETURN QUERY
SELECT
e.event_type,
coalesce(p.email_enabled, true),
coalesce(p.sms_enabled, e.event_type = 'ORDER_PAID'),
p.id IS NOT NULL
FROM (VALUES
('ORDER_PAID'), ('LOW_STOCK'), ('OUT_OF_STOCK'),
('PAYOUT_PAID'), ('PAYOUT_FAILED'),
('PAYOUT_ACCOUNT_VERIFIED'), ('PAYOUT_ACCOUNT_REJECTED'),
('KYC_APPROVED'), ('KYC_REJECTED')
) AS e(event_type)
LEFT JOIN supplier_alert_preferences p
ON p.supplier_id = p_supplier_id AND p.event_type = e.event_type
ORDER BY e.event_type;
END;
$$;
