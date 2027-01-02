-- Independent pre-purchase conversations; no order, stock reservation or payment is created.
CREATE TABLE public.marketplace_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.supplier_products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  supplier_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_seq integer NOT NULL DEFAULT 0,
  last_message_preview text NOT NULL DEFAULT '',
  last_sender_role text CHECK (last_sender_role IN ('BUYER','SUPPLIER')),
  buyer_read_seq integer NOT NULL DEFAULT 0,
  supplier_read_seq integer NOT NULL DEFAULT 0,
  buyer_unread_count integer NOT NULL DEFAULT 0 CHECK (buyer_unread_count>=0),
  supplier_unread_count integer NOT NULL DEFAULT 0 CHECK (supplier_unread_count>=0)
);
CREATE UNIQUE INDEX marketplace_enquiries_product_buyer_unique ON public.marketplace_enquiries(buyer_user_id,product_id) WHERE product_id IS NOT NULL;
CREATE INDEX marketplace_enquiries_buyer_recent ON public.marketplace_enquiries(buyer_user_id,last_message_at DESC,id);
CREATE INDEX marketplace_enquiries_supplier_recent ON public.marketplace_enquiries(supplier_id,last_message_at DESC,id);

CREATE TABLE public.marketplace_enquiry_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id uuid NOT NULL REFERENCES public.marketplace_enquiries(id) ON DELETE CASCADE,
  seq integer NOT NULL CHECK(seq>0),
  sender_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK(sender_role IN ('BUYER','SUPPLIER')),
  client_message_id uuid NOT NULL,
  body text NOT NULL CHECK(char_length(body) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(enquiry_id,seq),
  UNIQUE(sender_user_id,client_message_id)
);
CREATE INDEX marketplace_enquiry_messages_sender_recent ON public.marketplace_enquiry_messages(sender_user_id,created_at DESC);

ALTER TABLE public.marketplace_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_enquiry_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_enquiries,public.marketplace_enquiry_messages FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.marketplace_enquiries,public.marketplace_enquiry_messages TO authenticated;
-- Only the actual buyer and approved owning supplier can read the conversation.
CREATE POLICY marketplace_enquiry_participants_read ON public.marketplace_enquiries FOR SELECT TO authenticated
USING (buyer_user_id=(SELECT auth.uid()) OR (supplier_id=(SELECT public.current_supplier_id()) AND public.supplier_is_approved(supplier_id)));
CREATE POLICY marketplace_enquiry_message_participants_read ON public.marketplace_enquiry_messages FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.marketplace_enquiries e WHERE e.id=enquiry_id
  AND (e.buyer_user_id=(SELECT auth.uid()) OR (e.supplier_id=(SELECT public.current_supplier_id()) AND public.supplier_is_approved(e.supplier_id)))));

CREATE SCHEMA IF NOT EXISTS marketplace_enquiry_private;
REVOKE ALL ON SCHEMA marketplace_enquiry_private FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA marketplace_enquiry_private TO authenticated;

