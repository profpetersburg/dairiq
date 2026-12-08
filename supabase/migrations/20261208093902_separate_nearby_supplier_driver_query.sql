CREATE OR REPLACE FUNCTION public.supplier_drivers()
RETURNS TABLE(driver_id uuid,relationship_id uuid,full_name text,phone text,email text,vehicle_type text,vehicle_registration text,
 verification_status text,availability text,relationship_status text,completed_deliveries integer,live_assignments integer,
 accepts_location_tracking boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
SELECT d.id,r.id,d.full_name,d.phone,d.email,d.vehicle_type,d.vehicle_registration,d.verification_status,d.availability,r.status,
 d.completed_deliveries,(SELECT count(*)::integer FROM public.delivery_assignments a WHERE a.driver_id=d.id
 AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))::integer,d.accepts_location_tracking
FROM public.supplier_driver_relationships r JOIN public.delivery_drivers d ON d.id=r.driver_id
WHERE r.supplier_id=public.current_supplier_id()
ORDER BY CASE r.status WHEN 'INVITED' THEN 0 WHEN 'ACTIVE' THEN 1 ELSE 2 END,d.full_name;
$$;

CREATE OR REPLACE FUNCTION public.supplier_nearby_drivers()
RETURNS TABLE(driver_id uuid,relationship_id uuid,full_name text,phone text,email text,vehicle_type text,vehicle_registration text,
 verification_status text,availability text,relationship_status text,completed_deliveries integer,live_assignments integer,
 accepts_location_tracking boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
SELECT d.id,r.id,d.full_name,d.phone,d.email,d.vehicle_type,d.vehicle_registration,d.verification_status,d.availability,r.status,
 d.completed_deliveries,(SELECT count(*)::integer FROM public.delivery_assignments a WHERE a.driver_id=d.id
 AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))::integer,d.accepts_location_tracking
FROM public.supplier_driver_relationships r JOIN public.delivery_drivers d ON d.id=r.driver_id
JOIN public.suppliers s ON s.id=public.current_supplier_id()
WHERE r.supplier_id=public.current_supplier_id() AND r.status='ACTIVE'
 AND EXISTS(SELECT 1 FROM public.delivery_location_updates u WHERE u.driver_id=d.id AND u.consent_granted=true
  AND u.recorded_at>now()-interval '30 minutes'
  AND u.recorded_at=(SELECT max(u2.recorded_at) FROM public.delivery_location_updates u2 WHERE u2.driver_id=d.id AND u2.consent_granted=true)
  AND 6371*2*asin(sqrt(power(sin(radians(u.latitude-s.location_lat)/2),2)
   +cos(radians(s.location_lat))*cos(radians(u.latitude))*power(sin(radians(u.longitude-s.location_lng)/2),2)))<=5)
ORDER BY d.full_name;
$$;
REVOKE ALL ON FUNCTION public.supplier_nearby_drivers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.supplier_nearby_drivers() TO authenticated;
