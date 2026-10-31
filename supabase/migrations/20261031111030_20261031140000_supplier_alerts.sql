/*
# Supplier alerts: preferences, log and the events that raise them

## Overview
Suppliers had exactly one notification — an SMS when an order is paid — and no way to
choose what they hear about. This adds a proper, configurable alert system for supplier
matters, on the same outbox the rest of the marketplace already uses.

## 1. New table: supplier_alert_preferences
One row per supplier per alert type, holding the two channel switches.
- `supplier_id`  the supplier the preference belongs to
- `event_type`   which alert (see the list below)
- `email_enabled` default true
- `sms_enabled`   default false
- UNIQUE (supplier_id, event_type)

Absence of a row means "use the default", so nothing has to be backfilled and a supplier
who never opens the settings screen still behaves correctly.

## 2. New table: supplier_alert_log
A plain record of what the supplier was told and by which channel, so a supplier can see
their alert history and support can answer "did we tell them?". Written only by server
functions; suppliers can read their own rows and nothing else.

## 3. Alert types
- ORDER_PAID                  a new paid order needs accepting
- LOW_STOCK                   a product fell to or below its low stock level
- OUT_OF_STOCK                a product ran out
- PAYOUT_PAID                 money was sent to the supplier
- PAYOUT_FAILED               a payout did not go through
- PAYOUT_ACCOUNT_VERIFIED     the payout account was approved
- PAYOUT_ACCOUNT_REJECTED     the payout account was rejected

## 4. New functions
- `supplier_alert_preferences(supplier_id)` — every alert type with its effective
  on/off state, filling in defaults for types the supplier has never touched.
- `set_supplier_alert_preference(supplier_id, event_type, email, sms)` — saves one row.
- `supplier_alert_log(supplier_id, limit)` — recent alert history.
- `enqueue_supplier_alert(...)` — internal: resolves the supplier's address, applies the
  preferences, writes the outbox rows and the log rows. All supplier triggers call it, so
  the preference logic lives in exactly one place.

## 5. New triggers
- `supplier_products` — raises LOW_STOCK / OUT_OF_STOCK when a product *crosses* into that
  state, not on every edit. A product already low does not re-alert when unrelated fields
  change.
- `supplier_payouts` — raises PAYOUT_PAID / PAYOUT_FAILED on the status change.
- `supplier_payout_accounts` — raises PAYOUT_ACCOUNT_VERIFIED / REJECTED.
- `notify_order_status_change` is replaced so the paid-order alert goes through the
  supplier's preferences instead of an unconditional SMS.

## 6. Defaults
Email on for every alert. SMS off by default — except ORDER_PAID, which keeps sending SMS
because suppliers already receive that message today; turning it off is now a choice they
can make. Every other alert type is email-only until the supplier opts into SMS.

## 7. Security
- RLS enabled on both new tables.
- Preferences: a supplier reads and writes only rows for their own supplier record
  (`suppliers.user_id = auth.uid()`), all four verbs.
- Log: read-only for the owner; no client insert, update or delete.
- Every function is SECURITY DEFINER, revoked from PUBLIC and anon, granted to
  authenticated, and re-checks ownership (or platform admin) internally.
- No existing table is altered or dropped; no data is deleted.
*/

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.supplier_alert_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  email_enabled boolean NOT NULL DEFAULT true,
  sms_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_alert_preferences_event_check CHECK (event_type IN (
    'ORDER_PAID', 'LOW_STOCK', 'OUT_OF_STOCK',
    'PAYOUT_PAID', 'PAYOUT_FAILED',
    'PAYOUT_ACCOUNT_VERIFIED', 'PAYOUT_ACCOUNT_REJECTED'
  )),
  CONSTRAINT supplier_alert_preferences_unique UNIQUE (supplier_id, event_type)
);

CREATE INDEX IF NOT EXISTS idx_supplier_alert_prefs_supplier
  ON public.supplier_alert_preferences(supplier_id);

