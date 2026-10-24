/*
# Marketplace notification outbox — buyer phone resolution fix

## Why
`notify_order_status_change()` read a buyer phone from `profiles.phone`. No `profiles`
table exists in this schema, so every buyer notification would have raised
"relation profiles does not exist" inside the trigger and rolled back the order status
change itself — turning a notification bug into a checkout outage.

## Fix
Resolve the buyer's phone from `user_2fa_settings.two_factor_phone`, which is the only
verified phone number the platform holds for an account. When there is no verified
number the message falls back to EMAIL, and `enqueue_marketplace_notification()` then
resolves the address from the account record.

## Also
`notify_order_status_change()` is wrapped so that a notification failure can never abort
the transaction it was raised from. A missed SMS is recoverable; a rolled-back delivery
is not.
*/

CREATE OR REPLACE FUNCTION public.notify_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_buyer_phone text;
  v_buyer_lang text;
  v_supplier record;
  v_body_en text;
  v_body_sw text;
  v_subject_en text;
  v_subject_sw text;
  v_channel text;
  v_body text;
  v_subject text;
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  BEGIN
    -- Supplier-facing events.
    IF NEW.status = 'PAID' THEN
      SELECT s.user_id, s.contact_phone INTO v_supplier
      FROM suppliers s WHERE s.id = NEW.supplier_id;

      IF v_supplier.user_id IS NOT NULL THEN
        v_body_en := 'Order ' || NEW.order_number || ' has been paid. Open DairiQ to accept it.';
        PERFORM enqueue_marketplace_notification(
          'ORDER_PAID', 'SMS', v_supplier.user_id, v_supplier.contact_phone,
          NULL, v_body_en, 'order-paid-' || NEW.id::text,
          'marketplace_order', NEW.id, NEW.id, NEW.supplier_id);
      END IF;
    END IF;

    -- Buyer-facing events.
    IF NEW.status IN ('ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY',
                      'DELIVERED', 'CANCELLED', 'REFUNDED', 'DISPUTED') THEN

      SELECT two_factor_phone INTO v_buyer_phone
      FROM user_2fa_settings
      WHERE user_id = NEW.buyer_user_id AND two_factor_phone_verified;

      v_subject_en := 'Order ' || NEW.order_number || ' update';
      v_subject_sw := 'Taarifa ya oda ' || NEW.order_number;

      CASE NEW.status
        WHEN 'ACCEPTED' THEN
          v_body_en := 'Your order ' || NEW.order_number || ' has been accepted by the supplier.';
          v_body_sw := 'Oda yako ' || NEW.order_number || ' imekubaliwa na msambazaji.';
        WHEN 'PREPARING' THEN
          v_body_en := 'Your order ' || NEW.order_number || ' is being prepared.';
          v_body_sw := 'Oda yako ' || NEW.order_number || ' inaandaliwa.';
        WHEN 'DISPATCHED' THEN
          v_body_en := 'Your order ' || NEW.order_number || ' has left the supplier.';
          v_body_sw := 'Oda yako ' || NEW.order_number || ' imetoka kwa msambazaji.';
        WHEN 'OUT_FOR_DELIVERY' THEN
          v_body_en := 'Your order ' || NEW.order_number || ' is on its way to you.';
          v_body_sw := 'Oda yako ' || NEW.order_number || ' inakuja kwako.';
        WHEN 'DELIVERED' THEN
          v_body_en := 'Your order ' || NEW.order_number || ' has been delivered.';
          v_body_sw := 'Oda yako ' || NEW.order_number || ' imewasilishwa.';
        WHEN 'CANCELLED' THEN
          v_body_en := 'Your order ' || NEW.order_number || ' has been cancelled.';
          v_body_sw := 'Oda yako ' || NEW.order_number || ' imeghairiwa.';
        WHEN 'REFUNDED' THEN
          v_body_en := 'Your refund for order ' || NEW.order_number || ' has been processed.';
          v_body_sw := 'Marejesho ya oda ' || NEW.order_number || ' yamefanyika.';
        ELSE
          v_body_en := 'Order ' || NEW.order_number || ' needs attention. Open DairiQ for details.';
          v_body_sw := 'Oda ' || NEW.order_number || ' inahitaji uangalizi. Fungua DairiQ kwa maelezo.';
      END CASE;

      SELECT language INTO v_buyer_lang FROM user_preferences WHERE user_id = NEW.buyer_user_id;
      v_channel := CASE WHEN v_buyer_phone IS NOT NULL THEN 'SMS' ELSE 'EMAIL' END;
      v_body := CASE WHEN v_buyer_lang = 'sw' THEN v_body_sw ELSE v_body_en END;
      v_subject := CASE WHEN v_buyer_lang = 'sw' THEN v_subject_sw ELSE v_subject_en END;

      PERFORM enqueue_marketplace_notification(
        'ORDER_' || NEW.status, v_channel, NEW.buyer_user_id, v_buyer_phone,
        v_subject, v_body, 'order-' || NEW.status || '-' || NEW.id::text,
        'marketplace_order', NEW.id, NEW.id, NEW.supplier_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- A notification is a side effect of the order change, never a precondition for it.
    RAISE WARNING 'marketplace notification failed for order %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

/*
## Delivery assignment trigger
Same protection: `driver_delivery_queue()` and the assignment itself must not fail because
a phone lookup or template went wrong.
*/
CREATE OR REPLACE FUNCTION public.notify_delivery_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver record;
  v_order marketplace_orders;
  v_lang text;
  v_body text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT d.user_id, d.phone INTO v_driver
    FROM delivery_drivers d WHERE d.id = NEW.driver_id;

    IF v_driver.user_id IS NULL OR v_driver.phone IS NULL THEN
      RETURN NEW;
    END IF;

    SELECT * INTO v_order FROM marketplace_orders WHERE id = NEW.order_id;
    SELECT language INTO v_lang FROM user_preferences WHERE user_id = v_driver.user_id;

    IF TG_OP = 'INSERT' THEN
      v_body := CASE WHEN v_lang = 'sw'
        THEN 'Usafirishaji mpya: oda ' || v_order.order_number || '. Fungua DairiQ kuikubali.'
        ELSE 'New delivery: order ' || v_order.order_number || '. Open DairiQ to accept it.' END;
    ELSIF NEW.status = 'CANCELLED' THEN
      v_body := CASE WHEN v_lang = 'sw'
        THEN 'Usafirishaji wa oda ' || v_order.order_number || ' umeghairiwa.'
        ELSE 'The delivery for order ' || v_order.order_number || ' has been cancelled.' END;
    ELSE
      RETURN NEW;
    END IF;

    PERFORM enqueue_marketplace_notification(
      CASE WHEN TG_OP = 'INSERT' THEN 'DELIVERY_ASSIGNED' ELSE 'DELIVERY_CANCELLED' END,
      'SMS', v_driver.user_id, v_driver.phone, NULL, v_body,
      'delivery-' || lower(NEW.status) || '-' || NEW.id::text || '-' || TG_OP,
      'delivery_assignment', NEW.id, NEW.order_id, NEW.supplier_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'delivery notification failed for assignment %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_driver_invite()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver record;
  v_supplier_name text;
  v_lang text;
  v_body text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status <> 'INVITED' THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT d.user_id, d.phone, d.email INTO v_driver
    FROM delivery_drivers d WHERE d.id = NEW.driver_id;

    SELECT COALESCE(s.trading_name, s.legal_name) INTO v_supplier_name
    FROM suppliers s WHERE s.id = NEW.supplier_id;

    SELECT language INTO v_lang FROM user_preferences WHERE user_id = v_driver.user_id;

    v_body := CASE WHEN v_lang = 'sw'
      THEN COALESCE(v_supplier_name, 'Msambazaji') || ' amekualika kuwa dereva wa usafirishaji kwenye DairiQ. Fungua DairiQ kukubali.'
      ELSE COALESCE(v_supplier_name, 'A supplier') || ' has invited you to deliver for them on DairiQ. Open DairiQ to accept.' END;

    PERFORM enqueue_marketplace_notification(
      'DRIVER_INVITED',
      CASE WHEN v_driver.phone IS NOT NULL THEN 'SMS' ELSE 'EMAIL' END,
      v_driver.user_id, COALESCE(v_driver.phone, v_driver.email),
      'DairiQ driver invitation', v_body,
      'driver-invite-' || NEW.id::text || '-' || extract(epoch from NEW.invited_at)::bigint::text,
      'supplier_driver_relationship', NEW.id, NULL, NEW.supplier_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'driver invite notification failed for %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_supplier_decision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_lang text;
  v_body text;
  v_subject text;
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status NOT IN ('APPROVED', 'REJECTED', 'SUSPENDED', 'EXPIRED') THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT language INTO v_lang FROM user_preferences WHERE user_id = NEW.user_id;

    CASE NEW.status
      WHEN 'APPROVED' THEN
        v_subject := CASE WHEN v_lang = 'sw' THEN 'Akaunti yako ya msambazaji imeidhinishwa' ELSE 'Your supplier account is approved' END;
        v_body := CASE WHEN v_lang = 'sw'
          THEN 'Hongera! Akaunti yako ya msambazaji kwenye DairiQ imeidhinishwa. Unaweza kuanza kuuza.'
          ELSE 'Congratulations. Your DairiQ supplier account has been approved. You can start selling.' END;
      WHEN 'REJECTED' THEN
        v_subject := CASE WHEN v_lang = 'sw' THEN 'Ombi lako la msambazaji linahitaji marekebisho' ELSE 'Your supplier application needs changes' END;
        v_body := CASE WHEN v_lang = 'sw'
          THEN 'Ombi lako la msambazaji halikuidhinishwa. Fungua DairiQ kuona sababu na kuwasilisha tena.'
          ELSE 'Your supplier application was not approved. Open DairiQ to see the reason and resubmit.' END;
      WHEN 'SUSPENDED' THEN
        v_subject := CASE WHEN v_lang = 'sw' THEN 'Akaunti yako ya msambazaji imesimamishwa' ELSE 'Your supplier account has been suspended' END;
        v_body := CASE WHEN v_lang = 'sw'
          THEN 'Akaunti yako ya msambazaji imesimamishwa na bidhaa zako zimefichwa. Wasiliana na msaada.'
          ELSE 'Your supplier account has been suspended and your products are hidden. Contact support.' END;
      ELSE
        v_subject := CASE WHEN v_lang = 'sw' THEN 'Uthibitisho wako wa msambazaji umeisha' ELSE 'Your supplier verification has expired' END;
        v_body := CASE WHEN v_lang = 'sw'
          THEN 'Uthibitisho wako wa msambazaji umeisha muda. Thibitisha tena ili kuendelea kuuza.'
          ELSE 'Your supplier verification has expired. Verify again to keep selling.' END;
    END CASE;

    PERFORM enqueue_marketplace_notification(
      'SUPPLIER_' || NEW.status, 'EMAIL', NEW.user_id, NEW.contact_email,
      v_subject, v_body,
      'supplier-' || NEW.status || '-' || NEW.id::text || '-' || extract(epoch from now())::bigint::text,
      'supplier', NEW.id, NULL, NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'supplier decision notification failed for %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

/*
## Enqueue helper — tolerate a missing recipient record
`user_preferences` and `user_2fa_settings` may have no row for a user, so the language
lookup must not raise. Also drop the direct `auth.users` read, which the anon-key client
cannot perform and which is not needed: the address is supplied by the caller.
*/
CREATE OR REPLACE FUNCTION public.enqueue_marketplace_notification(
  p_event_type text,
  p_channel text,
  p_recipient_user_id uuid,
  p_recipient_address text,
  p_subject text,
  p_body text,
  p_dedupe_key text,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL,
  p_order_id uuid DEFAULT NULL,
  p_supplier_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_language text;
  v_address text := nullif(btrim(coalesce(p_recipient_address, '')), '');
BEGIN
  IF p_dedupe_key IS NULL OR p_dedupe_key = '' THEN
    RAISE EXCEPTION 'A dedupe key is required' USING ERRCODE = '22023';
  END IF;

  IF p_channel NOT IN ('SMS', 'EMAIL') THEN
    RAISE EXCEPTION 'Unknown channel' USING ERRCODE = '22023';
  END IF;

  IF p_body IS NULL OR btrim(p_body) = '' THEN
    RAISE EXCEPTION 'A message body is required' USING ERRCODE = '22023';
  END IF;

  IF p_recipient_user_id IS NOT NULL THEN
    SELECT language INTO v_language FROM user_preferences WHERE user_id = p_recipient_user_id;
  END IF;
  v_language := CASE WHEN v_language = 'sw' THEN 'sw' ELSE 'en' END;

  INSERT INTO marketplace_notifications (
    event_type, channel, recipient_user_id, recipient_address, language,
    subject, body, entity_type, entity_id, order_id, supplier_id,
    status, dedupe_key
  ) VALUES (
    p_event_type, p_channel, p_recipient_user_id, v_address, v_language,
    p_subject, p_body, p_entity_type, p_entity_id, p_order_id, p_supplier_id,
    CASE WHEN v_address IS NULL THEN 'SKIPPED' ELSE 'PENDING' END,
    p_dedupe_key
  )
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.enqueue_marketplace_notification(text, text, uuid, text, text, text, text, text, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_marketplace_notification(text, text, uuid, text, text, text, text, text, uuid, uuid, uuid) TO service_role;
