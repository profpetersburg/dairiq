CREATE OR REPLACE FUNCTION public.enqueue_marketplace_refund_case_notifications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,auth,pg_temp
AS $$
DECLARE
 v_order_number text;
 v_buyer_email text;
 v_supplier_email text;
 v_subject text;
 v_body text;
BEGIN
 SELECT order_number INTO v_order_number FROM public.marketplace_orders WHERE id=NEW.order_id;
 SELECT email INTO v_buyer_email FROM auth.users WHERE id=NEW.buyer_user_id;
 SELECT contact_email INTO v_supplier_email FROM public.suppliers WHERE id=NEW.supplier_id;

 IF TG_OP='INSERT' THEN
  v_subject := 'New DairiQ refund request — order ' || coalesce(v_order_number,'');
  v_body := 'A buyer has submitted a refund request for order ' || coalesce(v_order_number,'') ||
    '. Reason: ' || NEW.reason_code || '. Requested amount: ' || NEW.requested_amount || ' ' || NEW.currency ||
    '. Please open your supplier order in DairiQ and respond within 48 hours.';
  INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
  VALUES('MARKETPLACE_REFUND_REQUESTED','EMAIL',NULLIF(NEW.supplier_id::text,'')::uuid,v_supplier_email,v_subject,v_body,
    'marketplace_refund_case',NEW.id,NEW.order_id,NEW.supplier_id,'refund:'||NEW.id||':requested:supplier')
  ON CONFLICT(dedupe_key) DO NOTHING;
 ELSIF NEW.supplier_response IS DISTINCT FROM OLD.supplier_response AND NEW.supplier_response IS NOT NULL THEN
  v_subject := 'Supplier response received — order ' || coalesce(v_order_number,'');
  v_body := 'The supplier has responded to your DairiQ refund request for order ' || coalesce(v_order_number,'') ||
    '. DairiQ will review the response and update your case.';
  INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
  VALUES('MARKETPLACE_REFUND_SUPPLIER_RESPONSE','EMAIL',NEW.buyer_user_id,v_buyer_email,v_subject,v_body,
    'marketplace_refund_case',NEW.id,NEW.order_id,NEW.supplier_id,'refund:'||NEW.id||':supplier-response:'||coalesce(NEW.supplier_responded_at::text,''))
  ON CONFLICT(dedupe_key) DO NOTHING;
 ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('APPROVED','REJECTED','REFUNDED','PARTIALLY_REFUNDED','FAILED') THEN
  v_subject := CASE WHEN NEW.status IN ('REFUNDED','PARTIALLY_REFUNDED') THEN 'Your DairiQ refund has been processed — order '
    ELSE 'DairiQ refund case update — order ' END || coalesce(v_order_number,'');
  v_body := CASE NEW.status
    WHEN 'APPROVED' THEN 'DairiQ has approved your refund request. The payment provider is now processing the return of funds.'
    WHEN 'REJECTED' THEN 'DairiQ has reviewed your refund request and declined it. Reason: ' || coalesce(NEW.admin_decision_reason,'Please contact DairiQ support.')
    WHEN 'REFUNDED' THEN 'Your refund has been confirmed by the payment provider. Amount: ' || coalesce(NEW.approved_amount,0) || ' ' || NEW.currency || '.'
    WHEN 'PARTIALLY_REFUNDED' THEN 'A partial refund has been confirmed by the payment provider. Amount: ' || coalesce(NEW.approved_amount,0) || ' ' || NEW.currency || '.'
    ELSE 'Your refund request needs further attention. DairiQ will contact you with the next steps.'
  END;
  INSERT INTO public.marketplace_notifications(event_type,channel,recipient_user_id,recipient_address,subject,body,entity_type,entity_id,order_id,supplier_id,dedupe_key)
  VALUES('MARKETPLACE_REFUND_'||NEW.status,'EMAIL',NEW.buyer_user_id,v_buyer_email,v_subject,v_body,
    'marketplace_refund_case',NEW.id,NEW.order_id,NEW.supplier_id,'refund:'||NEW.id||':status:'||NEW.status||':'||coalesce(NEW.updated_at::text,''))
  ON CONFLICT(dedupe_key) DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_marketplace_refund_case_notifications ON public.marketplace_refund_cases;
CREATE TRIGGER trg_marketplace_refund_case_notifications
AFTER INSERT OR UPDATE OF supplier_response,status ON public.marketplace_refund_cases
FOR EACH ROW EXECUTE FUNCTION public.enqueue_marketplace_refund_case_notifications();
REVOKE ALL ON FUNCTION public.enqueue_marketplace_refund_case_notifications() FROM PUBLIC,anon,authenticated;