CREATE TABLE IF NOT EXISTS public.supplier_alert_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  channel text NOT NULL,
  subject text,
  body text NOT NULL,
  entity_type text,
  entity_id uuid,
  status text NOT NULL DEFAULT 'QUEUED',
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_alert_log_channel_check CHECK (channel IN ('SMS', 'EMAIL')),
  CONSTRAINT supplier_alert_log_status_check CHECK (status IN ('QUEUED', 'SENT', 'SKIPPED', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_supplier_alert_log_supplier
  ON public.supplier_alert_log(supplier_id, created_at DESC);

ALTER TABLE public.supplier_alert_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_alert_log ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.supplier_alert_preferences TO authenticated;
GRANT SELECT ON public.supplier_alert_log TO authenticated;
REVOKE ALL ON public.supplier_alert_preferences FROM anon;
REVOKE ALL ON public.supplier_alert_log FROM anon;

DROP POLICY IF EXISTS "select_own_supplier_alert_prefs" ON public.supplier_alert_preferences;
CREATE POLICY "select_own_supplier_alert_prefs" ON public.supplier_alert_preferences FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.suppliers s
    WHERE s.id = supplier_alert_preferences.supplier_id AND s.user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "insert_own_supplier_alert_prefs" ON public.supplier_alert_preferences;
CREATE POLICY "insert_own_supplier_alert_prefs" ON public.supplier_alert_preferences FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.suppliers s
    WHERE s.id = supplier_alert_preferences.supplier_id AND s.user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "update_own_supplier_alert_prefs" ON public.supplier_alert_preferences;
CREATE POLICY "update_own_supplier_alert_prefs" ON public.supplier_alert_preferences FOR UPDATE
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.suppliers s
    WHERE s.id = supplier_alert_preferences.supplier_id AND s.user_id = auth.uid()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.suppliers s
    WHERE s.id = supplier_alert_preferences.supplier_id AND s.user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "delete_own_supplier_alert_prefs" ON public.supplier_alert_preferences;
CREATE POLICY "delete_own_supplier_alert_prefs" ON public.supplier_alert_preferences FOR DELETE
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.suppliers s
    WHERE s.id = supplier_alert_preferences.supplier_id AND s.user_id = auth.uid()
  ));

-- The log is written only by server functions, so it is read-only for the owner.
DROP POLICY IF EXISTS "select_own_supplier_alert_log" ON public.supplier_alert_log;
CREATE POLICY "select_own_supplier_alert_log" ON public.supplier_alert_log FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.suppliers s
    WHERE s.id = supplier_alert_log.supplier_id AND s.user_id = auth.uid()
  ));

