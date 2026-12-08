CREATE TABLE IF NOT EXISTS public.delivery_driver_presence (
 driver_id uuid PRIMARY KEY REFERENCES public.delivery_drivers(id) ON DELETE CASCADE,
 latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90),
 longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 accuracy_m numeric,recorded_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.delivery_driver_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_driver_presence FROM PUBLIC,anon,authenticated;
COMMENT ON TABLE public.delivery_driver_presence IS 'Latest consented foreground GPS fix for drivers who are on duty and available. One row per driver; no location history.';
CREATE OR REPLACE FUNCTION public.record_driver_presence_location(p_latitude double precision,p_longitude double precision,p_accuracy_m numeric DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_driver public.delivery_drivers%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 IF p_latitude IS NULL OR p_longitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90 OR p_longitude NOT BETWEEN -180 AND 180
   OR (p_accuracy_m IS NOT NULL AND (p_accuracy_m<0 OR p_accuracy_m>100)) THEN
  RAISE EXCEPTION 'A valid and sufficiently accurate GPS location is required' USING ERRCODE='22023';
 END IF;
 SELECT * INTO v_driver FROM public.delivery_drivers WHERE user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'No driver profile for this account' USING ERRCODE='P0002'; END IF;
 IF NOT v_driver.is_active OR v_driver.verification_status<>'VERIFIED' OR v_driver.availability<>'AVAILABLE' OR NOT v_driver.accepts_location_tracking THEN
  DELETE FROM public.delivery_driver_presence WHERE driver_id=v_driver.id; RETURN false;
 END IF;
 INSERT INTO public.delivery_driver_presence(driver_id,latitude,longitude,accuracy_m,recorded_at,updated_at)
 VALUES(v_driver.id,p_latitude,p_longitude,p_accuracy_m,now(),now())
 ON CONFLICT(driver_id) DO UPDATE SET latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,
  accuracy_m=EXCLUDED.accuracy_m,recorded_at=now(),updated_at=now();
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.record_driver_presence_location(double precision,double precision,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_driver_presence_location(double precision,double precision,numeric) TO authenticated;
CREATE OR REPLACE FUNCTION public.clear_driver_presence_when_off_duty()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.availability<>'AVAILABLE' OR NEW.accepts_location_tracking IS DISTINCT FROM true OR NEW.is_active IS DISTINCT FROM true THEN
  DELETE FROM public.delivery_driver_presence WHERE driver_id=NEW.id;
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_clear_driver_presence_when_off_duty ON public.delivery_drivers;
CREATE TRIGGER trg_clear_driver_presence_when_off_duty AFTER UPDATE OF availability,accepts_location_tracking,is_active ON public.delivery_drivers
FOR EACH ROW EXECUTE FUNCTION public.clear_driver_presence_when_off_duty();
