-- review_driver_verification only ever set is_active = false (on REJECTED / SUSPENDED) and
-- otherwise left it alone. Combined with assign_order_to_driver, which requires both
-- verification_status = 'VERIFIED' AND is_active, a driver who was once rejected could
-- never become assignable again: reinstating and re-verifying produced a row that reads
-- VERIFIED but is permanently inactive. Verifying an approved driver must reactivate them.
CREATE OR REPLACE FUNCTION public.review_driver_verification(
  p_driver_id uuid,
  p_status text,
  p_notes text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL
)
RETURNS delivery_drivers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver delivery_drivers;
  v_previous text;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may verify a driver' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('VERIFIED', 'REJECTED', 'SUSPENDED', 'EXPIRED', 'PENDING_VERIFICATION') THEN
    RAISE EXCEPTION 'Unknown verification status' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_driver FROM delivery_drivers WHERE id = p_driver_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_status = 'REJECTED' AND nullif(btrim(coalesce(p_notes, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A reason is required when rejecting a driver' USING ERRCODE = '22023';
  END IF;

  v_previous := v_driver.verification_status;

  UPDATE delivery_drivers SET
    verification_status = p_status,
    verification_notes = nullif(btrim(coalesce(p_notes, '')), ''),
    verified_by = CASE WHEN p_status = 'VERIFIED' THEN auth.uid() ELSE verified_by END,
    verified_at = CASE WHEN p_status = 'VERIFIED' THEN now() ELSE verified_at END,
    verification_expires_at = CASE
      WHEN p_status = 'VERIFIED' THEN COALESCE(p_expires_at, now() + interval '1 year')
      WHEN p_status IN ('REJECTED', 'SUSPENDED', 'EXPIRED') THEN NULL
      ELSE verification_expires_at
    END,
    is_active = CASE
      WHEN p_status = 'VERIFIED' THEN true
      WHEN p_status IN ('REJECTED', 'SUSPENDED') THEN false
      ELSE is_active
    END,
    updated_at = now()
  WHERE id = p_driver_id
  RETURNING * INTO v_driver;

  PERFORM log_marketplace_audit(
    'DRIVER_VERIFICATION_CHANGED', 'delivery_driver', v_driver.id, NULL,
    jsonb_build_object('verification_status', v_previous),
    jsonb_build_object('verification_status', p_status),
    p_notes
  );

  RETURN v_driver;
END;
$function$;

REVOKE ALL ON FUNCTION public.review_driver_verification(uuid, text, text, timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_driver_verification(uuid, text, text, timestamptz)
  TO authenticated, service_role;
