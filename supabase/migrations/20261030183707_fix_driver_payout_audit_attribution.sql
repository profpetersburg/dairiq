/*
# Correct the audit attribution on driver payout decisions

## Plain-English explanation

The driver payout decision function writes an entry to the marketplace audit
trail. The previous version of that function passed the driver's identifier into
the audit entry's "supplier" field. A driver is not a supplier, so staff reading
the audit log would see a driver's id where a supplier was expected, which is
misleading when investigating a payout.

This migration replaces that one function so the audit entry for a driver payout
leaves the supplier field empty, as it should for something that is not a
supplier event. Nothing else changes.

## What changes

- `public.process_driver_payout(p_request_id, p_status, p_admin_notes)` is
  replaced. The staff check, the validation, the status update, and the audit
  entry all stay the same, except that the audit entry's supplier field is now
  empty for a driver payout.

## Tables and columns

No table or column is created, dropped, or altered.

## Security changes

None. The function keeps `SECURITY DEFINER`, the explicit `search_path`, and the
`is_platform_admin()` gate. Privileges are re-stated for clarity and are
unchanged: `EXECUTE` for `authenticated` and `service_role` only.

## Notes

1. Safe to re-run; the function is dropped before it is created.
2. No data is modified by this migration.
*/

DROP FUNCTION IF EXISTS public.process_driver_payout(uuid, text, text);

CREATE FUNCTION public.process_driver_payout(
  p_request_id uuid,
  p_status text,
  p_admin_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_request driver_payout_requests%ROWTYPE;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform staff may process payout requests.'
      USING ERRCODE = '42501';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('APPROVED', 'PAID', 'FAILED', 'REJECTED') THEN
    RAISE EXCEPTION 'Invalid payout status.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_request FROM driver_payout_requests WHERE id = p_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout request not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_request.status IN ('PAID', 'REJECTED') THEN
    RAISE EXCEPTION 'This payout request has already been % and cannot be changed.',
      lower(v_request.status) USING ERRCODE = '22023';
  END IF;

  UPDATE driver_payout_requests
  SET status = p_status,
      admin_notes = COALESCE(p_admin_notes, admin_notes),
      processed_by = auth.uid(),
      processed_at = now(),
      updated_at = now()
  WHERE id = p_request_id;

  -- A driver payout is not a supplier event, so the audit entry leaves the
  -- supplier field empty and records the driver in the new-value payload.
  PERFORM log_marketplace_audit(
    'DRIVER_PAYOUT_' || p_status,
    'driver_payout_request',
    p_request_id,
    NULL,
    to_jsonb(v_request),
    jsonb_build_object('status', p_status, 'admin_notes', p_admin_notes,
                       'driver_id', v_request.driver_id),
    NULL
  );

  RETURN p_request_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.process_driver_payout(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_driver_payout(uuid, text, text) TO authenticated, service_role;
