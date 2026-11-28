/*
# Veterinary Phase 3b: server-side notifications for vet workflows

1. Purpose
- Alert farmers (farm members) when the veterinary state of their herd changes.
  Emails are sent by the EXISTING `send-alert-email` edge function; this migration only
  adds new alert types to the preferences table so farms can enable/disable them, and
  creates SECURITY DEFINER trigger functions (callable by the platform, not directly
  by clients) that invoke the existing notify logic when rows change.

2. New alert preference rows
- `vet_service_request` — a farmer's service request was accepted/declined, or a new
  request arrived for a vet.
- `vet_appointment` — an appointment was scheduled, rescheduled or cancelled.
- `vet_consultation_complete` — a consultation was completed and animal health records
  were updated automatically.
- `vet_withdrawal` — a milk/meat withdrawal period was registered for an animal.
- `vet_outbreak` — a disease incident was reported (or status changed).

3. How notification is triggered
- `notify_vet_event(p_farm_id, p_alert_type, p_subject, p_message)` is a SECURITY
  DEFINER function that logs into `alert_log` (same table the edge function uses) with
  status 'pending'. The existing edge function and admin surfaces already read/write
  `alert_log`; consult-completion and request/appointment updates call this helper
  from `save_vet_consultation` and from small DB triggers.
- Triggers are minimal: AFTER INSERT on vet_service_requests (notify the farm),
  AFTER UPDATE of status on vet_service_requests (notify the requester's farm when
  accepted/declined), AFTER INSERT on animal_disease_incidents (outbreak alert),
  AFTER UPDATE of status (under control/resolved), and AFTER INSERT on
  animal_withdrawal_periods (withdrawal alert).
  Appointment lifecycle alerts are emitted from the client via the same helper through
  `notify_vet_event` RPC wrapper `raise_vet_alert` restricted to farm/vet actors.
- `log_vet_audit` pattern reused: REVOKE EXECUTE FROM PUBLIC, grant to authenticated
  only where clients legitimately trigger alerts (raise_vet_alert for appointments).

4. Security
- All new functions SET search_path = public.
- `notify_vet_event` is SECURITY DEFINER but only inserts into alert_log; not directly
  callable by clients (revoked).
- `raise_vet_alert` validates the caller: must have farm access or be the vet for that
  farm (re-uses user_has_farm_access / vet_has_farm_access); allowed alert types are
  whitelisted to vet alert types only.
- No destructive changes; alert_preferences rows inserted ON CONFLICT DO NOTHING.
*/

INSERT INTO alert_preferences (farm_id, alert_type, enabled)
SELECT f.id, at.alert_type, true
FROM farms f
CROSS JOIN (VALUES
  ('vet_service_request'),
  ('vet_appointment'),
  ('vet_consultation_complete'),
  ('vet_withdrawal'),
  ('vet_outbreak')
) AS at(alert_type)
ON CONFLICT (farm_id, alert_type) DO NOTHING;

-- ── Core notifier (SECURITY DEFINER, not callable by clients) ────────────────

