-- Correct terminal journey stages for offers cancelled by earlier order triggers,
-- and keep cancellation push copy accurate during driver reassignment.
CREATE OR REPLACE FUNCTION public.release_delivery_when_marketplace_order_cancelled()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'CANCELLED' THEN
    UPDATE public.delivery_assignments a
    SET status = 'CANCELLED',
        journey_stage = 'CANCELLED',
        response_expires_at = COALESCE(a.response_expires_at, now()),
        assignment_notes = concat_ws(
          E'\\n',
          NULLIF(a.assignment_notes, ''),
          'Automatically cancelled because marketplace order ' || NEW.order_number || ' was cancelled.'
        ),
        updated_at = now()
    WHERE a.order_id = NEW.id
      AND (
        a.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
        OR (a.status = 'CANCELLED' AND a.journey_stage IS DISTINCT FROM 'CANCELLED')
      );

    DELETE FROM public.marketplace_driver_reservations
    WHERE order_id = NEW.id;

    UPDATE public.marketplace_notifications
    SET status = 'SKIPPED',
        last_error = 'Suppressed because the parent marketplace order was cancelled'
    WHERE order_id = NEW.id
      AND event_type = 'DELIVERY_ASSIGNED'
      AND status = 'PENDING';

    UPDATE public.marketplace_orders
    SET selected_driver_id = NULL,
        updated_at = now()
    WHERE id = NEW.id
      AND selected_driver_id IS NOT NULL;

    UPDATE public.delivery_drivers d
    SET availability = 'AVAILABLE',
        updated_at = now()
    WHERE d.id IN (
      SELECT DISTINCT a.driver_id
      FROM public.delivery_assignments a
      WHERE a.order_id = NEW.id
    )
      AND d.availability = 'BUSY'
      AND NOT EXISTS (
        SELECT 1
        FROM public.delivery_assignments active
        WHERE active.driver_id = d.id
          AND active.order_id <> NEW.id
          AND active.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
      );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispatch_marketplace_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  recipient_user_id uuid;
  recipient_title text;
  recipient_body text;
  target_url text;
  event_kind text;
  order_ref text;
  parent_order_status text;
  internal_token text;
BEGIN
  IF TG_TABLE_NAME = 'marketplace_orders' THEN
    IF NEW.status <> 'PAID' OR (TG_OP = 'UPDATE' AND OLD.status = 'PAID') THEN
      RETURN NEW;
    END IF;

    SELECT s.user_id INTO recipient_user_id
    FROM public.suppliers s
    WHERE s.id = NEW.supplier_id;

    recipient_title := 'New paid marketplace order';
    recipient_body := 'Order ' || NEW.order_number || ' is waiting for your response.';
    target_url := '/app/supplier/orders';
    event_kind := 'supplier_order';
    order_ref := NEW.id::text;
  ELSE
    IF NEW.status NOT IN ('ASSIGNED', 'CANCELLED')
       OR (TG_OP = 'UPDATE' AND NEW.status = OLD.status) THEN
      RETURN NEW;
    END IF;

    SELECT d.user_id, o.order_number, o.status
    INTO recipient_user_id, order_ref, parent_order_status
    FROM public.delivery_drivers d
    JOIN public.marketplace_orders o ON o.id = NEW.order_id
    WHERE d.id = NEW.driver_id;

    target_url := '/app/driver';

    IF NEW.status = 'CANCELLED' THEN
      recipient_title := 'Delivery assignment cancelled';
      IF parent_order_status = 'CANCELLED' THEN
        recipient_body := 'The delivery for order ' || order_ref ||
          ' was cancelled because the supplier cannot fulfil the order.';
      ELSE
        recipient_body := 'Your delivery assignment for order ' || order_ref ||
          ' was cancelled. Check your driver workspace for the latest status.';
      END IF;
      event_kind := 'driver_assignment_cancelled';
    ELSE
      recipient_title := 'New delivery offer';
      recipient_body := 'A marketplace delivery is waiting for your response.';
      event_kind := 'driver_assignment';
    END IF;
  END IF;

  IF recipient_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO internal_token
  FROM vault.decrypted_secrets
  WHERE name = 'dairiq_push_internal_token';

  IF internal_token IS NULL THEN
    RAISE WARNING 'Marketplace push not dispatched: internal token is not configured';
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := 'https://qggzkwovufvxcqyuxzla.supabase.co/functions/v1/marketplace-push',
    body := jsonb_build_object(
      'recipientUserId', recipient_user_id,
      'title', recipient_title,
      'body', recipient_body,
      'url', target_url,
      'kind', event_kind,
      'tag', event_kind || ':' || order_ref,
      'requireInteraction', NEW.status = 'ASSIGNED'
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dairiq-internal-token', internal_token
    ),
    timeout_milliseconds := 5000
  );

  RETURN NEW;
END;
$function$;
