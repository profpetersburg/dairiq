-- Extend the existing marketplace push dispatcher to notify drivers when
-- an active assignment is cancelled because its parent order was cancelled.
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

    SELECT d.user_id, o.order_number
    INTO recipient_user_id, order_ref
    FROM public.delivery_drivers d
    JOIN public.marketplace_orders o ON o.id = NEW.order_id
    WHERE d.id = NEW.driver_id;

    target_url := '/app/driver';

    IF NEW.status = 'CANCELLED' THEN
      recipient_title := 'Delivery cancelled';
      recipient_body := 'The delivery for order ' || order_ref ||
        ' was cancelled because the supplier cannot fulfil the order.';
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
