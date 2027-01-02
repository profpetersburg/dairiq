-- A livestock order reserves whole animals without debiting funds.
ALTER TABLE public.marketplace_orders
  ADD COLUMN livestock_reserved_until timestamptz,
  ADD COLUMN livestock_arrival_at timestamptz,
  ADD COLUMN livestock_inspected_at timestamptz;
CREATE UNIQUE INDEX marketplace_one_livestock_reservation_per_supplier
  ON public.marketplace_orders (buyer_user_id,supplier_id)
  WHERE status='PENDING_PAYMENT' AND livestock_reserved_until IS NOT NULL;
CREATE INDEX marketplace_livestock_expiry_idx ON public.marketplace_orders(livestock_reserved_until)
  WHERE status='PENDING_PAYMENT' AND livestock_reserved_until IS NOT NULL;

-- The existing order creation transaction still locks and reserves stock.
CREATE FUNCTION marketplace_livestock_private.begin_reservation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.marketplace_orders SET livestock_reserved_until=now()+interval '24 hours'
    WHERE id=NEW.order_id AND status='PENDING_PAYMENT' AND livestock_reserved_until IS NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION marketplace_livestock_private.begin_reservation() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER livestock_reserve_on_item_insert AFTER INSERT ON public.marketplace_order_items
FOR EACH ROW WHEN (NEW.unit='head') EXECUTE FUNCTION marketplace_livestock_private.begin_reservation();

