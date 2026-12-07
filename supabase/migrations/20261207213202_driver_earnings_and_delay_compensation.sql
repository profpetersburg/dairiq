-- Driver vehicle pricing, rural return distance and reviewed delay compensation.
ALTER TABLE public.supplier_delivery_zones
  ADD COLUMN IF NOT EXISTS is_rural boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.marketplace_driver_pricing_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_type text NOT NULL UNIQUE CHECK (vehicle_type IN ('MOTORBIKE','BICYCLE','PICKUP','VAN','LORRY','OTHER')),
  base_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_fee >= 0),
  per_km_rate numeric(12,2) NOT NULL DEFAULT 0 CHECK (per_km_rate >= 0),
  minimum_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (minimum_fee >= 0),
  rural_return_multiplier numeric(5,2) NOT NULL DEFAULT 1.50 CHECK (rural_return_multiplier >= 1 AND rural_return_multiplier <= 3),
  waiting_free_minutes integer NOT NULL DEFAULT 15 CHECK (waiting_free_minutes >= 0),
  waiting_interval_minutes integer NOT NULL DEFAULT 15 CHECK (waiting_interval_minutes > 0),
  waiting_fee_per_interval numeric(12,2) NOT NULL DEFAULT 30 CHECK (waiting_fee_per_interval >= 0),
  waiting_max_fee numeric(12,2) NOT NULL DEFAULT 300 CHECK (waiting_max_fee >= 0),
  traffic_free_minutes integer NOT NULL DEFAULT 15 CHECK (traffic_free_minutes >= 0),
  traffic_interval_minutes integer NOT NULL DEFAULT 15 CHECK (traffic_interval_minutes > 0),
  traffic_fee_per_interval numeric(12,2) NOT NULL DEFAULT 30 CHECK (traffic_fee_per_interval >= 0),
  traffic_max_fee numeric(12,2) NOT NULL DEFAULT 300 CHECK (traffic_max_fee >= 0),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.marketplace_driver_pricing_rules
  (vehicle_type, base_fee, per_km_rate, minimum_fee, rural_return_multiplier, is_active)
VALUES
  ('MOTORBIKE',50,18,150,1.50,true),('BICYCLE',30,10,100,1.50,true),
  ('PICKUP',150,45,300,1.50,true),('VAN',200,55,350,1.50,true),
  ('LORRY',300,70,500,1.50,true),('OTHER',0,0,0,1.50,false)
ON CONFLICT (vehicle_type) DO NOTHING;

