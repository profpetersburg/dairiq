DROP POLICY IF EXISTS refund_case_participant_read ON public.marketplace_refund_cases;
CREATE POLICY refund_case_participant_read ON public.marketplace_refund_cases
FOR SELECT TO authenticated USING (
 buyer_user_id=(select auth.uid())
 OR supplier_id=public.current_supplier_id()
 OR public.is_marketplace_refund_admin()
);
DROP POLICY IF EXISTS refund_case_event_participant_read ON public.marketplace_refund_case_events;
CREATE POLICY refund_case_event_participant_read ON public.marketplace_refund_case_events
FOR SELECT TO authenticated USING (
 EXISTS (
  SELECT 1 FROM public.marketplace_refund_cases c
  WHERE c.id=case_id AND (
   c.buyer_user_id=(select auth.uid())
   OR c.supplier_id=public.current_supplier_id()
   OR public.is_marketplace_refund_admin()
  )
 )
);