CREATE FUNCTION marketplace_livestock_private.record_inspection(p_order_id uuid,p_arrival boolean)
RETURNS public.marketplace_orders LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketplace_orders;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR o.livestock_reserved_until IS NULL OR
     (p_arrival AND (o.supplier_id IS DISTINCT FROM public.current_supplier_id() OR NOT public.supplier_is_approved(o.supplier_id))) OR
     (NOT p_arrival AND o.buyer_user_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Reservation unavailable' USING ERRCODE='42501';
  END IF;
  IF o.status<>'PENDING_PAYMENT' OR o.fulfilment_method<>'COLLECTION' OR o.livestock_reserved_until<=now()
    OR o.currency<>'KES' OR o.total_amount<=0 THEN
    RAISE EXCEPTION 'Reservation expired or unavailable' USING ERRCODE='22023';
  END IF;
  IF p_arrival THEN
    UPDATE public.marketplace_orders SET livestock_arrival_at=COALESCE(livestock_arrival_at,now()),updated_at=now()
      WHERE id=o.id RETURNING * INTO o;
  ELSE
    IF o.livestock_arrival_at IS NULL THEN RAISE EXCEPTION 'Supplier must confirm your arrival first' USING ERRCODE='22023'; END IF;
    UPDATE public.marketplace_orders SET livestock_inspected_at=COALESCE(livestock_inspected_at,now()),updated_at=now()
      WHERE id=o.id RETURNING * INTO o;
  END IF;
  RETURN o;
END $$;
REVOKE ALL ON FUNCTION marketplace_livestock_private.record_inspection(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA marketplace_livestock_private TO authenticated;
GRANT EXECUTE ON FUNCTION marketplace_livestock_private.record_inspection(uuid,boolean) TO authenticated;
CREATE FUNCTION public.confirm_livestock_arrival(p_order_id uuid)
RETURNS public.marketplace_orders LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT marketplace_livestock_private.record_inspection(p_order_id,true);
$$;
CREATE FUNCTION public.confirm_livestock_inspection(p_order_id uuid)
RETURNS public.marketplace_orders LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT marketplace_livestock_private.record_inspection(p_order_id,false);
$$;
REVOKE ALL ON FUNCTION public.confirm_livestock_arrival(uuid),public.confirm_livestock_inspection(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_livestock_arrival(uuid),public.confirm_livestock_inspection(uuid) TO authenticated;

-- Every payment entry point, including the existing split payout RPCs, must
-- reserve the payment row before invoking a provider. Lock the order to
-- serialize cancellation, expiration, and payment start.
CREATE FUNCTION marketplace_livestock_private.guard_payment_start()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketplace_orders;
BEGIN
  SELECT * INTO o FROM public.marketplace_orders WHERE id=NEW.order_id AND livestock_reserved_until IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF NEW.provider IS DISTINCT FROM 'paystack' OR NEW.method='WALLET' OR
     NEW.status NOT IN ('PENDING','PROCESSING') OR o.status<>'PENDING_PAYMENT' OR
     o.livestock_reserved_until<=now() OR o.livestock_arrival_at IS NULL OR o.livestock_inspected_at IS NULL OR
     o.fulfilment_method<>'COLLECTION' OR o.currency<>'KES' OR o.total_amount<=0 OR
     NEW.amount IS DISTINCT FROM o.total_amount OR NEW.currency IS DISTINCT FROM o.currency OR
     NEW.buyer_user_id IS DISTINCT FROM o.buyer_user_id OR NEW.supplier_id IS DISTINCT FROM o.supplier_id OR
     COALESCE(o.wallet_applied_amount,0)<>0 THEN
    RAISE EXCEPTION 'Livestock payment requires confirmed inspection and hosted Paystack checkout' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM public.marketplace_payments WHERE order_id=o.id AND status IN ('PENDING','PROCESSING','SUCCEEDED')) THEN
    RAISE EXCEPTION 'An existing livestock payment must be reconciled first' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION marketplace_livestock_private.guard_payment_start() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER livestock_guard_payment_start BEFORE INSERT ON public.marketplace_payments
FOR EACH ROW EXECUTE FUNCTION marketplace_livestock_private.guard_payment_start();

CREATE FUNCTION marketplace_livestock_private.guard_order_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF OLD.livestock_reserved_until IS NULL THEN RETURN NEW; END IF;
  IF COALESCE(NEW.wallet_applied_amount,0)<>0 THEN
    RAISE EXCEPTION 'Livestock orders cannot use wallet credit' USING ERRCODE='22023';
  END IF;
  IF OLD.status='PENDING_PAYMENT' AND NEW.status='PAID' THEN
    IF OLD.livestock_arrival_at IS NULL OR OLD.livestock_inspected_at IS NULL OR NOT EXISTS(
      SELECT 1 FROM public.marketplace_payments p
      WHERE p.id=NEW.payment_id AND p.order_id=NEW.id AND p.provider='paystack'
        AND p.status='SUCCEEDED' AND p.verified_at IS NOT NULL AND p.amount=NEW.total_amount
    ) THEN RAISE EXCEPTION 'Verified Paystack payment is required' USING ERRCODE='22023'; END IF;
  END IF;
  IF OLD.status='PENDING_PAYMENT' AND NEW.status='CANCELLED' AND EXISTS(
    SELECT 1 FROM public.marketplace_payments p WHERE p.order_id=NEW.id AND p.status IN ('PENDING','PROCESSING','SUCCEEDED')
  ) THEN RAISE EXCEPTION 'Check the existing payment before cancelling' USING ERRCODE='22023'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION marketplace_livestock_private.guard_order_payment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER livestock_guard_order_payment BEFORE UPDATE OF status,wallet_applied_amount ON public.marketplace_orders
FOR EACH ROW EXECUTE FUNCTION marketplace_livestock_private.guard_order_payment();

CREATE OR REPLACE FUNCTION public.marketplace_order_requires_paystack(p_order_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
DECLARE o public.marketplace_orders;
BEGIN
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id AND buyer_user_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING ERRCODE='42501'; END IF;
  RETURN o.livestock_reserved_until IS NOT NULL OR EXISTS(SELECT 1 FROM public.marketplace_paystack_split_ledger WHERE order_id=o.id)
    OR (o.fulfilment_method='COLLECTION' AND o.currency='KES' AND coalesce(o.wallet_applied_amount,0)=0
      AND public.marketplace_mpesa_checkout_required(o.supplier_id));
END $$;

-- Use the existing controlled transitions and collection code, not a manual paid flag.
CREATE FUNCTION marketplace_livestock_private.prepare_handover(p_order_id uuid)
RETURNS public.marketplace_orders LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketplace_orders;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO o FROM public.marketplace_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR o.livestock_reserved_until IS NULL OR o.supplier_id IS DISTINCT FROM public.current_supplier_id()
    OR NOT public.supplier_is_approved(o.supplier_id) THEN RAISE EXCEPTION 'Reservation unavailable' USING ERRCODE='42501'; END IF;
  IF o.status NOT IN ('PAID','ACCEPTED','PREPARING','DISPATCHED') OR o.livestock_inspected_at IS NULL OR NOT EXISTS(
    SELECT 1 FROM public.marketplace_payments WHERE order_id=o.id AND status='SUCCEEDED' AND provider='paystack' AND verified_at IS NOT NULL
  ) THEN RAISE EXCEPTION 'Wait for verified Paystack payment' USING ERRCODE='22023'; END IF;
  IF o.status='PAID' THEN o:=public.transition_order_status(o.id,'ACCEPTED',NULL); END IF;
  IF o.status='ACCEPTED' THEN o:=public.transition_order_status(o.id,'PREPARING',NULL); END IF;
  IF o.status='PREPARING' THEN o:=public.transition_order_status(o.id,'DISPATCHED',NULL); END IF;
  RETURN o;
END $$;
REVOKE ALL ON FUNCTION marketplace_livestock_private.prepare_handover(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION marketplace_livestock_private.prepare_handover(uuid) TO authenticated;
CREATE FUNCTION public.prepare_livestock_handover(p_order_id uuid)
RETURNS public.marketplace_orders LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT marketplace_livestock_private.prepare_handover(p_order_id);
$$;
REVOKE ALL ON FUNCTION public.prepare_livestock_handover(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_livestock_handover(uuid) TO authenticated;

-- Unpaid reservations expire; do not auto-cancel any order with a payment
-- attempt. Provider reconciliation, including late success, stays intact.
CREATE FUNCTION marketplace_livestock_private.expire_reservations()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketplace_orders; n integer:=0;
BEGIN
  FOR o IN SELECT * FROM public.marketplace_orders
    WHERE status='PENDING_PAYMENT' AND livestock_reserved_until<=now()
      AND NOT EXISTS(SELECT 1 FROM public.marketplace_payments p WHERE p.order_id=marketplace_orders.id)
    ORDER BY livestock_reserved_until LIMIT 100 FOR UPDATE SKIP LOCKED
  LOOP
    IF EXISTS(SELECT 1 FROM public.marketplace_payments WHERE order_id=o.id) THEN CONTINUE; END IF;
    UPDATE public.marketplace_orders SET status='CANCELLED',cancelled_at=now(),updated_at=now(),
      cancellation_reason='Unpaid livestock reservation expired after 24 hours' WHERE id=o.id;
    PERFORM public.release_order_stock(o.id);
    n:=n+1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION marketplace_livestock_private.expire_reservations() FROM PUBLIC,anon,authenticated;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
    PERFORM cron.schedule('marketplace-expire-livestock-reservations','*/30 * * * *',
       'SELECT marketplace_livestock_private.expire_reservations()');
  END IF;
END $$;

-- Collection code proves handover. Consume the reservation exactly once;
-- normal (non-livestock) order inventory behaviour is unchanged.
CREATE FUNCTION marketplace_livestock_private.fulfil_reserved_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE line record; product public.supplier_products;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.buyer_collection_codes WHERE order_id=NEW.id AND verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Collection code must be verified' USING ERRCODE='22023';
  END IF;
  FOR line IN SELECT product_id,sum(quantity) AS quantity FROM public.marketplace_order_items
    WHERE order_id=NEW.id GROUP BY product_id ORDER BY product_id
  LOOP
    IF EXISTS(SELECT 1 FROM public.supplier_inventory_movements
      WHERE product_id=line.product_id AND movement_type='SALE_FULFIL' AND reference_type='marketplace_order' AND reference_id=NEW.id) THEN CONTINUE; END IF;
    SELECT * INTO product FROM public.supplier_products WHERE id=line.product_id FOR UPDATE;
    IF NOT FOUND OR product.stock_reserved<line.quantity OR product.stock_on_hand<line.quantity THEN
      RAISE EXCEPTION 'Reserved stock needs reconciliation before handover' USING ERRCODE='22023';
    END IF;
    UPDATE public.supplier_products SET stock_on_hand=stock_on_hand-line.quantity,
      stock_reserved=stock_reserved-line.quantity,updated_at=now() WHERE id=product.id;
    INSERT INTO public.supplier_inventory_movements(product_id,supplier_id,movement_type,quantity,quantity_before,quantity_after,reference_type,reference_id,created_by)
    VALUES(product.id,product.supplier_id,'SALE_FULFIL',line.quantity,product.stock_on_hand,product.stock_on_hand-line.quantity,'marketplace_order',NEW.id,auth.uid());
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION marketplace_livestock_private.fulfil_reserved_stock() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER livestock_fulfil_reserved_stock AFTER UPDATE OF status ON public.marketplace_orders
FOR EACH ROW WHEN (NEW.livestock_reserved_until IS NOT NULL AND OLD.status<>'DELIVERED' AND NEW.status='DELIVERED')
EXECUTE FUNCTION marketplace_livestock_private.fulfil_reserved_stock();

CREATE OR REPLACE FUNCTION public.release_order_stock(p_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
v_item record;
v_before numeric;
BEGIN
-- Never release an already fulfilled or previously released livestock reservation.
IF EXISTS(SELECT 1 FROM public.marketplace_orders WHERE id=p_order_id AND livestock_reserved_until IS NOT NULL)
  AND EXISTS(SELECT 1 FROM public.supplier_inventory_movements WHERE reference_type='marketplace_order' AND reference_id=p_order_id AND movement_type IN ('SALE_FULFIL','SALE_RELEASE'))
THEN RETURN; END IF;
FOR v_item IN SELECT * FROM marketplace_order_items WHERE order_id = p_order_id
LOOP
SELECT stock_on_hand - stock_reserved INTO v_before
FROM supplier_products WHERE id = v_item.product_id FOR UPDATE;

UPDATE supplier_products
SET stock_reserved = GREATEST(stock_reserved - v_item.quantity, 0), updated_at = now()
WHERE id = v_item.product_id;

INSERT INTO supplier_inventory_movements (
product_id, supplier_id, movement_type, quantity,
quantity_before, quantity_after, reference_type, reference_id, created_by
) VALUES (
v_item.product_id, v_item.supplier_id, 'SALE_RELEASE', v_item.quantity,
v_before, v_before + v_item.quantity, 'marketplace_order', p_order_id, auth.uid()
);
END LOOP;
END;
$function$
;
