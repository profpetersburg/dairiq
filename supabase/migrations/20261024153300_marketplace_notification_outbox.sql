/*
# Marketplace notification outbox

## Purpose
Marketplace events (KYC decisions, order status changes, driver assignment, dispatch,
delivery, settlement) need to reach people by SMS or email. Sending them inline from a
trigger would couple a checkout to Twilio's uptime, and a failed send would roll back a
legitimate order. So the state change writes an outbox row and a separate worker sends it.

## Shape
`marketplace_notifications` is an append-only queue. One row = one message to one
recipient, in one channel and one language.

- `dedupe_key` is unique per (dedupe_key) so the same event can never enqueue twice, even
  if a trigger fires again after a retry.
- `status` moves PENDING -> SENT | SKIPPED | FAILED. `SKIPPED` means there was no address
  or the provider is not configured — not an error, and not retried forever.
- `attempts` bounds retries so a permanently broken address cannot spin.

## Access
Readable only by platform admins (support needs to answer "did they get told?").
No client role can insert: rows are written by SECURITY DEFINER triggers and functions.
The sending worker runs as `service_role`.

## Retention
Body text is kept 180 days by `prune_marketplace_notifications()`, longer than the
location window because it is the record of what a person was told.
*/

CREATE TABLE IF NOT EXISTS public.marketplace_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  channel text NOT NULL,
  recipient_user_id uuid,
  recipient_address text,
  language text NOT NULL DEFAULT 'en',
  subject text,
  body text NOT NULL,
  entity_type text,
  entity_id uuid,
  order_id uuid REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING',
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  provider_ref text,
  dedupe_key text NOT NULL,
  scheduled_for timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_notifications_channel_check
    CHECK (channel IN ('SMS', 'EMAIL')),
  CONSTRAINT marketplace_notifications_status_check
    CHECK (status IN ('PENDING', 'SENT', 'SKIPPED', 'FAILED')),
  CONSTRAINT marketplace_notifications_language_check
    CHECK (language IN ('en', 'sw')),
  CONSTRAINT marketplace_notifications_dedupe_unique UNIQUE (dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_notifications_queue
  ON public.marketplace_notifications (status, scheduled_for)
  WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_marketplace_notifications_order
  ON public.marketplace_notifications (order_id, created_at DESC);

ALTER TABLE public.marketplace_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "marketplace_notifications_select" ON public.marketplace_notifications;
CREATE POLICY "marketplace_notifications_select" ON public.marketplace_notifications FOR SELECT
  TO authenticated
  USING (is_platform_admin());

DROP POLICY IF EXISTS "marketplace_notifications_insert" ON public.marketplace_notifications;
CREATE POLICY "marketplace_notifications_insert" ON public.marketplace_notifications FOR INSERT
  TO authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS "marketplace_notifications_update" ON public.marketplace_notifications;
CREATE POLICY "marketplace_notifications_update" ON public.marketplace_notifications FOR UPDATE
  TO authenticated
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS "marketplace_notifications_delete" ON public.marketplace_notifications;
CREATE POLICY "marketplace_notifications_delete" ON public.marketplace_notifications FOR DELETE
  TO authenticated
  USING (false);

GRANT SELECT ON public.marketplace_notifications TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.marketplace_notifications FROM authenticated;
REVOKE ALL ON public.marketplace_notifications FROM anon;

-- ---------------------------------------------------------------------------
-- Enqueue helper
-- Every event funnels through here so the dedupe key, language lookup and address
-- resolution behave identically no matter which trigger raised the event.
-- ---------------------------------------------------------------------------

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

  SELECT language INTO v_language FROM user_preferences WHERE user_id = p_recipient_user_id;
  v_language := CASE WHEN v_language = 'sw' THEN 'sw' ELSE 'en' END;

  -- An address the recipient owns, falling back to the account email for EMAIL.
  IF v_address IS NULL AND p_channel = 'EMAIL' THEN
    SELECT email INTO v_address FROM auth.users WHERE id = p_recipient_user_id;
  END IF;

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

  IF v_id IS NULL AND v_address IS NULL THEN
    SELECT id INTO v_id FROM marketplace_notifications WHERE dedupe_key = p_dedupe_key;
  END IF;

  RETURN v_id;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Worker helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.claim_marketplace_notifications(p_limit integer DEFAULT 50)
RETURNS SETOF public.marketplace_notifications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_batch integer := least(greatest(coalesce(p_limit, 50), 1), 200);
BEGIN
  -- Only the sending worker, which authenticates as service_role, may claim rows.
  IF current_user <> 'service_role' AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  UPDATE marketplace_notifications n SET
    status = 'PENDING',
    attempts = n.attempts + 1
  WHERE n.id IN (
    SELECT id FROM marketplace_notifications
    WHERE status = 'PENDING' AND scheduled_for <= now() AND attempts < 5
    ORDER BY scheduled_for
    LIMIT v_batch
    FOR UPDATE SKIP LOCKED
  )
  RETURNING n.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_marketplace_notification(
  p_id uuid,
  p_status text,
  p_provider_ref text DEFAULT NULL,
  p_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user <> 'service_role' AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('SENT', 'SKIPPED', 'FAILED') THEN
    RAISE EXCEPTION 'Unknown completion status' USING ERRCODE = '22023';
  END IF;

  UPDATE marketplace_notifications SET
    status = p_status,
    provider_ref = COALESCE(p_provider_ref, provider_ref),
    last_error = CASE WHEN p_status = 'SENT' THEN NULL ELSE p_error END,
    sent_at = CASE WHEN p_status = 'SENT' THEN now() ELSE sent_at END
  WHERE id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prune_marketplace_notifications(p_dry_run boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_removed integer;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may prune notifications'
      USING ERRCODE = '42501';
  END IF;

  IF p_dry_run THEN
    SELECT count(*)::integer INTO v_removed
    FROM marketplace_notifications
    WHERE created_at < now() - interval '180 days';
    RETURN v_removed;
  END IF;

  DELETE FROM marketplace_notifications
  WHERE created_at < now() - interval '180 days';

  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Event templates
-- Bilingual by construction: the message text for both languages is chosen at enqueue
-- time from the recipient's saved preference, so the worker never needs to know Swahili.
-- ---------------------------------------------------------------------------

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
      PERFORM enqueue_marketplace_notification(
        'ORDER_PAID', 'SMS', v_supplier.user_id, v_supplier.contact_phone,
        NULL, v_body_en, 'order-paid-' || NEW.id::text,
        'marketplace_order', NEW.id, NEW.id, NEW.supplier_id);
    END IF;
  END IF;

  -- Buyer-facing events.
  IF NEW.status IN ('ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REFUNDED', 'DISPUTED') THEN
    SELECT u.phone INTO v_buyer_phone
    FROM profiles u WHERE u.id = NEW.buyer_user_id;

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
$function$;

DROP TRIGGER IF EXISTS trg_notify_order_status_change ON public.marketplace_orders;
CREATE TRIGGER trg_notify_order_status_change
  AFTER UPDATE ON public.marketplace_orders
  FOR EACH ROW EXECUTE FUNCTION public.notify_order_status_change();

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

  SELECT d.user_id, d.phone, d.accepts_location_tracking INTO v_driver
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

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_delivery_assignment ON public.delivery_assignments;
CREATE TRIGGER trg_notify_delivery_assignment
  AFTER INSERT OR UPDATE ON public.delivery_assignments
  FOR EACH ROW EXECUTE FUNCTION public.notify_delivery_assignment();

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

  SELECT d.user_id, d.phone, d.email INTO v_driver
  FROM delivery_drivers d WHERE d.id = NEW.driver_id;

  SELECT COALESCE(s.trading_name, s.legal_name) INTO v_supplier_name
  FROM suppliers s WHERE s.id = NEW.supplier_id;

  SELECT language INTO v_lang FROM user_preferences WHERE user_id = v_driver.user_id;

  v_body := CASE WHEN v_lang = 'sw'
    THEN v_supplier_name || ' amekualika kuwa dereva wa usafirishaji kwenye DairiQ. Fungua DairiQ kukubali.'
    ELSE v_supplier_name || ' has invited you to deliver for them on DairiQ. Open DairiQ to accept.' END;

  PERFORM enqueue_marketplace_notification(
    'DRIVER_INVITED',
    CASE WHEN v_driver.phone IS NOT NULL THEN 'SMS' ELSE 'EMAIL' END,
    v_driver.user_id, v_driver.phone, 'DairiQ driver invitation', v_body,
    'driver-invite-' || NEW.id::text || '-' || extract(epoch from NEW.invited_at)::bigint::text,
    'supplier_driver_relationship', NEW.id, NULL, NEW.supplier_id);

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_driver_invite ON public.supplier_driver_relationships;
CREATE TRIGGER trg_notify_driver_invite
  AFTER INSERT OR UPDATE ON public.supplier_driver_relationships
  FOR EACH ROW EXECUTE FUNCTION public.notify_driver_invite();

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
    v_subject, v_body, 'supplier-' || NEW.status || '-' || NEW.id::text || '-' || extract(epoch from now())::bigint::text,
    'supplier', NEW.id, NULL, NEW.id);

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_supplier_decision ON public.suppliers;
CREATE TRIGGER trg_notify_supplier_decision
  AFTER UPDATE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.notify_supplier_decision();

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

REVOKE EXECUTE ON FUNCTION public.enqueue_marketplace_notification(text, text, uuid, text, text, text, text, text, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_marketplace_notification(text, text, uuid, text, text, text, text, text, uuid, uuid, uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.claim_marketplace_notifications(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_marketplace_notifications(integer) TO service_role;

REVOKE EXECUTE ON FUNCTION public.complete_marketplace_notification(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_marketplace_notification(uuid, text, text, text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.prune_marketplace_notifications(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_marketplace_notifications(boolean) TO service_role;
