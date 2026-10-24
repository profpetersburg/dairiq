-- Driver verification is the gate that lets a supplier assign a delivery at all
-- (assign_order_to_driver requires verification_status = 'VERIFIED'), but until now the
-- review function had no EXECUTE grant to authenticated and no screen that called it,
-- so a registered driver could never be verified. This adds the read side of that
-- workflow. Authorisation is the is_platform_admin() guard inside the function, matching
-- compute_settlement / verify_payout_account / issue_marketplace_refund.

CREATE OR REPLACE FUNCTION public.marketplace_driver_review_queue(p_status text DEFAULT NULL)
RETURNS TABLE (
  driver_id uuid,
  full_name text,
  phone text,
  email text,
  id_number text,
  licence_number text,
  vehicle_type text,
  vehicle_registration text,
  vehicle_capacity_kg numeric,
  base_town text,
  base_county text,
  onboarding_route text,
  verification_status text,
  verification_notes text,
  verification_expires_at timestamptz,
  verified_at timestamptz,
  availability text,
  is_active boolean,
  completed_deliveries integer,
  rating_avg numeric,
  rating_count integer,
  accepts_location_tracking boolean,
  linked_suppliers bigint,
  has_open_assignment boolean,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may review drivers' USING ERRCODE = '42501';
  END IF;

  IF p_status IS NOT NULL
     AND p_status NOT IN ('PENDING_VERIFICATION','VERIFIED','REJECTED','SUSPENDED','EXPIRED') THEN
    RAISE EXCEPTION 'Unknown verification status' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    d.id, d.full_name, d.phone, d.email, d.id_number, d.licence_number,
    d.vehicle_type, d.vehicle_registration, d.vehicle_capacity_kg,
    d.base_town, d.base_county, d.onboarding_route,
    d.verification_status, d.verification_notes, d.verification_expires_at,
    d.verified_at, d.availability, d.is_active, d.completed_deliveries,
    d.rating_avg, d.rating_count, d.accepts_location_tracking,
    (SELECT count(*) FROM supplier_driver_relationships r
      WHERE r.driver_id = d.id AND r.status = 'ACTIVE'),
    EXISTS (SELECT 1 FROM delivery_assignments a
      WHERE a.driver_id = d.id
        AND a.status IN ('ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED')),
    d.created_at, d.updated_at
  FROM delivery_drivers d
  WHERE p_status IS NULL OR d.verification_status = p_status
  ORDER BY
    CASE d.verification_status
      WHEN 'PENDING_VERIFICATION' THEN 0
      WHEN 'VERIFIED' THEN 1
      WHEN 'EXPIRED' THEN 2
      WHEN 'SUSPENDED' THEN 3
      ELSE 4
    END,
    d.created_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.marketplace_driver_review_queue(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketplace_driver_review_queue(text) TO authenticated, service_role;

-- The review function itself was unreachable: no grant to authenticated, so the review
-- screen could not call it. Re-grant, keeping the in-function guard as the control.
REVOKE ALL ON FUNCTION public.review_driver_verification(uuid, text, text, timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_driver_verification(uuid, text, text, timestamptz)
  TO authenticated, service_role;

CREATE INDEX IF NOT EXISTS idx_delivery_drivers_pending
  ON public.delivery_drivers (created_at DESC)
  WHERE verification_status = 'PENDING_VERIFICATION';
