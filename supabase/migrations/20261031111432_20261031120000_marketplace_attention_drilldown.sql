/*
# Marketplace "Needs attention" drill-down and queue management

## Overview
The marketplace admin Reports tab shows a "Needs attention" panel that counts seven
kinds of trouble (paid orders a supplier never accepted, dispatched orders open too
long, refunds awaiting a decision, payout accounts awaiting verification, unanswered
low ratings, notifications queued, notifications failed). Until now each line was just
a number: an administrator could see that something was stuck but had no way to see
*what* was stuck, jump to it, or clear it.

This migration adds that missing half.

## 1. New function: marketplace_attention_items(kind, limit)
Returns the actual flagged records behind any one attention count as a JSON array.
Every element has the same shape so the admin screen can render any kind the same way:
- `id`           the record id (text)
- `title`        the headline, e.g. "Order ORD-1042"
- `subtitle`     supporting line, e.g. the supplier name
- `detail`       a short human sentence, e.g. how long it has been waiting
- `created_at`   when the record was created / became stuck
- `link_type`    what the record is: 'order' | 'supplier_payout' | 'review' | 'notification'
- `link_id`      the id of that record
- `link_hint`    which admin tab holds it, so the UI can route straight there
- `severity`     'WARNING' | 'CRITICAL'
Platform administrators only; enforced inside the function.

`link_hint` is always one of the marketplace admin tabs that actually exists:
'disputes', 'finance', 'supplier-payouts', 'suppliers' or 'reports'.

## 2. New functions: notification queue management
- `retry_marketplace_notification(id)` — put a failed/skipped outbox row back on the
  queue (attempts reset, scheduled for now). Only when an address exists.
- `discard_marketplace_notification(id)` — take a hopeless queued/failed notification
  out of the queue by marking it SKIPPED, keeping the row for audit. Nothing is deleted.
- `retry_all_failed_notifications()` — bulk version, returns how many were requeued.
All three are platform-administrator only and are SECURITY DEFINER so they can write
a table whose browser-facing policies deliberately deny writes.

## 3. Security
- New functions revoked from PUBLIC and anon, granted to authenticated, and each
  re-checks `is_platform_admin()` internally so the grant is not the control.
- No new tables, no schema changes to existing tables. Nothing is dropped or deleted.

## Notes
- "Clearing" a stuck order or payout is intentionally NOT automated here: those are
  resolved by acting on the real record (accept the order, verify the account). The
  only in-place clear is for the notification outbox, which is a delivery queue and
  safe to requeue or discard.
*/

