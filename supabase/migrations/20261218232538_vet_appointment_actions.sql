-- Authorised vet actions on an existing booking. Existing RLS remains in force.
CREATE OR REPLACE FUNCTION public.change_my_vet_appointment(
  p_appointment_id uuid,
  p_expected_status text,
  p_expected_scheduled_at timestamptz,
  p_action text,
  p_scheduled_at timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_booking public.vet_appointments%ROWTYPE;
  v_status text;
  v_time timestamptz;
  v_subject text;
  v_message text;
  v_notification_queued boolean := true;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.veterinarian_profiles
    WHERE user_id = v_actor AND verification_status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Approved veterinarian required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_booking FROM public.vet_appointments
    WHERE id = p_appointment_id AND veterinarian_user_id = v_actor
    FOR UPDATE;
  IF NOT FOUND OR NOT public.vet_has_farm_access(v_booking.farm_id, v_actor) THEN
    RAISE EXCEPTION 'Appointment unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_booking.status IS DISTINCT FROM p_expected_status
    OR v_booking.scheduled_at IS DISTINCT FROM p_expected_scheduled_at THEN
    RAISE EXCEPTION 'Appointment changed; reload before retrying' USING ERRCODE = '40001';
  END IF;
  IF v_booking.status NOT IN ('SCHEDULED', 'CONFIRMED') THEN
    RAISE EXCEPTION 'Appointment is no longer editable' USING ERRCODE = '22023';
  END IF;

  v_status := v_booking.status;
  v_time := v_booking.scheduled_at;
  CASE p_action
    WHEN 'confirm' THEN
      IF v_status <> 'SCHEDULED' THEN
        RAISE EXCEPTION 'Only scheduled appointments can be confirmed' USING ERRCODE = '22023';
      END IF;
      v_status := 'CONFIRMED';
      v_subject := 'Appointment confirmed';
    WHEN 'cancel' THEN
      v_status := 'CANCELLED';
      v_subject := 'Appointment cancelled';
    WHEN 'reschedule' THEN
      IF p_scheduled_at IS NULL OR NOT pg_catalog.isfinite(p_scheduled_at)
        OR p_scheduled_at <= pg_catalog.clock_timestamp() OR p_scheduled_at = v_time THEN
        RAISE EXCEPTION 'Select a different future appointment time' USING ERRCODE = '22023';
      END IF;
      v_time := p_scheduled_at;
      v_subject := 'Appointment rescheduled';
    ELSE
      RAISE EXCEPTION 'Unknown appointment action' USING ERRCODE = '22023';
  END CASE;

  UPDATE public.vet_appointments
    SET status = v_status, scheduled_at = v_time, updated_at = pg_catalog.clock_timestamp()
    WHERE id = v_booking.id RETURNING * INTO v_booking;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment unavailable' USING ERRCODE = '42501';
  END IF;
  v_message := pg_catalog.format('The appointment "%s" has been %s. Appointment time: %s UTC. Status: %s.',
    v_booking.title,
    CASE p_action WHEN 'confirm' THEN 'confirmed' WHEN 'cancel' THEN 'cancelled' ELSE 'rescheduled' END,
    pg_catalog.to_char(v_booking.scheduled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI'),
    v_booking.status);
  -- A notification failure must not roll back a successfully changed booking.
  -- The locked snapshot check above prevents duplicate alerts on stale retries.
  BEGIN
    PERFORM public.raise_vet_alert(v_booking.farm_id, 'vet_appointment', v_subject, v_message);
  EXCEPTION WHEN OTHERS THEN
    v_notification_queued := false;
    RAISE WARNING 'Vet appointment alert could not be queued: %', SQLSTATE;
  END;
  RETURN pg_catalog.jsonb_build_object('id', v_booking.id, 'status', v_booking.status,
    'scheduled_at', v_booking.scheduled_at, 'notification_queued', v_notification_queued);
END;
$function$;

REVOKE ALL ON FUNCTION public.change_my_vet_appointment(uuid,text,timestamptz,text,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_my_vet_appointment(uuid,text,timestamptz,text,timestamptz) TO authenticated;

-- Farmer/system changes still notify the assigned vet. A vet is not sent a
-- second, self-directed notification when making their own appointment change.
CREATE OR REPLACE FUNCTION public.trg_vet_email_appointment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE e text; s text; b text; k text;
BEGIN
 IF new.veterinarian_user_id IS NULL THEN RETURN new; END IF;
 IF tg_op = 'UPDATE' AND auth.uid() = new.veterinarian_user_id THEN RETURN new; END IF;
 IF tg_op = 'INSERT' THEN
   e := 'vet_appointment_created'; s := 'New veterinary appointment';
   b := 'A veterinary appointment has been added to your DairiQ calendar. Open your Vet workspace to review the appointment details.';
   k := 'vet-appointment:' || new.id::text || ':created';
 ELSIF new.status IS DISTINCT FROM old.status OR new.scheduled_at IS DISTINCT FROM old.scheduled_at THEN
   e := 'vet_appointment_updated'; s := 'Veterinary appointment updated';
   b := 'An appointment assigned to you has been updated. Open your DairiQ Vet workspace to review the latest time and status.';
   k := 'vet-appointment:' || new.id::text || ':updated:' || coalesce(new.updated_at::text,'') || ':' || coalesce(new.status,'');
 ELSE RETURN new;
 END IF;
 PERFORM public.queue_vet_email_notification(new.veterinarian_user_id,e,s,b,k);
 RETURN new;
END;
$function$;
