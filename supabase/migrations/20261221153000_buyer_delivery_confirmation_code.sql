-- Delivery confirmation is always a one-time buyer code, independent of the legacy proof setting.
CREATE TABLE public.delivery_code_notification_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  email_enabled boolean NOT NULL DEFAULT false,
  sms_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.delivery_code_notification_settings (id) VALUES (true);
ALTER TABLE public.delivery_code_notification_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_code_notification_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE (email_enabled, sms_enabled) ON public.delivery_code_notification_settings TO authenticated;
CREATE FUNCTION public.touch_delivery_code_notification_settings()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $$
BEGIN NEW.updated_at:=now(); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.touch_delivery_code_notification_settings() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_touch_delivery_code_settings BEFORE UPDATE ON public.delivery_code_notification_settings
FOR EACH ROW EXECUTE FUNCTION public.touch_delivery_code_notification_settings();
CREATE POLICY delivery_code_settings_read ON public.delivery_code_notification_settings
  FOR SELECT TO authenticated USING (public.is_super_admin());
CREATE POLICY delivery_code_settings_update ON public.delivery_code_notification_settings
  FOR UPDATE TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- No client (including drivers, suppliers and administrators) can read the challenge table.
-- The buyer-only RPC exposes the code solely while the assignment is at the buyer.
CREATE TABLE public.delivery_confirmation_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL UNIQUE REFERENCES public.delivery_assignments(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.delivery_drivers(id) ON DELETE CASCADE,
  code text CHECK (code ~ '^[0-9]{6}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  failures integer NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND 5),
  locked_until timestamptz,
  CHECK ((verified_at IS NULL AND code IS NOT NULL) OR (verified_at IS NOT NULL AND code IS NULL))
);
ALTER TABLE public.delivery_confirmation_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_confirmation_codes FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.create_buyer_delivery_code(p_assignment_id uuid, p_notify boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  a public.delivery_assignments;
  o public.marketplace_orders;
  settings public.delivery_code_notification_settings;
  challenge_id uuid;
  bytes bytea;
  n integer;
  v_phone text;
  v_email text;
BEGIN
  SELECT * INTO a FROM public.delivery_assignments WHERE id=p_assignment_id;
  IF NOT FOUND OR a.status<>'ARRIVED' OR a.journey_stage<>'AT_BUYER' THEN RETURN; END IF;
  SELECT * INTO o FROM public.marketplace_orders WHERE id=a.order_id;
  IF NOT FOUND OR o.status<>'OUT_FOR_DELIVERY' THEN RETURN; END IF;
  -- Rejection sampling over 24 random bits avoids modulo bias.
  LOOP
    bytes:=extensions.gen_random_bytes(3);
    n:=get_byte(bytes,0)*65536+get_byte(bytes,1)*256+get_byte(bytes,2);
    EXIT WHEN n<16000000;
  END LOOP;
  INSERT INTO public.delivery_confirmation_codes(assignment_id,driver_id,code)
  VALUES(a.id,a.driver_id,lpad((n%1000000)::text,6,'0'))
  ON CONFLICT (assignment_id) DO NOTHING RETURNING id INTO challenge_id;
  IF challenge_id IS NULL OR NOT p_notify THEN RETURN; END IF;
  SELECT * INTO settings FROM public.delivery_code_notification_settings WHERE id;
  IF settings.email_enabled THEN
    SELECT u.email INTO v_email FROM auth.users u WHERE u.id=o.buyer_user_id;
    PERFORM public.enqueue_marketplace_notification('DELIVERY_BUYER_CODE','EMAIL',o.buyer_user_id,v_email,
      'Your DairiQ delivery code','Delivery code will be resolved securely at send time.',
      'delivery-code-email-'||challenge_id,'delivery_confirmation_code',challenge_id,o.id,o.supplier_id);
  END IF;
  IF settings.sms_enabled THEN
    -- Use the buyer's verified account phone, then their explicit delivery contact and confirmed account phone.
    SELECT COALESCE(
      (SELECT two_factor_phone FROM public.user_2fa_settings WHERE user_id=o.buyer_user_id AND two_factor_phone_verified),
      NULLIF(o.delivery_contact_phone,''),
      (SELECT u.phone FROM auth.users u WHERE u.id=o.buyer_user_id AND u.phone_confirmed_at IS NOT NULL)) INTO v_phone;
    PERFORM public.enqueue_marketplace_notification('DELIVERY_BUYER_CODE','SMS',o.buyer_user_id,v_phone,
      NULL,'Delivery code will be resolved securely at send time.',
      'delivery-code-sms-'||challenge_id,'delivery_confirmation_code',challenge_id,o.id,o.supplier_id);
  END IF;
  -- Request delivery immediately using the existing authenticated pg_net worker.
  -- The scheduled worker remains the fallback if the dispatch fails or is superseded.
  IF settings.email_enabled OR settings.sms_enabled THEN
    BEGIN
      PERFORM public.dispatch_marketplace_notifications();
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Delivery code notification dispatch deferred to scheduled worker';
    END;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.create_buyer_delivery_code(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

-- Protect the status transition itself, including older clients and other RPCs.
CREATE FUNCTION public.guard_buyer_code_completion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF NEW.status='COMPLETED' OR NEW.journey_stage='COMPLETED' THEN
    IF TG_OP='INSERT' THEN
      RAISE EXCEPTION 'Buyer delivery code verification is required' USING ERRCODE='22023';
    END IF;
    IF (OLD.status<>'COMPLETED' OR OLD.journey_stage<>'COMPLETED')
       AND NOT EXISTS (SELECT 1 FROM public.delivery_confirmation_codes c
         WHERE c.assignment_id=NEW.id AND c.driver_id=NEW.driver_id AND c.verified_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Buyer delivery code verification is required' USING ERRCODE='22023';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_buyer_code_completion() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_guard_buyer_code_completion BEFORE INSERT OR UPDATE OF status,journey_stage
ON public.delivery_assignments FOR EACH ROW EXECUTE FUNCTION public.guard_buyer_code_completion();

CREATE FUNCTION public.manage_buyer_delivery_code()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF NEW.status='ARRIVED' AND NEW.journey_stage='AT_BUYER' THEN
    IF OLD.driver_id IS DISTINCT FROM NEW.driver_id OR OLD.order_id IS DISTINCT FROM NEW.order_id THEN
      DELETE FROM public.delivery_confirmation_codes WHERE assignment_id=NEW.id;
    END IF;
    IF OLD.journey_stage='TO_BUYER' THEN
      PERFORM public.create_buyer_delivery_code(NEW.id,true);
    END IF;
  ELSIF NEW.status<>'COMPLETED' THEN
    DELETE FROM public.delivery_confirmation_codes WHERE assignment_id=NEW.id AND verified_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.manage_buyer_delivery_code() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_manage_buyer_delivery_code AFTER UPDATE OF status,journey_stage,driver_id,order_id
ON public.delivery_assignments FOR EACH ROW EXECUTE FUNCTION public.manage_buyer_delivery_code();

-- Retire the old proof submission on the backend; retain historical proof records.
REVOKE ALL ON FUNCTION public.submit_delivery_proof(uuid,text,text,text,text,text,text,text,double precision,double precision)
FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.get_my_active_delivery_codes()
RETURNS TABLE (assignment_id uuid, order_id uuid, order_number text, code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT a.id,o.id,o.order_number,c.code
  FROM public.delivery_confirmation_codes c
  JOIN public.delivery_assignments a ON a.id=c.assignment_id AND a.driver_id=c.driver_id
  JOIN public.marketplace_orders o ON o.id=a.order_id
  WHERE o.buyer_user_id=auth.uid() AND auth.uid() IS NOT NULL
    AND a.status='ARRIVED' AND a.journey_stage='AT_BUYER' AND o.status='OUT_FOR_DELIVERY'
    AND c.verified_at IS NULL
  ORDER BY c.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.get_my_active_delivery_codes() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_my_active_delivery_codes() TO authenticated;

-- Service-only resolution: notifications never store the actual code in the admin-visible queue.
-- Recheck the channel switch, the current buyer and active status immediately before sending.
CREATE FUNCTION public.resolve_delivery_code_notification(p_notification_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT CASE WHEN n.language='sw' THEN
    'DairiQ: Dereva amefika kwa oda '||o.order_number||'. Nambari yako ya kuthibitisha ni '||c.code||'. Mpe dereva nambari hii baada ya kupokea bidhaa.'
  ELSE
    'DairiQ: Your driver has arrived for order '||o.order_number||'. Your delivery confirmation code is '||c.code||'. Share it only after receiving your goods.'
  END
  FROM public.marketplace_notifications n
  JOIN public.delivery_confirmation_codes c ON c.id=n.entity_id
  JOIN public.delivery_assignments a ON a.id=c.assignment_id AND a.driver_id=c.driver_id
  JOIN public.marketplace_orders o ON o.id=a.order_id AND o.id=n.order_id AND o.buyer_user_id=n.recipient_user_id
  JOIN public.delivery_code_notification_settings s ON s.id
  WHERE n.id=p_notification_id AND n.event_type='DELIVERY_BUYER_CODE'
    AND n.status='PENDING' AND c.verified_at IS NULL
    AND a.status='ARRIVED' AND a.journey_stage='AT_BUYER' AND o.status='OUT_FOR_DELIVERY'
    AND ((n.channel='EMAIL' AND s.email_enabled) OR (n.channel='SMS' AND s.sms_enabled))
$$;
REVOKE ALL ON FUNCTION public.resolve_delivery_code_notification(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_delivery_code_notification(uuid) TO service_role;

-- Keep the canonical order transition and all of its existing audit/status handling.
-- Previously the transition refused driver completion even after updating the assignment.
CREATE OR REPLACE FUNCTION public.transition_order_status(p_order_id uuid, p_new_status text, p_reason text DEFAULT NULL::text)
RETURNS public.marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.marketplace_orders;
  v_is_buyer boolean;
  v_is_supplier boolean;
  v_is_admin boolean;
  v_is_assigned_driver boolean;
  v_is_code_verified_driver boolean;
BEGIN
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_buyer := v_order.buyer_user_id = auth.uid();
  v_is_supplier := v_order.supplier_id = public.current_supplier_id();
  v_is_admin := public.is_platform_admin();
  v_is_assigned_driver := v_order.fulfilment_method = 'DELIVERY' AND EXISTS (
    SELECT 1 FROM public.delivery_assignments da
    WHERE da.order_id = p_order_id
      AND da.driver_id = public.current_driver_id()
      AND da.status = 'IN_TRANSIT'
      AND da.journey_stage = 'TO_BUYER'
  );

  -- A driver may complete only the order attached to their already-verified assignment.
  -- This exception grants no access to any other order or financial status.
  v_is_code_verified_driver := p_new_status='DELIVERED' AND v_order.status='OUT_FOR_DELIVERY'
    AND v_order.fulfilment_method='DELIVERY' AND EXISTS (
      SELECT 1 FROM public.delivery_assignments da
      JOIN public.delivery_confirmation_codes c ON c.assignment_id=da.id AND c.driver_id=da.driver_id
      WHERE da.order_id=p_order_id AND da.driver_id=public.current_driver_id()
        AND da.status='COMPLETED' AND da.journey_stage='COMPLETED' AND c.verified_at IS NOT NULL
    );

  IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin OR v_is_assigned_driver OR v_is_code_verified_driver) THEN
    RAISE EXCEPTION 'You do not have access to this order' USING ERRCODE = '42501';
  END IF;

  IF v_order.status = 'PENDING_PAYMENT' AND p_new_status = 'PAID' THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only the payment system may mark an order paid' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PENDING_PAYMENT' AND p_new_status = 'CANCELLED' THEN
    IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PAID' AND p_new_status IN ('ACCEPTED', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may accept or cancel a paid order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'ACCEPTED' AND p_new_status IN ('PREPARING', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PREPARING' AND p_new_status IN ('DISPATCHED', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'DISPATCHED' AND p_new_status = 'OUT_FOR_DELIVERY' THEN
    IF NOT (v_is_supplier OR v_is_admin OR v_is_assigned_driver) THEN
      RAISE EXCEPTION 'Only the supplier or the assigned driver may dispatch this order after collection' USING ERRCODE = '42501';
    END IF;
  ELSIF v_order.status = 'DISPATCHED' AND p_new_status IN ('CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'OUT_FOR_DELIVERY' AND p_new_status IN ('DELIVERED', 'REFUND_PENDING', 'DISPUTED') THEN
    IF v_is_assigned_driver THEN
      RAISE EXCEPTION 'Drivers cannot change financial, refund or dispute statuses' USING ERRCODE = '42501';
    END IF;
    IF p_new_status = 'DELIVERED' AND NOT (v_is_supplier OR v_is_admin OR v_is_code_verified_driver) THEN
      RAISE EXCEPTION 'Only the supplier, administrator or code-verified driver may confirm delivery' USING ERRCODE = '42501';
    END IF;
  ELSIF v_order.status = 'DELIVERED' AND p_new_status IN ('REFUND_PENDING', 'DISPUTED') THEN
    IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'REFUND_PENDING' AND p_new_status IN ('REFUNDED', 'DISPUTED') THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only an administrator may complete a refund' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'DISPUTED' AND p_new_status IN ('REFUND_PENDING', 'DELIVERED', 'CANCELLED') THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only an administrator may resolve a dispute' USING ERRCODE = '42501'; END IF;
  ELSE
    RAISE EXCEPTION 'Illegal order transition from % to %', v_order.status, p_new_status USING ERRCODE = '22023';
  END IF;

  IF p_new_status = 'DISPUTED' AND v_is_buyer AND NOT v_is_admin
    AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'Tell us what went wrong so we can look into it' USING ERRCODE = '22023';
  END IF;

  UPDATE public.marketplace_orders SET
    status = p_new_status,
    accepted_at = CASE WHEN p_new_status = 'ACCEPTED' THEN now() ELSE accepted_at END,
    dispatched_at = CASE WHEN p_new_status = 'DISPATCHED' THEN now() ELSE dispatched_at END,
    delivered_at = CASE WHEN p_new_status = 'DELIVERED' THEN now() ELSE delivered_at END,
    cancelled_at = CASE WHEN p_new_status = 'CANCELLED' THEN now() ELSE cancelled_at END,
    cancellation_reason = CASE WHEN p_new_status = 'CANCELLED' THEN p_reason ELSE cancellation_reason END,
    dispute_reason = CASE WHEN p_new_status = 'DISPUTED' THEN p_reason ELSE dispute_reason END,
    disputed_at = CASE WHEN p_new_status = 'DISPUTED' THEN now() ELSE disputed_at END,
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  IF p_new_status = 'CANCELLED' THEN
    PERFORM public.release_order_stock(p_order_id);
  END IF;

  PERFORM public.log_marketplace_audit(
    'ORDER_STATUS_CHANGED', 'marketplace_order', p_order_id, v_order.supplier_id,
    jsonb_build_object('status', NULL),
    jsonb_build_object('status', p_new_status),
    p_reason
  );

  RETURN v_order;
END;
$function$;

-- A driver-assigned handover must not be bypassed by a supplier-side status change.
-- Collection orders and administrative dispute resolution keep their existing paths.
CREATE FUNCTION public.guard_driver_order_delivery_code()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF OLD.status='OUT_FOR_DELIVERY' AND NEW.status='DELIVERED' AND OLD.fulfilment_method='DELIVERY'
     AND EXISTS(SELECT 1 FROM public.delivery_assignments WHERE order_id=OLD.id AND status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
     AND NOT EXISTS(SELECT 1 FROM public.delivery_assignments a JOIN public.delivery_confirmation_codes c
       ON c.assignment_id=a.id AND c.driver_id=a.driver_id
       WHERE a.order_id=OLD.id AND a.status='COMPLETED' AND c.verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Driver-assigned delivery requires buyer code verification' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_driver_order_delivery_code() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_guard_driver_order_delivery_code BEFORE UPDATE OF status ON public.marketplace_orders
FOR EACH ROW EXECUTE FUNCTION public.guard_driver_order_delivery_code();

-- A successful challenge and the existing completion/earnings transition are atomic.
CREATE FUNCTION public.verify_buyer_delivery_code(p_assignment_id uuid,p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  driver uuid:=public.current_driver_id();
  a public.delivery_assignments;
  c public.delivery_confirmation_codes;
  attempt_count integer;
  completed public.delivery_assignments;
BEGIN
  IF driver IS NULL OR NOT EXISTS (SELECT 1 FROM public.delivery_drivers d WHERE d.id=driver AND d.is_active AND d.verification_status='VERIFIED') THEN
    RAISE EXCEPTION 'Only the verified assigned driver may confirm delivery' USING ERRCODE='42501';
  END IF;
  SELECT * INTO a FROM public.delivery_assignments WHERE id=p_assignment_id AND driver_id=driver FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found' USING ERRCODE='42501'; END IF;
  IF a.status='COMPLETED' AND EXISTS (SELECT 1 FROM public.delivery_confirmation_codes WHERE assignment_id=a.id AND verified_at IS NOT NULL AND driver_id=driver) THEN
    RETURN jsonb_build_object('ok',true,'status',a.status,'journey_stage',a.journey_stage);
  END IF;
  IF a.status<>'ARRIVED' OR a.journey_stage<>'AT_BUYER' OR NOT EXISTS
    (SELECT 1 FROM public.marketplace_orders WHERE id=a.order_id AND status='OUT_FOR_DELIVERY') THEN
    RAISE EXCEPTION 'Delivery is not awaiting buyer confirmation' USING ERRCODE='22023';
  END IF;
  SELECT * INTO c FROM public.delivery_confirmation_codes WHERE assignment_id=a.id AND driver_id=driver FOR UPDATE;
  IF NOT FOUND OR c.verified_at IS NOT NULL THEN RAISE EXCEPTION 'No active delivery code' USING ERRCODE='22023'; END IF;
  IF c.locked_until>now() THEN
    RETURN jsonb_build_object('ok',false,'error','TOO_MANY_ATTEMPTS','retry_at',c.locked_until);
  END IF;
  IF p_code IS NULL OR p_code !~ '^[0-9]{6}$' OR c.code<>p_code THEN
    attempt_count:=CASE WHEN c.locked_until IS NULL THEN c.failures+1 ELSE 1 END;
    UPDATE public.delivery_confirmation_codes SET failures=attempt_count,
      locked_until=CASE WHEN attempt_count>=5 THEN now()+interval '10 minutes' ELSE NULL END WHERE id=c.id;
    RETURN jsonb_build_object('ok',false,'error',CASE WHEN attempt_count>=5 THEN 'TOO_MANY_ATTEMPTS' ELSE 'INVALID_CODE' END,
      'remaining_attempts',greatest(0,5-attempt_count));
  END IF;
  UPDATE public.delivery_confirmation_codes SET verified_at=now(),code=NULL,failures=0,locked_until=NULL WHERE id=c.id;
  INSERT INTO public.delivery_proof(assignment_id,order_id,driver_id,proof_type,notes)
    VALUES(a.id,a.order_id,driver,'OTP','Buyer delivery code verified')
    ON CONFLICT (assignment_id) DO UPDATE SET proof_type='OTP',recipient_name=NULL,recipient_relationship=NULL,
      recipient_phone=NULL,signature_path=NULL,photo_path=NULL,otp_code_hash=NULL,notes='Buyer delivery code verified',
      latitude=NULL,longitude=NULL,captured_at=now();
  completed:=public.driver_respond_to_assignment(a.id,'COMPLETE',NULL);
  RETURN jsonb_build_object('ok',true,'status',completed.status,'journey_stage',completed.journey_stage);
END $$;
REVOKE ALL ON FUNCTION public.verify_buyer_delivery_code(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.verify_buyer_delivery_code(uuid,text) TO authenticated;

-- Only currently active arrivals need a challenge on rollout. Do not resend historical messages.
SELECT public.create_buyer_delivery_code(id,false) FROM public.delivery_assignments
WHERE status='ARRIVED' AND journey_stage='AT_BUYER';