CREATE OR REPLACE FUNCTION public.marketplace_attention_items(
  p_kind text,
  p_limit integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may inspect marketplace queues'
      USING ERRCODE = '42501';
  END IF;

  IF p_kind = 'orders_stuck_paid' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at)
      FROM (
        SELECT
          o.id::text AS id,
          'Order ' || o.order_number AS title,
          COALESCE(s.trading_name, s.legal_name, 'Unknown supplier') AS subtitle,
          'Paid but not accepted for ' || floor(EXTRACT(EPOCH FROM (now() - o.created_at)) / 3600)::int || ' hours' AS detail,
          o.created_at,
          'order' AS link_type,
          o.id::text AS link_id,
          'disputes' AS link_hint,
          'WARNING' AS severity
        FROM marketplace_orders o
        LEFT JOIN suppliers s ON s.id = o.supplier_id
        WHERE o.status = 'PAID' AND o.created_at < now() - interval '48 hours'
        ORDER BY o.created_at
        LIMIT v_limit
      ) t
    ), '[]'::jsonb);

  ELSIF p_kind = 'orders_stuck_dispatched' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at)
      FROM (
        SELECT
          o.id::text AS id,
          'Order ' || o.order_number AS title,
          COALESCE(s.trading_name, s.legal_name, 'Unknown supplier') AS subtitle,
          'Dispatched ' || floor(EXTRACT(EPOCH FROM (now() - o.dispatched_at)) / 86400)::int || ' days ago and still open (' || o.status || ')' AS detail,
          o.dispatched_at AS created_at,
          'order' AS link_type,
          o.id::text AS link_id,
          'disputes' AS link_hint,
          'WARNING' AS severity
        FROM marketplace_orders o
        LEFT JOIN suppliers s ON s.id = o.supplier_id
        WHERE o.status IN ('DISPATCHED', 'OUT_FOR_DELIVERY')
          AND o.dispatched_at < now() - interval '7 days'
        ORDER BY o.dispatched_at
        LIMIT v_limit
      ) t
    ), '[]'::jsonb);

  ELSIF p_kind = 'refunds_awaiting_decision' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at)
      FROM (
        SELECT
          o.id::text AS id,
          'Order ' || o.order_number AS title,
          COALESCE(s.trading_name, s.legal_name, 'Unknown supplier') AS subtitle,
          'Refund of ' || o.currency || ' ' || COALESCE(o.refund_amount, 0) || ' awaiting a decision' AS detail,
          o.created_at,
          'order' AS link_type,
          o.id::text AS link_id,
          'finance' AS link_hint,
          'WARNING' AS severity
        FROM marketplace_orders o
        LEFT JOIN suppliers s ON s.id = o.supplier_id
        WHERE o.status = 'REFUND_PENDING'
        ORDER BY o.created_at
        LIMIT v_limit
      ) t
    ), '[]'::jsonb);

  ELSIF p_kind = 'payouts_pending' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at)
      FROM (
        SELECT
          a.id::text AS id,
          a.account_holder_name AS title,
          COALESCE(s.trading_name, s.legal_name, 'Unknown supplier') AS subtitle,
          'Payout account (' || a.method || ') awaiting verification' AS detail,
          a.created_at,
          'supplier_payout' AS link_type,
          a.supplier_id::text AS link_id,
          'supplier-payouts' AS link_hint,
          'WARNING' AS severity
        FROM supplier_payout_accounts a
        LEFT JOIN suppliers s ON s.id = a.supplier_id
        WHERE a.status = 'PENDING_VERIFICATION'
        ORDER BY a.created_at
        LIMIT v_limit
      ) t
    ), '[]'::jsonb);

  ELSIF p_kind = 'low_ratings' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at)
      FROM (
        SELECT
          r.id::text AS id,
          r.rating || '-star review' AS title,
          COALESCE(s.trading_name, s.legal_name, 'Unknown supplier') AS subtitle,
          COALESCE('Order ' || o.order_number, 'Review awaiting a supplier reply') AS detail,
          r.created_at,
          'review' AS link_type,
          r.id::text AS link_id,
          'suppliers' AS link_hint,
          'WARNING' AS severity
        FROM order_ratings r
        LEFT JOIN suppliers s ON s.id = r.supplier_id
        LEFT JOIN marketplace_orders o ON o.id = r.order_id
        WHERE NOT r.is_hidden AND r.rating <= 3 AND r.supplier_reply IS NULL
        ORDER BY r.created_at
        LIMIT v_limit
      ) t
    ), '[]'::jsonb);

  ELSIF p_kind = 'notif_backlog' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at)
      FROM (
        SELECT
          n.id::text AS id,
          n.event_type AS title,
          COALESCE(n.recipient_address, 'No address') AS subtitle,
          'Queued ' || floor(EXTRACT(EPOCH FROM (now() - n.scheduled_for)) / 60)::int || ' minutes ago, attempt ' || n.attempts AS detail,
          n.created_at,
          'notification' AS link_type,
          n.id::text AS link_id,
          'reports' AS link_hint,
          'WARNING' AS severity
        FROM marketplace_notifications n
        WHERE n.status = 'PENDING'
        ORDER BY n.scheduled_for
        LIMIT v_limit
      ) t
    ), '[]'::jsonb);

  ELSIF p_kind = 'notif_failed' THEN
    RETURN COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at)
      FROM (
        SELECT
          n.id::text AS id,
          n.event_type AS title,
          COALESCE(n.recipient_address, 'No address') AS subtitle,
          COALESCE(n.last_error, 'Delivery failed') || ' (after ' || n.attempts || ' attempts)' AS detail,
          n.created_at,
          'notification' AS link_type,
          n.id::text AS link_id,
          'reports' AS link_hint,
          'CRITICAL' AS severity
        FROM marketplace_notifications n
        WHERE n.status = 'FAILED'
        ORDER BY n.created_at DESC
        LIMIT v_limit
      ) t
    ), '[]'::jsonb);
  END IF;

  RAISE EXCEPTION 'Unknown attention kind: %', p_kind USING ERRCODE = '22023';
END;
$function$;

REVOKE ALL ON FUNCTION public.marketplace_attention_items(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketplace_attention_items(text, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Notification queue management
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.retry_marketplace_notification(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may retry notifications'
      USING ERRCODE = '42501';
  END IF;

  UPDATE marketplace_notifications
  SET status = 'PENDING',
      attempts = 0,
      scheduled_for = now(),
      last_error = NULL
  WHERE id = p_id
    AND status IN ('FAILED', 'SKIPPED')
    AND recipient_address IS NOT NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.retry_marketplace_notification(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retry_marketplace_notification(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.discard_marketplace_notification(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may discard notifications'
      USING ERRCODE = '42501';
  END IF;

  -- Kept as SKIPPED rather than deleted, so the outbox remains a complete audit trail.
  UPDATE marketplace_notifications
  SET status = 'SKIPPED',
      last_error = COALESCE(last_error, 'Discarded by an administrator'),
      scheduled_for = now()
  WHERE id = p_id
    AND status IN ('FAILED', 'PENDING');
END;
$function$;

REVOKE ALL ON FUNCTION public.discard_marketplace_notification(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.discard_marketplace_notification(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.retry_all_failed_notifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may retry notifications'
      USING ERRCODE = '42501';
  END IF;

  UPDATE marketplace_notifications
  SET status = 'PENDING',
      attempts = 0,
      scheduled_for = now(),
      last_error = NULL
  WHERE status = 'FAILED'
    AND recipient_address IS NOT NULL;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.retry_all_failed_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retry_all_failed_notifications() TO authenticated, service_role;
