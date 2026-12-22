
-- Self-collection uses a buyer-only challenge, independent of driver assignments.
CREATE TABLE public.buyer_collection_codes (
  order_id uuid PRIMARY KEY REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  code text CHECK (code IS NULL OR code ~ '^[0-9]{6}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  verified_by uuid,
  revoked_at timestamptz,
  failures integer NOT NULL DEFAULT 0 CHECK (failures>=0),
  locked_until timestamptz,
  CHECK ((verified_at IS NULL)=(verified_by IS NULL)),
  CHECK ((code IS NULL)=(verified_at IS NOT NULL OR revoked_at IS NOT NULL))
);
ALTER TABLE public.buyer_collection_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buyer_collection_codes FROM PUBLIC,anon,authenticated,service_role;

-- Store the notification placeholder, never the secret or code in a general outbox.
CREATE FUNCTION public.create_buyer_collection_code(p_order_id uuid,p_notify boolean)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE o public.marketplace_orders; settings public.delivery_code_notification_settings;
  challenge uuid; bytes bytea; n integer; recipient_email text; recipient_phone text;
BEGIN
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR o.fulfilment_method<>'COLLECTION' OR o.status<>'DISPATCHED' THEN RETURN; END IF;
  LOOP
    bytes:=extensions.gen_random_bytes(3);
    n:=get_byte(bytes,0)*65536+get_byte(bytes,1)*256+get_byte(bytes,2);
    EXIT WHEN n<16000000;
  END LOOP;
  INSERT INTO public.buyer_collection_codes(order_id,code)
  VALUES(o.id,lpad((n%1000000)::text,6,'0'))
  ON CONFLICT(order_id) DO NOTHING RETURNING id INTO challenge;
  IF challenge IS NULL OR NOT p_notify THEN RETURN; END IF;
  SELECT * INTO settings FROM public.delivery_code_notification_settings WHERE id;
  IF settings.email_enabled THEN
    SELECT email INTO recipient_email FROM auth.users WHERE id=o.buyer_user_id AND email_confirmed_at IS NOT NULL;
    PERFORM public.enqueue_marketplace_notification('COLLECTION_BUYER_CODE','EMAIL',o.buyer_user_id,recipient_email,
      'Your DairiQ collection code','Collection code will be resolved securely at send time.',
      'collection-code-email-'||challenge,'buyer_collection_code',challenge,o.id,o.supplier_id);
  END IF;
  IF settings.sms_enabled THEN
    SELECT coalesce(
      (SELECT two_factor_phone FROM public.user_2fa_settings WHERE user_id=o.buyer_user_id AND two_factor_phone_verified),
      (SELECT phone FROM auth.users WHERE id=o.buyer_user_id AND phone_confirmed_at IS NOT NULL)) INTO recipient_phone;
    PERFORM public.enqueue_marketplace_notification('COLLECTION_BUYER_CODE','SMS',o.buyer_user_id,recipient_phone,
      NULL,'Collection code will be resolved securely at send time.',
      'collection-code-sms-'||challenge,'buyer_collection_code',challenge,o.id,o.supplier_id);
  END IF;
  IF settings.email_enabled OR settings.sms_enabled THEN
    BEGIN PERFORM public.dispatch_marketplace_notifications();
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Collection code notification deferred to scheduled worker'; END;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.create_buyer_collection_code(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.manage_buyer_collection_code()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.fulfilment_method='COLLECTION' AND NEW.status='DISPATCHED' AND OLD.status IS DISTINCT FROM NEW.status THEN
    PERFORM public.create_buyer_collection_code(NEW.id,true);
  ELSIF OLD.fulfilment_method='COLLECTION' AND (NEW.status<>'DISPATCHED' OR NEW.fulfilment_method<>'COLLECTION') THEN
    UPDATE public.buyer_collection_codes SET code=NULL,revoked_at=now()
    WHERE order_id=OLD.id AND verified_at IS NULL AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.manage_buyer_collection_code() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_manage_buyer_collection_code AFTER UPDATE OF status,fulfilment_method ON public.marketplace_orders FOR EACH ROW EXECUTE FUNCTION public.manage_buyer_collection_code();

-- Do not use the driver status as a shortcut around a collection challenge.
-- An already-delivered historical order can still leave a dispute via the existing admin path.
CREATE FUNCTION public.guard_buyer_collection_completion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.fulfilment_method='COLLECTION' AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status='OUT_FOR_DELIVERY' THEN
      RAISE EXCEPTION 'Self-collection requires a buyer collection code, not driver dispatch' USING ERRCODE='22023';
    END IF;
    IF NEW.status='DELIVERED' AND NOT (OLD.status='DISPUTED' AND OLD.delivered_at IS NOT NULL)
       AND NOT EXISTS(SELECT 1 FROM public.buyer_collection_codes c WHERE c.order_id=NEW.id AND c.verified_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Buyer collection code verification is required' USING ERRCODE='22023';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_buyer_collection_completion() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_buyer_collection_completion BEFORE UPDATE OF status,fulfilment_method ON public.marketplace_orders FOR EACH ROW EXECUTE FUNCTION public.guard_buyer_collection_completion();

CREATE FUNCTION public.get_my_collection_code(p_order_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketplace_orders; token text;
BEGIN
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id AND buyer_user_id=auth.uid() FOR UPDATE;
  IF auth.uid() IS NULL OR NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='42501'; END IF;
  IF o.fulfilment_method<>'COLLECTION' OR o.status<>'DISPATCHED' THEN RETURN NULL; END IF;
  -- For orders already awaiting collection before deployment, create the challenge on first buyer view.
  -- Do not replay historical notifications.
  PERFORM public.create_buyer_collection_code(o.id,false);
  SELECT code INTO token FROM public.buyer_collection_codes WHERE order_id=o.id AND verified_at IS NULL AND revoked_at IS NULL;
  RETURN token;
END $$;
REVOKE ALL ON FUNCTION public.get_my_collection_code(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_my_collection_code(uuid) TO authenticated;

CREATE FUNCTION public.verify_buyer_collection_code(p_order_id uuid,p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketplace_orders; c public.buyer_collection_codes;
  actor uuid:=auth.uid(); supplier uuid:=public.current_supplier_id(); attempts integer;
BEGIN
  IF actor IS NULL OR supplier IS NULL OR NOT public.supplier_is_approved(supplier) THEN
    RAISE EXCEPTION 'Only the approved order supplier may confirm collection' USING ERRCODE='42501';
  END IF;
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id AND supplier_id=supplier FOR UPDATE;
  IF NOT FOUND OR o.fulfilment_method<>'COLLECTION' OR o.buyer_user_id=actor THEN
    RAISE EXCEPTION 'Collection order not found' USING ERRCODE='42501';
  END IF;
  IF o.status='DELIVERED' AND EXISTS(SELECT 1 FROM public.buyer_collection_codes WHERE order_id=o.id AND verified_at IS NOT NULL)
  THEN RETURN jsonb_build_object('ok',true,'status','DELIVERED','already_completed',true); END IF;
  IF o.status<>'DISPATCHED' OR EXISTS(SELECT 1 FROM public.delivery_assignments WHERE order_id=o.id) THEN
    RETURN jsonb_build_object('ok',false,'error','NOT_READY');
  END IF;
  IF o.total_amount>o.wallet_applied_amount AND NOT EXISTS (SELECT 1 FROM public.marketplace_payments p WHERE p.id=o.payment_id AND p.order_id=o.id AND p.buyer_user_id=o.buyer_user_id AND p.supplier_id=o.supplier_id AND p.status='SUCCEEDED' AND p.currency=o.currency AND p.amount+o.wallet_applied_amount>=o.total_amount) THEN
    RETURN jsonb_build_object('ok',false,'error','PAYMENT_NOT_CONFIRMED');
  END IF;
  SELECT * INTO c FROM public.buyer_collection_codes WHERE order_id=o.id FOR UPDATE;
  IF NOT FOUND OR c.code IS NULL OR c.verified_at IS NOT NULL OR c.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok',false,'error','CODE_NOT_READY');
  END IF;
  IF c.locked_until>now() THEN RETURN jsonb_build_object('ok',false,'error','TOO_MANY_ATTEMPTS','retry_at',c.locked_until); END IF;
  IF p_code IS NULL OR p_code !~ '^[0-9]{6}$' OR c.code<>p_code THEN
    attempts:=CASE WHEN c.locked_until IS NULL THEN c.failures+1 ELSE 1 END;
    UPDATE public.buyer_collection_codes SET failures=attempts,locked_until=CASE WHEN attempts>=5 THEN now()+interval '10 minutes' ELSE NULL END WHERE order_id=o.id;
    RETURN jsonb_build_object('ok',false,'error',CASE WHEN attempts>=5 THEN 'TOO_MANY_ATTEMPTS' ELSE 'INVALID_CODE' END,'remaining_attempts',greatest(0,5-attempts));
  END IF;
  UPDATE public.buyer_collection_codes SET verified_at=now(),verified_by=actor,code=NULL,locked_until=NULL,failures=0 WHERE order_id=o.id;
  UPDATE public.marketplace_orders SET status='DELIVERED',delivered_at=now(),buyer_confirmed_at=coalesce(buyer_confirmed_at,now()),updated_at=now() WHERE id=o.id;
  -- The buyer's code constitutes collection evidence. Preserve the pilot's separate
  -- payment verification, funding review, hold and fee rules; no funds are moved here.
  IF EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=o.id AND route='MPESA_TRANSFER' AND payment_state='VERIFIED') THEN
    PERFORM public.record_mpesa_pilot_collection(o.id,o.buyer_user_id);
  END IF;
  PERFORM public.log_marketplace_audit('ORDER_STATUS_CHANGED','marketplace_order',o.id,o.supplier_id,
    jsonb_build_object('status','DISPATCHED'),jsonb_build_object('status','DELIVERED','fulfilment_method','COLLECTION'),'Buyer collection code verified');
  RETURN jsonb_build_object('ok',true,'status','DELIVERED');
END $$;
REVOKE ALL ON FUNCTION public.verify_buyer_collection_code(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.verify_buyer_collection_code(uuid,text) TO authenticated;

CREATE FUNCTION public.resolve_collection_code_notification(p_notification_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT CASE WHEN n.language='sw' THEN
    'DairiQ: Oda '||o.order_number||' iko tayari kuchukuliwa. Nambari yako ni '||c.code||'. Mpe msambazaji baada ya kupokea bidhaa.'
  ELSE 'DairiQ: Order '||o.order_number||' is ready for collection. Your collection code is '||c.code||'. Share it with the supplier only after receiving your goods.' END
  FROM public.marketplace_notifications n
  JOIN public.buyer_collection_codes c ON c.id=n.entity_id
  JOIN public.marketplace_orders o ON o.id=c.order_id AND n.order_id=o.id AND n.recipient_user_id=o.buyer_user_id
  JOIN auth.users u ON u.id=o.buyer_user_id
  JOIN public.delivery_code_notification_settings s ON s.id
  WHERE n.id=p_notification_id AND n.event_type='COLLECTION_BUYER_CODE' AND n.status='PENDING'
    AND o.fulfilment_method='COLLECTION' AND o.status='DISPATCHED' AND c.code IS NOT NULL
    AND c.verified_at IS NULL AND c.revoked_at IS NULL
    AND ((n.channel='EMAIL' AND s.email_enabled AND u.email_confirmed_at IS NOT NULL AND n.recipient_address=u.email)
    OR (n.channel='SMS' AND s.sms_enabled AND n.recipient_address=coalesce(
      (SELECT two_factor_phone FROM public.user_2fa_settings WHERE user_id=o.buyer_user_id AND two_factor_phone_verified),
      CASE WHEN u.phone_confirmed_at IS NOT NULL THEN u.phone END)))
$$;
REVOKE ALL ON FUNCTION public.resolve_collection_code_notification(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_collection_code_notification(uuid) TO service_role;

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

-- The collection-code event owns the readiness notice; never say a collection was dispatched.
IF NEW.fulfilment_method='COLLECTION' AND NEW.status='DISPATCHED' THEN RETURN NEW; END IF;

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
v_body_en := 'Your order ' || NEW.order_number || CASE WHEN NEW.fulfilment_method='COLLECTION' THEN ' has been collected.' ELSE ' has been delivered.' END;
v_body_sw := 'Oda yako ' || NEW.order_number || CASE WHEN NEW.fulfilment_method='COLLECTION' THEN ' imechukuliwa.' ELSE ' imewasilishwa.' END;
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
$function$
;