CREATE OR REPLACE FUNCTION notify_vet_event(
  p_farm_id uuid,
  p_alert_type text,
  p_subject text,
  p_message text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_farm_id IS NULL OR p_alert_type IS NULL OR p_subject IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO alert_log (farm_id, alert_type, subject, message, recipients, status)
  VALUES (
    p_farm_id,
    p_alert_type,
    left(p_subject, 200),
    left(p_message, 2000),
    '{}',
    'pending'
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_vet_event(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- ── Client-callable wrapper for appointment lifecycle + disease updates ──────

CREATE OR REPLACE FUNCTION raise_vet_alert(
  p_farm_id uuid,
  p_alert_type text,
  p_subject text,
  p_message text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed text[] := ARRAY[
    'vet_appointment',
    'vet_service_request',
    'vet_outbreak',
    'vet_consultation_complete',
    'vet_withdrawal'
  ];
BEGIN
  IF NOT (user_has_farm_access(p_farm_id) OR vet_has_farm_access(p_farm_id, auth.uid())) THEN
    RAISE EXCEPTION 'Not authorised to raise alerts for this farm';
  END IF;

  IF NOT (p_alert_type = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'Alert type not permitted';
  END IF;

  PERFORM notify_vet_event(p_farm_id, p_alert_type, p_subject, p_message);
END;
$$;

REVOKE EXECUTE ON FUNCTION raise_vet_alert(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION raise_vet_alert(uuid, text, text, text) TO authenticated;

-- ── Triggers: service requests ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION trg_vsr_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_vet_name text;
BEGIN
  SELECT full_name INTO v_vet_name FROM veterinarian_profiles WHERE user_id = NEW.veterinarian_user_id;

  IF TG_OP = 'INSERT' THEN
    PERFORM notify_vet_event(
      NEW.farm_id,
      'vet_service_request',
      'New veterinary service request',
      'A service request (' || NEW.service_type || ', ' || NEW.priority || ') has been raised for your farm.'
    );
  ELSIF TG_OP = 'UPDATE' AND NEW.status <> OLD.status THEN
    IF NEW.status IN ('ACCEPTED','DECLINED') THEN
      PERFORM notify_vet_event(
        NEW.farm_id,
        'vet_service_request',
        'Service request ' || lower(NEW.status),
        COALESCE(v_vet_name, 'The veterinarian') || ' has ' || lower(NEW.status) ||
          ' your service request.' || COALESCE(' Note: ' || NEW.response_note, '')
      );
    ELSIF NEW.status = 'COMPLETED' THEN
      PERFORM notify_vet_event(
        NEW.farm_id,
        'vet_service_request',
        'Service request completed',
        COALESCE(v_vet_name, 'The veterinarian') || ' has marked your service request as completed.'
      );
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS vsr_notify_trigger ON vet_service_requests;
CREATE TRIGGER vsr_notify_trigger
AFTER INSERT OR UPDATE OF status ON vet_service_requests
FOR EACH ROW EXECUTE FUNCTION trg_vsr_notify();

-- ── Triggers: withdrawal periods ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION trg_awp_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_animal text;
BEGIN
  SELECT a.tag || ' — ' || a.name INTO v_animal FROM animals a WHERE a.id = NEW.animal_id;

  PERFORM notify_vet_event(
    NEW.farm_id,
    'vet_withdrawal',
    NEW.withdrawal_type || ' withdrawal registered',
    v_animal || ' is under a ' || lower(NEW.withdrawal_type) ||
      ' withdrawal period until ' || NEW.ends_on::text ||
      ' (source: ' || lower(NEW.source_type) || ').'
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS awp_notify_trigger ON animal_withdrawal_periods;
CREATE TRIGGER awp_notify_trigger
AFTER INSERT ON animal_withdrawal_periods
FOR EACH ROW EXECUTE FUNCTION trg_awp_notify();

-- ── Triggers: disease incidents ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION trg_adi_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM notify_vet_event(
      NEW.farm_id,
      'vet_outbreak',
      'Disease incident reported: ' || NEW.disease_name,
      'A disease incident (' || NEW.severity || ') affecting ' || NEW.affected_count ||
        ' animal(s) has been reported on your farm.'
    );
  ELSIF TG_OP = 'UPDATE' AND NEW.status <> OLD.status THEN
    PERFORM notify_vet_event(
      NEW.farm_id,
      'vet_outbreak',
      'Disease incident ' || lower(NEW.status),
      'Incident "' || NEW.disease_name || '" is now ' || lower(NEW.status) || '.'
    );
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS adi_notify_trigger ON animal_disease_incidents;
CREATE TRIGGER adi_notify_trigger
AFTER INSERT OR UPDATE OF status ON animal_disease_incidents
FOR EACH ROW EXECUTE FUNCTION trg_adi_notify();