CREATE FUNCTION marketplace_enquiry_private.is_buyer(p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.farm_memberships WHERE user_id=p_actor AND status='ACTIVE' AND role::text<>'VETERINARIAN');
$$;
REVOKE ALL ON FUNCTION marketplace_enquiry_private.is_buyer(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION marketplace_enquiry_private.send_message(p_enquiry_id uuid,p_body text,p_client_message_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); e public.marketplace_enquiries; sender text; cleaned text; result uuid; next_seq integer;
BEGIN
  IF actor IS NULL OR COALESCE(auth.jwt()->>'is_anonymous','false')='true' THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  cleaned:=btrim(p_body,E' \t\r\n');
  IF p_client_message_id IS NULL OR cleaned IS NULL OR char_length(cleaned) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Enter a message between 1 and 2000 characters' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,17291));
  SELECT * INTO e FROM public.marketplace_enquiries WHERE id=p_enquiry_id FOR UPDATE;
  IF NOT FOUND OR NOT public.supplier_is_approved(e.supplier_id) THEN RAISE EXCEPTION 'Enquiry unavailable' USING ERRCODE='42501'; END IF;
  IF e.buyer_user_id=actor AND marketplace_enquiry_private.is_buyer(actor) THEN sender:='BUYER';
  ELSIF e.supplier_id=public.current_supplier_id() AND e.buyer_user_id<>actor THEN sender:='SUPPLIER';
  ELSE RAISE EXCEPTION 'Enquiry unavailable' USING ERRCODE='42501'; END IF;
  SELECT id INTO result FROM public.marketplace_enquiry_messages WHERE enquiry_id=e.id AND sender_user_id=actor AND client_message_id=p_client_message_id;
  IF FOUND THEN RETURN result; END IF;
  IF (SELECT count(*) FROM public.marketplace_enquiry_messages WHERE sender_user_id=actor AND created_at>now()-interval '1 minute')>=30
     OR (SELECT count(*) FROM public.marketplace_enquiry_messages WHERE sender_user_id=actor AND created_at>now()-interval '1 day')>=500
  THEN RAISE EXCEPTION 'Message limit reached. Please wait before sending again.' USING ERRCODE='22023'; END IF;
  next_seq:=e.last_message_seq+1;
  INSERT INTO public.marketplace_enquiry_messages(enquiry_id,seq,sender_user_id,sender_role,client_message_id,body,created_at)
    VALUES(e.id,next_seq,actor,sender,p_client_message_id,cleaned,clock_timestamp()) RETURNING id INTO result;
  UPDATE public.marketplace_enquiries SET
    last_message_at=clock_timestamp(),last_message_seq=next_seq,last_message_preview=left(cleaned,160),last_sender_role=sender,
    buyer_read_seq=CASE WHEN sender='BUYER' THEN next_seq ELSE buyer_read_seq END,
    supplier_read_seq=CASE WHEN sender='SUPPLIER' THEN next_seq ELSE supplier_read_seq END,
    buyer_unread_count=CASE WHEN sender='BUYER' THEN 0 ELSE buyer_unread_count+1 END,
    supplier_unread_count=CASE WHEN sender='SUPPLIER' THEN 0 ELSE supplier_unread_count+1 END
    WHERE id=e.id;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION marketplace_enquiry_private.send_message(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION marketplace_enquiry_private.send_message(uuid,text,uuid) TO authenticated;

CREATE FUNCTION marketplace_enquiry_private.start_enquiry(p_product_id uuid,p_body text,p_client_message_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); p public.supplier_products; s public.suppliers; e public.marketplace_enquiries; result uuid;
BEGIN
  IF actor IS NULL OR COALESCE(auth.jwt()->>'is_anonymous','false')='true' OR NOT marketplace_enquiry_private.is_buyer(actor)
    THEN RAISE EXCEPTION 'An active farmer account is required' USING ERRCODE='42501'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,17291));
  -- Use existing enquiry even when the listing is no longer published; retain history.
  SELECT * INTO e FROM public.marketplace_enquiries WHERE buyer_user_id=actor AND product_id=p_product_id;
  IF NOT FOUND THEN
    SELECT * INTO p FROM public.supplier_products WHERE id=p_product_id AND is_active AND is_published;
    IF NOT FOUND THEN RAISE EXCEPTION 'This item is unavailable' USING ERRCODE='22023'; END IF;
    SELECT * INTO s FROM public.suppliers WHERE id=p.supplier_id AND user_id<>actor AND public.supplier_is_approved(id);
    IF NOT FOUND THEN RAISE EXCEPTION 'This supplier is unavailable' USING ERRCODE='22023'; END IF;
    IF (SELECT count(*) FROM public.marketplace_enquiries WHERE buyer_user_id=actor AND created_at>now()-interval '1 hour')>=15
      THEN RAISE EXCEPTION 'Too many new enquiries. Please try again later.' USING ERRCODE='22023'; END IF;
    INSERT INTO public.marketplace_enquiries(buyer_user_id,product_id,supplier_id,product_name,supplier_name)
      VALUES(actor,p.id,s.id,p.name,COALESCE(NULLIF(s.trading_name,''),s.legal_name))
      ON CONFLICT (buyer_user_id,product_id) WHERE product_id IS NOT NULL DO NOTHING;
    SELECT * INTO e FROM public.marketplace_enquiries WHERE buyer_user_id=actor AND product_id=p_product_id;
  END IF;
  PERFORM marketplace_enquiry_private.send_message(e.id,p_body,p_client_message_id);
  RETURN e.id;
