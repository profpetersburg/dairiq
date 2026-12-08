UPDATE public.delivery_assignments
SET response_expires_at=NULL
WHERE status='ASSIGNED'
  AND assignment_notes IS DISTINCT FROM 'Buyer-selected driver offer; awaiting driver acceptance'
  AND created_at < '2026-12-08 13:00:00+00'::timestamptz;

CREATE OR REPLACE FUNCTION public.reoffer_expired_marketplace_driver_offers()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_count integer:=0;v_row record;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 FOR v_row IN
  SELECT id FROM public.delivery_assignments
  WHERE status='ASSIGNED' AND journey_stage='OFFERED'
    AND assignment_notes='Buyer-selected driver offer; awaiting driver acceptance'
    AND response_expires_at IS NOT NULL AND response_expires_at<=now()
  ORDER BY response_expires_at FOR UPDATE SKIP LOCKED
 LOOP
  UPDATE public.delivery_assignments SET status='DECLINED',journey_stage='DECLINED',
   decline_reason='Driver did not respond within 90 seconds',updated_at=now() WHERE id=v_row.id;
  v_count:=v_count+1;
 END LOOP;
 RETURN v_count;
END; $function$;
REVOKE ALL ON FUNCTION public.reoffer_expired_marketplace_driver_offers() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reoffer_expired_marketplace_driver_offers() TO authenticated;