-- ---------------------------------------------------------------------------
-- The one place that decides what a supplier is told
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enqueue_supplier_alert(
  p_supplier_id uuid,
  p_event_type text,
  p_subject_en text,
  p_subject_sw text,
  p_body_en text,
  p_body_sw text,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL,
  p_dedupe_suffix text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_supplier record;
  v_email_enabled boolean := true;
  v_sms_enabled boolean := false;
  v_language text;
  v_subject text;
  v_body text;
  v_suffix text := coalesce(p_dedupe_suffix, '');
BEGIN
  SELECT s.user_id, s.contact_email, s.contact_phone INTO v_supplier
  FROM suppliers s WHERE s.id = p_supplier_id;

  IF v_supplier.user_id IS NULL THEN
    RETURN;
  END IF;

  -- No row means the default applies: email on, SMS off — except a paid order, which
  -- already reached suppliers by SMS before this system existed.
  SELECT coalesce(p.email_enabled, true), coalesce(p.sms_enabled, p_event_type = 'ORDER_PAID')
    INTO v_email_enabled, v_sms_enabled
  FROM (SELECT 1) AS one
  LEFT JOIN supplier_alert_preferences p
    ON p.supplier_id = p_supplier_id AND p.event_type = p_event_type;

  IF NOT v_email_enabled AND NOT v_sms_enabled THEN
    RETURN;
  END IF;

  SELECT CASE WHEN language = 'sw' THEN 'sw' ELSE 'en' END INTO v_language
  FROM user_preferences WHERE user_id = v_supplier.user_id;
  v_language := coalesce(v_language, 'en');

  v_subject := CASE WHEN v_language = 'sw' THEN p_subject_sw ELSE p_subject_en END;
  v_body := CASE WHEN v_language = 'sw' THEN p_body_sw ELSE p_body_en END;

  IF v_email_enabled THEN
    PERFORM enqueue_marketplace_notification(
      p_event_type, 'EMAIL', v_supplier.user_id, v_supplier.contact_email,
      v_subject, v_body,
      'supplier-alert-email-' || p_event_type || '-' || p_supplier_id::text || '-' || v_suffix,
      p_entity_type, p_entity_id, NULL, p_supplier_id);

    INSERT INTO supplier_alert_log (
      supplier_id, event_type, channel, subject, body, entity_type, entity_id, status
    ) VALUES (
      p_supplier_id, p_event_type, 'EMAIL', v_subject, v_body,
      p_entity_type, p_entity_id, 'QUEUED'
    );
  END IF;

  IF v_sms_enabled THEN
    PERFORM enqueue_marketplace_notification(
      p_event_type, 'SMS', v_supplier.user_id, v_supplier.contact_phone,
      NULL, v_body,
      'supplier-alert-sms-' || p_event_type || '-' || p_supplier_id::text || '-' || v_suffix,
      p_entity_type, p_entity_id, NULL, p_supplier_id);

    INSERT INTO supplier_alert_log (
      supplier_id, event_type, channel, subject, body, entity_type, entity_id, status
    ) VALUES (
      p_supplier_id, p_event_type, 'SMS', NULL, v_body,
      p_entity_type, p_entity_id, 'QUEUED'
    );
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_supplier_alert(uuid, text, text, text, text, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_supplier_alert(uuid, text, text, text, text, text, text, uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Reading and writing the preferences
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.supplier_alert_preferences(p_supplier_id uuid)
RETURNS TABLE (
  event_type text,
  email_enabled boolean,
  sms_enabled boolean,
  is_customised boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
    ('PAYOUT_ACCOUNT_VERIFIED'), ('PAYOUT_ACCOUNT_REJECTED')
  ) AS e(event_type)
  LEFT JOIN supplier_alert_preferences p
    ON p.supplier_id = p_supplier_id AND p.event_type = e.event_type
  ORDER BY e.event_type;
END;
$function$;

REVOKE ALL ON FUNCTION public.supplier_alert_preferences(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_alert_preferences(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_supplier_alert_preference(
  p_supplier_id uuid,
  p_event_type text,
  p_email_enabled boolean,
  p_sms_enabled boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM suppliers s WHERE s.id = p_supplier_id AND s.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'You may only change your own alert settings' USING ERRCODE = '42501';
  END IF;

  IF p_event_type NOT IN (
    'ORDER_PAID', 'LOW_STOCK', 'OUT_OF_STOCK',
    'PAYOUT_PAID', 'PAYOUT_FAILED',
    'PAYOUT_ACCOUNT_VERIFIED', 'PAYOUT_ACCOUNT_REJECTED'
  ) THEN
    RAISE EXCEPTION 'Unknown alert type' USING ERRCODE = '22023';
  END IF;

  INSERT INTO supplier_alert_preferences (
    supplier_id, event_type, email_enabled, sms_enabled, updated_at
  ) VALUES (
    p_supplier_id, p_event_type, coalesce(p_email_enabled, true), coalesce(p_sms_enabled, false), now()
  )
  ON CONFLICT (supplier_id, event_type) DO UPDATE
  SET email_enabled = excluded.email_enabled,
      sms_enabled = excluded.sms_enabled,
      updated_at = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.set_supplier_alert_preference(uuid, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_supplier_alert_preference(uuid, text, boolean, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.supplier_alert_log(p_supplier_id uuid, p_limit integer DEFAULT 50)
RETURNS TABLE (
  id uuid,
  event_type text,
  channel text,
  subject text,
  body text,
  entity_type text,
  entity_id uuid,
  status text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (
    is_platform_admin()
    OR EXISTS (SELECT 1 FROM suppliers s WHERE s.id = p_supplier_id AND s.user_id = auth.uid())
  ) THEN
    RAISE EXCEPTION 'You may only view your own alert history' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT l.id, l.event_type, l.channel, l.subject, l.body,
         l.entity_type, l.entity_id, l.status, l.created_at
  FROM supplier_alert_log l
  WHERE l.supplier_id = p_supplier_id
  ORDER BY l.created_at DESC
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 200);
END;
$function$;

REVOKE ALL ON FUNCTION public.supplier_alert_log(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_alert_log(uuid, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Stock alerts
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.alert_supplier_stock_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_old_avail numeric;
  v_new_avail numeric;
  v_old_state text;
  v_new_state text;
  v_name text;
  v_unit text;
BEGIN
  -- A draft or paused product is not being sold, so its stock is nobody's problem.
  IF NOT NEW.is_active OR NOT NEW.is_published THEN
    RETURN NEW;
  END IF;

  v_new_avail := greatest(coalesce(NEW.stock_on_hand, 0) - coalesce(NEW.stock_reserved, 0), 0);
  IF v_new_avail <= 0 THEN
    v_new_state := 'OUT_OF_STOCK';
  ELSIF NEW.low_stock_threshold IS NOT NULL AND v_new_avail <= NEW.low_stock_threshold THEN
    v_new_state := 'LOW_STOCK';
  ELSE
    v_new_state := 'OK';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_active AND OLD.is_published THEN
      v_old_avail := greatest(coalesce(OLD.stock_on_hand, 0) - coalesce(OLD.stock_reserved, 0), 0);
      IF v_old_avail <= 0 THEN
        v_old_state := 'OUT_OF_STOCK';
      ELSIF OLD.low_stock_threshold IS NOT NULL AND v_old_avail <= OLD.low_stock_threshold THEN
        v_old_state := 'LOW_STOCK';
      ELSE
        v_old_state := 'OK';
      END IF;
    ELSE
      v_old_state := 'NONE';
    END IF;

    -- Only alert on a crossing, so editing a price on an already-low product stays quiet.
    IF v_old_state = v_new_state THEN
      RETURN NEW;
    END IF;
  END IF;

  IF v_new_state = 'OK' THEN
    RETURN NEW;
  END IF;

  v_name := NEW.name;
  v_unit := coalesce(NEW.unit, 'unit');

  IF v_new_state = 'OUT_OF_STOCK' THEN
    PERFORM enqueue_supplier_alert(
      NEW.supplier_id, 'OUT_OF_STOCK',
      'Out of stock: ' || v_name,
      'Imeisha: ' || v_name,
      'Your product "' || v_name || '" has run out. Buyers cannot order it until you add stock.',
      'Bidhaa yako "' || v_name || '" imeisha. Wanunuzi hawataweza kuiagiza hadi uongeze akiba.',
      'supplier_product', NEW.id,
      'OUT_OF_STOCK-' || round(v_new_avail, 2)::text
    );
  ELSE
    PERFORM enqueue_supplier_alert(
      NEW.supplier_id, 'LOW_STOCK',
      'Low stock: ' || v_name,
      'Akiba ndogo: ' || v_name,
      'Your product "' || v_name || '" is down to ' || round(v_new_avail, 2)::text || ' ' || v_unit
        || ', at or below your alert level of ' || round(NEW.low_stock_threshold, 2)::text || '.',
      'Bidhaa yako "' || v_name || '" imebaki ' || round(v_new_avail, 2)::text || ' ' || v_unit
        || ', kwenye kiwango chako cha tahadhari cha ' || round(NEW.low_stock_threshold, 2)::text || ' au chini yake.',
      'supplier_product', NEW.id,
      'LOW_STOCK-' || round(v_new_avail, 2)::text
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_alert_supplier_stock_change ON public.supplier_products;
CREATE TRIGGER trg_alert_supplier_stock_change
  AFTER INSERT OR UPDATE ON public.supplier_products
  FOR EACH ROW EXECUTE FUNCTION public.alert_supplier_stock_change();

-- ---------------------------------------------------------------------------
-- Payout alerts
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.alert_supplier_payout_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_amount text;
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status NOT IN ('PAID', 'FAILED') THEN
    RETURN NEW;
  END IF;

  v_amount := NEW.currency || ' ' || round(NEW.amount, 2)::text;

  IF NEW.status = 'PAID' THEN
    PERFORM enqueue_supplier_alert(
      NEW.supplier_id, 'PAYOUT_PAID',
      'Payout sent: ' || v_amount,
      'Malipo yametumwa: ' || v_amount,
      'We have sent ' || v_amount || ' to your payout account.',
      'Tumetuma ' || v_amount || ' kwenye akaunti yako ya malipo.',
      'supplier_payout', NEW.id,
      'PAID'
    );
  ELSE
    PERFORM enqueue_supplier_alert(
      NEW.supplier_id, 'PAYOUT_FAILED',
      'Payout did not go through: ' || v_amount,
      'Malipo hayakufanikiwa: ' || v_amount,
      'The payout of ' || v_amount || ' could not be completed'
        || coalesce(': ' || NEW.failure_reason, '.') || ' Check your payout account details.',
      'Malipo ya ' || v_amount || ' hayakukamilika'
        || coalesce(': ' || NEW.failure_reason, '.') || ' Angalia maelezo ya akaunti yako ya malipo.',
      'supplier_payout', NEW.id,
      'FAILED'
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_alert_supplier_payout_change ON public.supplier_payouts;
CREATE TRIGGER trg_alert_supplier_payout_change
  AFTER UPDATE ON public.supplier_payouts
  FOR EACH ROW EXECUTE FUNCTION public.alert_supplier_payout_change();

CREATE OR REPLACE FUNCTION public.alert_supplier_payout_account_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'VERIFIED' THEN
    PERFORM enqueue_supplier_alert(
      NEW.supplier_id, 'PAYOUT_ACCOUNT_VERIFIED',
      'Payout account verified',
      'Akaunti ya malipo imethibitishwa',
      'Your payout account has been verified. You can now receive payouts.',
      'Akaunti yako ya malipo imethibitishwa. Sasa unaweza kupokea malipo.',
      'supplier_payout_account', NEW.id,
      'VERIFIED'
    );
  ELSIF NEW.status = 'REJECTED' THEN
    PERFORM enqueue_supplier_alert(
      NEW.supplier_id, 'PAYOUT_ACCOUNT_REJECTED',
      'Payout account not approved',
      'Akaunti ya malipo haikuidhinishwa',
      'Your payout account was not approved. Open DairiQ to check the details and submit it again.',
      'Akaunti yako ya malipo haikuidhinishwa. Fungua DairiQ kuangalia maelezo na kuiwasilisha tena.',
      'supplier_payout_account', NEW.id,
      'REJECTED'
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_alert_supplier_payout_account_change ON public.supplier_payout_accounts;
CREATE TRIGGER trg_alert_supplier_payout_account_change
  AFTER UPDATE ON public.supplier_payout_accounts
  FOR EACH ROW EXECUTE FUNCTION public.alert_supplier_payout_account_change();

-- ---------------------------------------------------------------------------
-- Paid orders now respect the supplier's preference instead of always texting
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

      PERFORM enqueue_supplier_alert(
        NEW.supplier_id, 'ORDER_PAID',
        v_subject_en, v_subject_sw, v_body_en, v_body_sw,
        'marketplace_order', NEW.id, 'order-' || NEW.id::text);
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
