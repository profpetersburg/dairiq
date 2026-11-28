/*
# Fix order status transitions blocked by missing profiles table

## Problem
The `notify_order_status_change` trigger fires after every UPDATE on
`marketplace_orders`. It attempts to look up the buyer's phone number from
a `profiles` table:

    SELECT u.phone INTO v_buyer_phone
    FROM profiles u WHERE u.id = NEW.buyer_user_id;

But the `profiles` table does NOT EXIST in this database. This causes a
runtime error (relation "profiles" does not exist) that aborts the entire
transaction — meaning `transition_order_status` rolls back and the supplier
sees "We could not update this order" for every accept/cancel/advance attempt.

## Fix
Rewrite the phone lookup to use `user_2fa_settings.two_factor_phone` instead
of the non-existent `profiles` table. If no phone is found (which is common —
many buyers have not set up 2FA/SMS), the trigger falls back to EMAIL channel,
which is the existing behavior when `v_buyer_phone IS NULL`.

## Security
- The trigger function remains SECURITY DEFINER, owned by postgres.
- No grants or policies are changed.
- The trigger itself is not recreated — only the function body is replaced.
*/

CREATE OR REPLACE FUNCTION public.notify_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  -- Supplier-facing events.
  IF NEW.status IN ('PAID', 'PENDING_PAYMENT') THEN
    SELECT s.user_id, s.contact_phone, COALESCE(s.trading_name, s.legal_name) AS name
    INTO v_supplier
    FROM suppliers s WHERE s.id = NEW.supplier_id;

    IF NEW.status = 'PAID' AND v_supplier.user_id IS NOT NULL THEN
      v_subject_en := 'New paid order ' || NEW.order_number;
      v_subject_sw := 'Oda mpya iliyolipwa ' || NEW.order_number;
      v_body_en := 'Order ' || NEW.order_number || ' has been paid. Open DairiQ to accept it.';
      v_body_sw := 'Oda ' || NEW.order_number || ' imelipwa. Fungua DairiQ kuikubali.';

      PERFORM enqueue_supplier_alert(
        NEW.supplier_id, 'ORDER_PAID',
        v_subject_en, v_subject_sw, v_body_en, v_body_sw,
        'marketplace_order', NEW.id, 'order-' || NEW.id::text);
    END IF;
  END IF;

  -- Buyer-facing events.
  IF NEW.status IN ('ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REFUNDED', 'DISPUTED') THEN
    -- Look up buyer phone from user_2fa_settings (the only table that stores it).
    -- If no phone is found, the notification falls back to EMAIL.
    SELECT u.two_factor_phone INTO v_buyer_phone
    FROM user_2fa_settings u WHERE u.user_id = NEW.buyer_user_id;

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

  RETURN NEW;
END;
$$;
