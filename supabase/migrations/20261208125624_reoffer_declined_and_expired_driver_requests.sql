
CREATE OR REPLACE FUNCTION public.reoffer_declined_marketplace_driver_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_order public.marketplace_orders%ROWTYPE;v_next_driver uuid;v_old_driver uuid:=OLD.driver_id;
BEGIN
 IF NEW.status<>'DECLINED' OR OLD.status<>'ASSIGNED' THEN RETURN NEW; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=NEW.order_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 SELECT d.id INTO v_next_driver FROM public.delivery_drivers d
 JOIN public.marketplace_driver_pricing_rules r ON r.vehicle_type=d.vehicle_type AND r.is_active
 JOIN public.suppliers s ON s.id=NEW.supplier_id
 JOIN LATERAL(SELECT live.latitude,live.longitude,live.recorded_at FROM (
  SELECT u.latitude,u.longitude,u.recorded_at FROM public.delivery_location_updates u WHERE u.driver_id=d.id AND u.consent_granted AND u.recorded_at>now()-interval '30 minutes'
  UNION ALL SELECT pr.latitude,pr.longitude,pr.recorded_at FROM public.delivery_driver_presence pr WHERE pr.driver_id=d.id AND pr.recorded_at>now()-interval '5 minutes'
 ) live ORDER BY live.recorded_at DESC LIMIT 1) loc ON true
 WHERE d.id<>v_old_driver AND d.vehicle_type=NEW.vehicle_type_snapshot AND d.is_active AND d.verification_status='VERIFIED'
  AND d.availability='AVAILABLE' AND d.accepts_location_tracking
  AND (EXISTS(SELECT 1 FROM public.supplier_driver_relationships rel WHERE rel.supplier_id=NEW.supplier_id AND rel.driver_id=d.id AND rel.status='ACTIVE') OR d.onboarding_route='SELF_REGISTERED')
  AND d.vehicle_capacity_kg>=COALESCE(v_order.delivery_weight_kg,0) AND r.max_load_kg>=COALESCE(v_order.delivery_weight_kg,0)
  AND (r.max_volume_litres IS NULL OR (v_order.delivery_volume_litres IS NOT NULL AND r.max_volume_litres>=v_order.delivery_volume_litres))
  AND 6371*2*asin(sqrt(power(sin(radians(loc.latitude-s.location_lat)/2),2)+cos(radians(s.location_lat))*cos(radians(loc.latitude))*power(sin(radians(loc.longitude-s.location_lng)/2),2)))<=5
  AND NOT EXISTS(SELECT 1 FROM public.delivery_assignments busy WHERE busy.driver_id=d.id AND busy.id<>NEW.id AND busy.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
 ORDER BY d.rating_avg DESC NULLS LAST,d.completed_deliveries DESC FOR UPDATE OF d SKIP LOCKED LIMIT 1;
 IF v_next_driver IS NOT NULL THEN
  UPDATE public.delivery_assignments SET driver_id=v_next_driver,status='ASSIGNED',journey_stage='OFFERED',
   response_expires_at=now()+interval '90 seconds',accepted_at=NULL,started_at=NULL,arrived_at=NULL,picked_up_at=NULL,
   decline_reason=NULL,assignment_notes='Buyer-selected driver offer; reoffered after prior driver declined or timed out',updated_at=now()
  WHERE id=NEW.id;
  INSERT INTO public.delivery_events(assignment_id,order_id,event_type,actor_user_id,detail)
   VALUES(NEW.id,NEW.order_id,'DRIVER_REQUEST_REOFFERED',NULL,jsonb_build_object('previous_driver_id',v_old_driver,'next_driver_id',v_next_driver,'response_expires_at',now()+interval '90 seconds'));
 ELSE
  INSERT INTO public.delivery_events(assignment_id,order_id,event_type,actor_user_id,detail)
   VALUES(NEW.id,NEW.order_id,'NO_MORE_ELIGIBLE_DRIVERS',NULL,jsonb_build_object('last_driver_id',v_old_driver,'reason',NEW.decline_reason));
 END IF;
 RETURN NEW;
END; $function$;
DROP TRIGGER IF EXISTS trg_reoffer_declined_marketplace_driver ON public.delivery_assignments;
CREATE TRIGGER trg_reoffer_declined_marketplace_driver AFTER UPDATE OF status ON public.delivery_assignments
FOR EACH ROW WHEN (OLD.status='ASSIGNED' AND NEW.status='DECLINED') EXECUTE FUNCTION public.reoffer_declined_marketplace_driver_assignment();

CREATE OR REPLACE FUNCTION public.reoffer_expired_marketplace_driver_offers()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_count integer:=0;v_row record;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 FOR v_row IN SELECT id FROM public.delivery_assignments WHERE status='ASSIGNED' AND journey_stage='OFFERED'
  AND response_expires_at IS NOT NULL AND response_expires_at<=now() ORDER BY response_expires_at FOR UPDATE SKIP LOCKED
 LOOP
  UPDATE public.delivery_assignments SET status='DECLINED',journey_stage='DECLINED',
   decline_reason='Driver did not respond within 90 seconds',updated_at=now() WHERE id=v_row.id;
  v_count:=v_count+1;
 END LOOP;
 RETURN v_count;
END; $function$;
REVOKE ALL ON FUNCTION public.reoffer_expired_marketplace_driver_offers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reoffer_expired_marketplace_driver_offers() TO authenticated;
REVOKE ALL ON FUNCTION public.reoffer_declined_marketplace_driver_assignment() FROM PUBLIC,anon,authenticated;