ALTER TABLE public.delivery_assignments
  ADD COLUMN IF NOT EXISTS vehicle_type_snapshot text,
  ADD COLUMN IF NOT EXISTS base_fee numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS distance_fee numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS billable_distance_km numeric(12,3),
  ADD COLUMN IF NOT EXISTS rural_return_km numeric(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rural_return_multiplier numeric(5,2) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS waiting_fee numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS traffic_delay_fee numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pricing_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.delivery_delay_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.delivery_assignments(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.delivery_drivers(id) ON DELETE CASCADE,
  claim_type text NOT NULL CHECK (claim_type IN ('TRAFFIC','ROAD_CLOSURE','SUPPLIER_WAIT','RECIPIENT_WAIT')),
  delay_minutes integer NOT NULL CHECK (delay_minutes BETWEEN 1 AND 720),
  notes text,
  latitude double precision,
  longitude double precision,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  requested_amount numeric(12,2) NOT NULL DEFAULT 0,
  approved_amount numeric(12,2) NOT NULL DEFAULT 0,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_delay_claims_coordinates_check CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  )
);
CREATE INDEX IF NOT EXISTS idx_delivery_delay_claims_assignment ON public.delivery_delay_claims(assignment_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_delay_claims_status ON public.delivery_delay_claims(status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_delay_claims_driver ON public.delivery_delay_claims(driver_id,created_at DESC);

ALTER TABLE public.marketplace_driver_pricing_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_delay_claims ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.marketplace_driver_pricing_rules TO authenticated;
GRANT SELECT ON public.delivery_delay_claims TO authenticated;

DROP POLICY IF EXISTS marketplace_driver_pricing_read ON public.marketplace_driver_pricing_rules;
CREATE POLICY marketplace_driver_pricing_read ON public.marketplace_driver_pricing_rules
FOR SELECT TO authenticated USING (
  public.is_marketplace_admin() OR public.is_platform_admin() OR public.current_driver_id() IS NOT NULL
);
DROP POLICY IF EXISTS delivery_delay_claims_read ON public.delivery_delay_claims;
CREATE POLICY delivery_delay_claims_read ON public.delivery_delay_claims
FOR SELECT TO authenticated USING (
  driver_id = public.current_driver_id() OR public.is_marketplace_admin() OR public.is_platform_admin()
);

CREATE OR REPLACE FUNCTION public.set_marketplace_driver_pricing(
  p_vehicle_type text,p_base_fee numeric,p_per_km_rate numeric,p_minimum_fee numeric,
  p_rural_return_multiplier numeric,p_waiting_free_minutes integer,p_waiting_interval_minutes integer,
  p_waiting_fee_per_interval numeric,p_waiting_max_fee numeric,p_traffic_free_minutes integer,
  p_traffic_interval_minutes integer,p_traffic_fee_per_interval numeric,p_traffic_max_fee numeric,
  p_is_active boolean,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT (public.is_marketplace_admin() OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Marketplace administrator access required' USING ERRCODE='42501';
  END IF;
  IF p_vehicle_type NOT IN ('MOTORBIKE','BICYCLE','PICKUP','VAN','LORRY','OTHER')
    OR p_base_fee<0 OR p_per_km_rate<0 OR p_minimum_fee<0
    OR p_rural_return_multiplier<1 OR p_rural_return_multiplier>3
    OR p_waiting_free_minutes<0 OR p_waiting_interval_minutes<=0
    OR p_waiting_fee_per_interval<0 OR p_waiting_max_fee<0
    OR p_traffic_free_minutes<0 OR p_traffic_interval_minutes<=0
    OR p_traffic_fee_per_interval<0 OR p_traffic_max_fee<0
    OR p_reason IS NULL OR length(trim(p_reason))<5 THEN
    RAISE EXCEPTION 'Invalid pricing values or missing change reason' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.marketplace_driver_pricing_rules(
    vehicle_type,base_fee,per_km_rate,minimum_fee,rural_return_multiplier,
    waiting_free_minutes,waiting_interval_minutes,waiting_fee_per_interval,waiting_max_fee,
    traffic_free_minutes,traffic_interval_minutes,traffic_fee_per_interval,traffic_max_fee,
    is_active,updated_by,updated_at
  ) VALUES (
    p_vehicle_type,p_base_fee,p_per_km_rate,p_minimum_fee,p_rural_return_multiplier,
    p_waiting_free_minutes,p_waiting_interval_minutes,p_waiting_fee_per_interval,p_waiting_max_fee,
    p_traffic_free_minutes,p_traffic_interval_minutes,p_traffic_fee_per_interval,p_traffic_max_fee,
    p_is_active,auth.uid(),now()
  ) ON CONFLICT(vehicle_type) DO UPDATE SET
    base_fee=EXCLUDED.base_fee,per_km_rate=EXCLUDED.per_km_rate,minimum_fee=EXCLUDED.minimum_fee,
    rural_return_multiplier=EXCLUDED.rural_return_multiplier,
    waiting_free_minutes=EXCLUDED.waiting_free_minutes,waiting_interval_minutes=EXCLUDED.waiting_interval_minutes,
    waiting_fee_per_interval=EXCLUDED.waiting_fee_per_interval,waiting_max_fee=EXCLUDED.waiting_max_fee,
    traffic_free_minutes=EXCLUDED.traffic_free_minutes,traffic_interval_minutes=EXCLUDED.traffic_interval_minutes,
    traffic_fee_per_interval=EXCLUDED.traffic_fee_per_interval,traffic_max_fee=EXCLUDED.traffic_max_fee,
    is_active=EXCLUDED.is_active,updated_by=auth.uid(),updated_at=now()
  RETURNING id INTO v_id;
  PERFORM public.log_marketplace_audit('DRIVER_PRICING_UPDATED','marketplace_driver_pricing_rules',v_id,NULL,NULL,
    jsonb_build_object('vehicle_type',p_vehicle_type,'base_fee',p_base_fee,'per_km_rate',p_per_km_rate,
      'minimum_fee',p_minimum_fee,'rural_return_multiplier',p_rural_return_multiplier,
      'waiting_fee_per_interval',p_waiting_fee_per_interval,'traffic_fee_per_interval',p_traffic_fee_per_interval,
      'is_active',p_is_active),p_reason);
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.submit_delivery_delay_claim(
  p_assignment_id uuid,p_claim_type text,p_delay_minutes integer,p_notes text DEFAULT NULL,
  p_latitude double precision DEFAULT NULL,p_longitude double precision DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_driver_id uuid:=public.current_driver_id();
  v_assignment public.delivery_assignments%ROWTYPE;
  v_rule public.marketplace_driver_pricing_rules%ROWTYPE;
  v_free integer; v_interval integer; v_rate numeric; v_cap numeric; v_requested numeric; v_id uuid;
BEGIN
  IF v_driver_id IS NULL THEN RAISE EXCEPTION 'Registered driver access required' USING ERRCODE='42501'; END IF;
  IF p_claim_type NOT IN ('TRAFFIC','ROAD_CLOSURE','SUPPLIER_WAIT','RECIPIENT_WAIT')
    OR p_delay_minutes<1 OR p_delay_minutes>720 THEN
    RAISE EXCEPTION 'Invalid delay claim details' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_assignment FROM public.delivery_assignments
    WHERE id=p_assignment_id AND driver_id=v_driver_id FOR UPDATE;
  IF NOT FOUND OR v_assignment.status NOT IN ('ACCEPTED','IN_TRANSIT','ARRIVED','COMPLETED') THEN
    RAISE EXCEPTION 'This delivery is not eligible for a delay claim' USING ERRCODE='22023';
  END IF;
  IF v_assignment.status='COMPLETED' AND v_assignment.completed_at<now()-interval '12 hours' THEN
    RAISE EXCEPTION 'Delay claims must be submitted within 12 hours of delivery' USING ERRCODE='22023';
  END IF;
  IF length(trim(coalesce(p_notes,'')))<8 THEN
    RAISE EXCEPTION 'Please describe the delay (at least 8 characters)' USING ERRCODE='22023';
  END IF;
  IF (p_latitude IS NULL)<>(p_longitude IS NULL) OR
    (p_latitude IS NOT NULL AND (p_latitude NOT BETWEEN -90 AND 90 OR p_longitude NOT BETWEEN -180 AND 180)) THEN
    RAISE EXCEPTION 'Invalid incident coordinates' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM public.delivery_delay_claims WHERE assignment_id=p_assignment_id
    AND driver_id=v_driver_id AND claim_type=p_claim_type AND status='PENDING') THEN
    RAISE EXCEPTION 'A claim of this type is already awaiting review' USING ERRCODE='23505';
  END IF;
  IF EXISTS(SELECT 1 FROM public.delivery_delay_claims WHERE assignment_id=p_assignment_id
    AND driver_id=v_driver_id AND claim_type=p_claim_type AND created_at>now()-interval '15 minutes') THEN
    RAISE EXCEPTION 'A recent claim of this type has already been submitted' USING ERRCODE='23505';
  END IF;
  SELECT * INTO v_rule FROM public.marketplace_driver_pricing_rules
  WHERE vehicle_type=COALESCE(v_assignment.vehicle_type_snapshot,
    (SELECT vehicle_type FROM public.delivery_drivers WHERE id=v_driver_id)) AND is_active=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active pricing rule is configured for your vehicle' USING ERRCODE='22023'; END IF;
  IF p_claim_type IN ('TRAFFIC','ROAD_CLOSURE') THEN
    v_free:=v_rule.traffic_free_minutes;v_interval:=v_rule.traffic_interval_minutes;
    v_rate:=v_rule.traffic_fee_per_interval;v_cap:=v_rule.traffic_max_fee;
  ELSE
    v_free:=v_rule.waiting_free_minutes;v_interval:=v_rule.waiting_interval_minutes;
    v_rate:=v_rule.waiting_fee_per_interval;v_cap:=v_rule.waiting_max_fee;
  END IF;
  v_requested:=LEAST(v_cap,FLOOR(GREATEST(0,p_delay_minutes-v_free)::numeric/v_interval)*v_rate);
  INSERT INTO public.delivery_delay_claims(assignment_id,driver_id,claim_type,delay_minutes,notes,latitude,longitude,requested_amount)
  VALUES(p_assignment_id,v_driver_id,p_claim_type,p_delay_minutes,trim(p_notes),p_latitude,p_longitude,v_requested)
  RETURNING id INTO v_id;
  INSERT INTO public.delivery_events(assignment_id,order_id,event_type,actor_user_id,detail)
  VALUES(p_assignment_id,v_assignment.order_id,'DELAY_CLAIM_SUBMITTED',auth.uid(),
    jsonb_build_object('claim_id',v_id,'claim_type',p_claim_type,'delay_minutes',p_delay_minutes,'requested_amount',v_requested));
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.admin_delivery_delay_claims(p_limit integer DEFAULT 100)
RETURNS TABLE(
  claim_id uuid,assignment_id uuid,driver_id uuid,driver_name text,driver_phone text,
  order_number text,claim_type text,delay_minutes integer,notes text,requested_amount numeric,
  status text,approved_amount numeric,created_at timestamptz,latitude double precision,longitude double precision
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT (public.is_marketplace_admin() OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Marketplace administrator access required' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT c.id,c.assignment_id,c.driver_id,d.full_name,d.phone,o.order_number,
    c.claim_type,c.delay_minutes,c.notes,c.requested_amount,c.status,c.approved_amount,c.created_at,c.latitude,c.longitude
  FROM public.delivery_delay_claims c
  JOIN public.delivery_drivers d ON d.id=c.driver_id
  JOIN public.delivery_assignments a ON a.id=c.assignment_id
  JOIN public.marketplace_orders o ON o.id=a.order_id
  ORDER BY CASE c.status WHEN 'PENDING' THEN 0 ELSE 1 END,c.created_at DESC
  LIMIT LEAST(GREATEST(p_limit,1),200);
END; $$;

CREATE OR REPLACE FUNCTION public.review_delivery_delay_claim(
  p_claim_id uuid,p_status text,p_approved_amount numeric DEFAULT NULL,p_review_notes text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_claim public.delivery_delay_claims%ROWTYPE; v_assignment public.delivery_assignments%ROWTYPE;
  v_rule public.marketplace_driver_pricing_rules%ROWTYPE;
  v_free integer;v_interval integer;v_rate numeric;v_cap numeric;v_max numeric;v_approved numeric:=0;
BEGIN
  IF NOT (public.is_marketplace_admin() OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Marketplace administrator access required' USING ERRCODE='42501';
  END IF;
  IF p_status NOT IN ('APPROVED','REJECTED') THEN RAISE EXCEPTION 'Invalid claim decision' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_claim FROM public.delivery_delay_claims WHERE id=p_claim_id FOR UPDATE;
  IF NOT FOUND OR v_claim.status<>'PENDING' THEN RAISE EXCEPTION 'Claim not found or already reviewed' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_assignment FROM public.delivery_assignments WHERE id=v_claim.assignment_id FOR UPDATE;
  SELECT * INTO v_rule FROM public.marketplace_driver_pricing_rules
  WHERE vehicle_type=COALESCE(v_assignment.vehicle_type_snapshot,
    (SELECT vehicle_type FROM public.delivery_drivers WHERE id=v_claim.driver_id));
  IF v_claim.claim_type IN ('TRAFFIC','ROAD_CLOSURE') THEN
    v_free:=v_rule.traffic_free_minutes;v_interval:=v_rule.traffic_interval_minutes;
    v_rate:=v_rule.traffic_fee_per_interval;v_cap:=v_rule.traffic_max_fee;
  ELSE
    v_free:=v_rule.waiting_free_minutes;v_interval:=v_rule.waiting_interval_minutes;
    v_rate:=v_rule.waiting_fee_per_interval;v_cap:=v_rule.waiting_max_fee;
  END IF;
  v_max:=LEAST(v_cap,FLOOR(GREATEST(0,v_claim.delay_minutes-v_free)::numeric/v_interval)*v_rate);
  IF p_status='APPROVED' THEN
    v_approved:=COALESCE(p_approved_amount,v_max);
    IF v_approved<0 OR v_approved>v_max THEN
      RAISE EXCEPTION 'Approved amount cannot exceed the validated delay allowance of %',v_max USING ERRCODE='22023';
    END IF;
    UPDATE public.delivery_assignments SET
      fee_to_driver=COALESCE(fee_to_driver,0)+v_approved,
      traffic_delay_fee=traffic_delay_fee+CASE WHEN v_claim.claim_type IN ('TRAFFIC','ROAD_CLOSURE') THEN v_approved ELSE 0 END,
      waiting_fee=waiting_fee+CASE WHEN v_claim.claim_type IN ('SUPPLIER_WAIT','RECIPIENT_WAIT') THEN v_approved ELSE 0 END,
      updated_at=now()
    WHERE id=v_assignment.id;
  END IF;
  UPDATE public.delivery_delay_claims SET status=p_status,approved_amount=v_approved,
    reviewed_by=auth.uid(),reviewed_at=now(),review_notes=nullif(trim(coalesce(p_review_notes,'')),'')
  WHERE id=p_claim_id;
  INSERT INTO public.delivery_events(assignment_id,order_id,event_type,actor_user_id,detail)
  VALUES(v_assignment.id,v_assignment.order_id,'DELAY_CLAIM_'||p_status,auth.uid(),
    jsonb_build_object('claim_id',p_claim_id,'approved_amount',v_approved,'review_notes',p_review_notes));
  PERFORM public.log_marketplace_audit('DELIVERY_DELAY_CLAIM_'||p_status,'delivery_delay_claim',p_claim_id,
    v_assignment.supplier_id,NULL,jsonb_build_object('approved_amount',v_approved),p_review_notes);
  RETURN p_claim_id;
END; $$;

CREATE OR REPLACE FUNCTION public.assign_order_to_driver(
  p_order_id uuid,p_driver_id uuid,p_notes text DEFAULT NULL,
  p_estimated_arrival_at timestamptz DEFAULT NULL,p_fee_to_driver numeric DEFAULT NULL
) RETURNS public.delivery_assignments LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_supplier_id uuid:=public.current_supplier_id();
  v_order public.marketplace_orders%ROWTYPE;v_assignment public.delivery_assignments%ROWTYPE;
  v_driver public.delivery_drivers%ROWTYPE;v_rule public.marketplace_driver_pricing_rules%ROWTYPE;
  v_is_rural boolean:=false;v_multiplier numeric:=1;v_distance numeric:=0;
  v_billable numeric:=0;v_return_km numeric:=0;v_distance_fee numeric:=0;v_quote numeric:=0;
BEGIN
  IF v_supplier_id IS NULL THEN RAISE EXCEPTION 'Only a supplier may assign a delivery' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id AND supplier_id=v_supplier_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='P0002'; END IF;
  IF v_order.status NOT IN ('ACCEPTED','PREPARING','DISPATCHED','OUT_FOR_DELIVERY') THEN
    RAISE EXCEPTION 'An order can only be assigned once it has been accepted' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_driver FROM public.delivery_drivers WHERE id=p_driver_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Driver not found' USING ERRCODE='P0002'; END IF;
  IF v_driver.verification_status<>'VERIFIED' OR NOT v_driver.is_active THEN
    RAISE EXCEPTION 'This driver is not verified and active' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.supplier_driver_relationships
    WHERE supplier_id=v_supplier_id AND driver_id=p_driver_id AND status='ACTIVE') THEN
    RAISE EXCEPTION 'This driver is not linked to your supplier account' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_rule FROM public.marketplace_driver_pricing_rules
    WHERE vehicle_type=v_driver.vehicle_type AND is_active=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active driver pricing is configured for this vehicle type' USING ERRCODE='22023'; END IF;
  SELECT COALESCE(z.is_rural,false) INTO v_is_rural FROM public.supplier_delivery_zones z WHERE z.id=v_order.delivery_zone_id;
  v_is_rural:=COALESCE(v_is_rural,false);
  v_distance:=GREATEST(COALESCE(v_order.delivery_distance_km,0),0);
  IF v_distance<=0 THEN RAISE EXCEPTION 'A valid road delivery distance is required before assigning a driver' USING ERRCODE='22023'; END IF;
  v_multiplier:=CASE WHEN v_is_rural THEN v_rule.rural_return_multiplier ELSE 1 END;
  v_billable:=ROUND(v_distance*v_multiplier,3);
  v_return_km:=GREATEST(v_billable-v_distance,0);
  v_distance_fee:=ROUND(v_billable*v_rule.per_km_rate,2);
  v_quote:=GREATEST(v_rule.minimum_fee,ROUND(v_rule.base_fee+v_distance_fee,2));
  UPDATE public.delivery_assignments SET status='CANCELLED',
    failure_reason=COALESCE(failure_reason,'Reassigned'),updated_at=now()
  WHERE order_id=p_order_id AND status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED');
  INSERT INTO public.delivery_assignments(
    order_id,supplier_id,driver_id,assigned_by,assignment_notes,estimated_arrival_at,
    fee_to_driver,distance_km,vehicle_type_snapshot,base_fee,distance_fee,billable_distance_km,
    rural_return_km,rural_return_multiplier,pricing_snapshot
  ) VALUES(
    p_order_id,v_supplier_id,p_driver_id,auth.uid(),nullif(btrim(coalesce(p_notes,'')),''),
    p_estimated_arrival_at,v_quote,v_distance,v_driver.vehicle_type,v_rule.base_fee,v_distance_fee,
    v_billable,v_return_km,v_multiplier,
    jsonb_build_object('vehicle_type',v_driver.vehicle_type,'base_fee',v_rule.base_fee,
      'per_km_rate',v_rule.per_km_rate,'minimum_fee',v_rule.minimum_fee,
      'outbound_distance_km',v_distance,'billable_distance_km',v_billable,
      'rural_return_km',v_return_km,'rural_return_multiplier',v_multiplier,'is_rural',v_is_rural,
      'currency',COALESCE(v_order.currency,'KES'))
  ) RETURNING * INTO v_assignment;
  INSERT INTO public.delivery_events(assignment_id,order_id,event_type,detail)
  VALUES(v_assignment.id,p_order_id,'ASSIGNED',jsonb_build_object('driver_id',p_driver_id,'by',auth.uid(),
    'quoted_driver_earnings',v_quote,'billable_distance_km',v_billable,'is_rural',v_is_rural));
  PERFORM public.log_marketplace_audit('DELIVERY_ASSIGNED','delivery_assignment',v_assignment.id,v_supplier_id,
    NULL,jsonb_build_object('order_id',p_order_id,'driver_id',p_driver_id,'fee_to_driver',v_quote,
      'billable_distance_km',v_billable),p_notes);
  RETURN v_assignment;
END; $$;

DROP FUNCTION IF EXISTS public.driver_delivery_queue();
CREATE FUNCTION public.driver_delivery_queue()
RETURNS TABLE(
  assignment_id uuid,order_id uuid,order_number text,order_status text,supplier_id uuid,supplier_name text,
  delivery_address text,delivery_lat double precision,delivery_lng double precision,delivery_instructions text,
  recipient_phone text,total_amount numeric,currency text,assignment_status text,estimated_arrival_at timestamptz,
  fee_to_driver numeric,has_proof boolean,assigned_at timestamptz,vehicle_type text,outbound_distance_km numeric,
  billable_distance_km numeric,rural_return_km numeric,base_fee numeric,distance_fee numeric,
  traffic_delay_fee numeric,waiting_fee numeric
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT a.id,o.id,o.order_number,o.status,a.supplier_id,COALESCE(s.trading_name,s.legal_name),
    o.delivery_address,o.delivery_lat,o.delivery_lng,o.delivery_instructions,s.contact_phone,
    o.total_amount,o.currency,a.status,a.estimated_arrival_at,a.fee_to_driver,
    EXISTS(SELECT 1 FROM public.delivery_proof p WHERE p.assignment_id=a.id),a.created_at,
    a.vehicle_type_snapshot,a.distance_km,a.billable_distance_km,a.rural_return_km,a.base_fee,
    a.distance_fee,a.traffic_delay_fee,a.waiting_fee
  FROM public.delivery_assignments a
  JOIN public.marketplace_orders o ON o.id=a.order_id
  JOIN public.suppliers s ON s.id=a.supplier_id
  WHERE a.driver_id=public.current_driver_id()
  ORDER BY CASE a.status WHEN 'ASSIGNED' THEN 0 WHEN 'ACCEPTED' THEN 1
    WHEN 'IN_TRANSIT' THEN 2 WHEN 'ARRIVED' THEN 3 ELSE 4 END,a.created_at DESC;
$$;

REVOKE EXECUTE ON FUNCTION public.set_marketplace_driver_pricing(text,numeric,numeric,numeric,numeric,integer,integer,numeric,numeric,integer,integer,numeric,numeric,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_marketplace_driver_pricing(text,numeric,numeric,numeric,numeric,integer,integer,numeric,numeric,integer,integer,numeric,numeric,boolean,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.submit_delivery_delay_claim(uuid,text,integer,text,double precision,double precision) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.submit_delivery_delay_claim(uuid,text,integer,text,double precision,double precision) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_delivery_delay_claims(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_delivery_delay_claims(integer) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.review_delivery_delay_claim(uuid,text,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_delivery_delay_claim(uuid,text,numeric,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.assign_order_to_driver(uuid,uuid,text,timestamptz,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.assign_order_to_driver(uuid,uuid,text,timestamptz,numeric) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.driver_delivery_queue() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.driver_delivery_queue() TO authenticated;