END $$;
REVOKE ALL ON FUNCTION marketplace_enquiry_private.start_enquiry(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION marketplace_enquiry_private.start_enquiry(uuid,text,uuid) TO authenticated;

CREATE FUNCTION marketplace_enquiry_private.mark_read(p_enquiry_id uuid,p_seen_seq integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); e public.marketplace_enquiries; seen integer;
BEGIN
  IF actor IS NULL OR p_seen_seq IS NULL OR p_seen_seq<0 THEN RAISE EXCEPTION 'Invalid read receipt' USING ERRCODE='42501'; END IF;
  SELECT * INTO e FROM public.marketplace_enquiries WHERE id=p_enquiry_id FOR UPDATE;
  IF NOT FOUND OR p_seen_seq>e.last_message_seq THEN RAISE EXCEPTION 'Enquiry unavailable' USING ERRCODE='42501'; END IF;
  IF e.buyer_user_id=actor THEN
    seen:=GREATEST(e.buyer_read_seq,p_seen_seq);
    IF seen>e.buyer_read_seq THEN UPDATE public.marketplace_enquiries SET buyer_read_seq=seen,
      buyer_unread_count=(SELECT count(*) FROM public.marketplace_enquiry_messages WHERE enquiry_id=e.id AND seq>seen AND sender_role='SUPPLIER') WHERE id=e.id; END IF;
  ELSIF e.supplier_id=public.current_supplier_id() AND public.supplier_is_approved(e.supplier_id) THEN
    seen:=GREATEST(e.supplier_read_seq,p_seen_seq);
    IF seen>e.supplier_read_seq THEN UPDATE public.marketplace_enquiries SET supplier_read_seq=seen,
      supplier_unread_count=(SELECT count(*) FROM public.marketplace_enquiry_messages WHERE enquiry_id=e.id AND seq>seen AND sender_role='BUYER') WHERE id=e.id; END IF;
  ELSE RAISE EXCEPTION 'Enquiry unavailable' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION marketplace_enquiry_private.mark_read(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION marketplace_enquiry_private.mark_read(uuid,integer) TO authenticated;

CREATE FUNCTION public.start_marketplace_enquiry(p_product_id uuid,p_body text,p_client_message_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT marketplace_enquiry_private.start_enquiry(p_product_id,p_body,p_client_message_id) $$;
CREATE FUNCTION public.send_marketplace_enquiry_message(p_enquiry_id uuid,p_body text,p_client_message_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT marketplace_enquiry_private.send_message(p_enquiry_id,p_body,p_client_message_id) $$;
CREATE FUNCTION public.mark_marketplace_enquiry_read(p_enquiry_id uuid,p_seen_seq integer)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT marketplace_enquiry_private.mark_read(p_enquiry_id,p_seen_seq) $$;
REVOKE ALL ON FUNCTION public.start_marketplace_enquiry(uuid,text,uuid),public.send_marketplace_enquiry_message(uuid,text,uuid),public.mark_marketplace_enquiry_read(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.start_marketplace_enquiry(uuid,text,uuid),public.send_marketplace_enquiry_message(uuid,text,uuid),public.mark_marketplace_enquiry_read(uuid,integer) TO authenticated;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_publication WHERE pubname='supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.marketplace_enquiries,public.marketplace_enquiry_messages;
  END IF;
END $$;
