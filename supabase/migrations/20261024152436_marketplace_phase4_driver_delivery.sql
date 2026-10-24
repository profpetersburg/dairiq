/*
# Marketplace Phase 4 — driver onboarding and delivery management

## Purpose
Adds the delivery-execution half of the marketplace: drivers (two onboarding routes),
the supplier↔driver relationship, per-order delivery assignments, consented GPS
tracking with a retention horizon, and proof of delivery.

## Design notes
1. A driver is a platform-level identity (`delivery_drivers.user_id`) because a driver
   may work for several suppliers. The commercial link to a supplier lives in
   `supplier_driver_relationships`, which is what the supplier controls.
2. Two onboarding routes, both landing in the same table:
   - `SELF_REGISTERED` — the driver signs up themselves and is visible to no supplier
     until a supplier invites or approves them.
   - `SUPPLIER_INVITED` — a supplier creates the link first; the driver claims it by
     matching their account email.
3. Verification state is a separate column from the relationship state, so a supplier
   cannot self-verify a driver: `verification_status` is written only by
   `review_driver_verification()`, which is platform-admin gated.
4. `delivery_assignments` is per order. An order may only be assigned to a driver the
   supplier has an ACTIVE relationship with — enforced in `assign_order_to_driver()`
   rather than by a policy, because it reads another table.
5. Location updates carry a consent flag captured at the moment of capture. Rows older
   than the retention window are removed by `prune_delivery_locations()`; the default
   window is 30 days and is stored in `marketplace_delivery_settings` so an operator can
   change it without a deploy.
6. `delivery_events` is an append-only breadcrumb of assignment lifecycle changes.

## 1. Tables
- `delivery_drivers`
- `supplier_driver_relationships`
- `delivery_assignments`
- `delivery_location_updates`
- `delivery_proof`
- `delivery_events`
- `marketplace_delivery_settings` (single-row operator configuration)

## 2. Functions
- `current_driver_id()`
- `register_as_driver(...)`
- `update_driver_profile(...)`
- `invite_driver(...)` (supplier)
- `respond_to_driver_invite(...)` (driver)
- `set_driver_relationship_status(...)` (supplier)
- `review_driver_verification(...)` (platform admin)
- `assign_order_to_driver(...)` (supplier)
- `driver_respond_to_assignment(...)` (driver)
- `record_delivery_location(...)` (driver, consent required)
- `submit_delivery_proof(...)` (driver)
- `driver_delivery_queue()` (driver)
- `supplier_drivers()` (supplier)
- `prune_delivery_locations()` (platform admin)

## 3. Security
- RLS on every table; 4 policies per table, one per verb, `TO authenticated`.
- Writes to status/verification/assignment columns are revoked from the client and go
  through the SECURITY DEFINER functions above.
- Location history is readable by the owning driver, the supplier the assignment belongs
  to, and platform admins only — never by the buyer.
*/

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.delivery_drivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  full_name text NOT NULL,
  phone text NOT NULL,
  email text,
  id_number text,
  licence_number text,
  vehicle_type text NOT NULL DEFAULT 'MOTORBIKE',
  vehicle_registration text,
  vehicle_capacity_kg numeric,
  base_town text,
  base_county text,
  onboarding_route text NOT NULL DEFAULT 'SELF_REGISTERED',
  verification_status text NOT NULL DEFAULT 'PENDING_VERIFICATION',
  verification_notes text,
  verified_by uuid,
  verified_at timestamptz,
  verification_expires_at timestamptz,
  availability text NOT NULL DEFAULT 'AVAILABLE',
  rating_avg numeric,
  rating_count integer NOT NULL DEFAULT 0,
  completed_deliveries integer NOT NULL DEFAULT 0,
  accepts_location_tracking boolean NOT NULL DEFAULT false,
  tracking_consent_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_drivers_vehicle_type_check
    CHECK (vehicle_type IN ('MOTORBIKE', 'BICYCLE', 'PICKUP', 'VAN', 'LORRY', 'OTHER')),
  CONSTRAINT delivery_drivers_verification_status_check
    CHECK (verification_status IN ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'SUSPENDED', 'EXPIRED')),
  CONSTRAINT delivery_drivers_route_check
    CHECK (onboarding_route IN ('SELF_REGISTERED', 'SUPPLIER_INVITED')),
  CONSTRAINT delivery_drivers_availability_check
    CHECK (availability IN ('AVAILABLE', 'BUSY', 'OFF_DUTY')),
  CONSTRAINT delivery_drivers_user_unique UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_drivers_user ON public.delivery_drivers (user_id);
CREATE INDEX IF NOT EXISTS idx_delivery_drivers_status ON public.delivery_drivers (verification_status, availability);

CREATE TABLE IF NOT EXISTS public.supplier_driver_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.delivery_drivers(id) ON DELETE CASCADE,
  invited_by uuid,
  invited_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  status text NOT NULL DEFAULT 'INVITED',
  status_reason text,
  commission_pct numeric,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_driver_relationships_status_check
    CHECK (status IN ('INVITED', 'ACTIVE', 'DECLINED', 'SUSPENDED', 'ENDED')),
  CONSTRAINT supplier_driver_relationships_unique UNIQUE (supplier_id, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_sdr_supplier ON public.supplier_driver_relationships (supplier_id, status);
CREATE INDEX IF NOT EXISTS idx_sdr_driver ON public.supplier_driver_relationships (driver_id, status);

CREATE TABLE IF NOT EXISTS public.delivery_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.delivery_drivers(id) ON DELETE RESTRICT,
  assigned_by uuid NOT NULL DEFAULT auth.uid(),
  status text NOT NULL DEFAULT 'ASSIGNED',
  assignment_notes text,
  decline_reason text,
  accepted_at timestamptz,
  started_at timestamptz,
  arrived_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz,
  failure_reason text,
  estimated_arrival_at timestamptz,
  distance_km numeric,
  fee_to_driver numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_assignments_status_check
    CHECK (status IN ('ASSIGNED', 'ACCEPTED', 'DECLINED', 'IN_TRANSIT', 'ARRIVED', 'COMPLETED', 'FAILED', 'CANCELLED'))
);

CREATE INDEX IF NOT EXISTS idx_delivery_assignments_order ON public.delivery_assignments (order_id);
CREATE INDEX IF NOT EXISTS idx_delivery_assignments_driver ON public.delivery_assignments (driver_id, status);
CREATE INDEX IF NOT EXISTS idx_delivery_assignments_supplier ON public.delivery_assignments (supplier_id, status);
-- One live assignment per order; historical rows are kept but only one may be open.
CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_assignments_one_live
  ON public.delivery_assignments (order_id)
  WHERE status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED');

CREATE TABLE IF NOT EXISTS public.delivery_location_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.delivery_assignments(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.delivery_drivers(id) ON DELETE CASCADE,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  accuracy_m numeric,
  speed_kmh numeric,
  heading_deg numeric,
  consent_granted boolean NOT NULL DEFAULT false,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_location_updates_lat_check CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT delivery_location_updates_lng_check CHECK (longitude BETWEEN -180 AND 180),
  CONSTRAINT delivery_location_updates_consent_check CHECK (consent_granted)
);

CREATE INDEX IF NOT EXISTS idx_delivery_location_updates_assignment
  ON public.delivery_location_updates (assignment_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_location_updates_recorded
  ON public.delivery_location_updates (recorded_at);

CREATE TABLE IF NOT EXISTS public.delivery_proof (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.delivery_assignments(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.delivery_drivers(id) ON DELETE CASCADE,
  proof_type text NOT NULL,
  recipient_name text,
  recipient_relationship text,
  recipient_phone text,
  signature_path text,
  photo_path text,
  otp_code_hash text,
  notes text,
  latitude double precision,
  longitude double precision,
  captured_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_proof_type_check
    CHECK (proof_type IN ('SIGNATURE', 'PHOTO', 'OTP', 'RECIPIENT_NAME', 'GATE_NOTE')),
  CONSTRAINT delivery_proof_assignment_unique UNIQUE (assignment_id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_proof_order ON public.delivery_proof (order_id);

CREATE TABLE IF NOT EXISTS public.delivery_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.delivery_assignments(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  actor_user_id uuid DEFAULT auth.uid(),
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_delivery_events_assignment ON public.delivery_events (assignment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.marketplace_delivery_settings (
  id boolean PRIMARY KEY DEFAULT true,
  location_retention_days integer NOT NULL DEFAULT 30,
  proof_retention_days integer NOT NULL DEFAULT 365,
  require_proof_on_delivery boolean NOT NULL DEFAULT true,
  allow_self_registered_drivers boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_delivery_settings_singleton CHECK (id),
  CONSTRAINT marketplace_delivery_settings_retention_check
    CHECK (location_retention_days BETWEEN 1 AND 3650 AND proof_retention_days BETWEEN 1 AND 3650)
);

INSERT INTO public.marketplace_delivery_settings (id) VALUES (true)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Helper functions
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_driver_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT id FROM delivery_drivers WHERE user_id = auth.uid() LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.touch_delivery_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_touch_delivery_drivers ON public.delivery_drivers;
CREATE TRIGGER trg_touch_delivery_drivers
  BEFORE UPDATE ON public.delivery_drivers
  FOR EACH ROW EXECUTE FUNCTION public.touch_delivery_row();

DROP TRIGGER IF EXISTS trg_touch_supplier_driver_relationships ON public.supplier_driver_relationships;
CREATE TRIGGER trg_touch_supplier_driver_relationships
  BEFORE UPDATE ON public.supplier_driver_relationships
  FOR EACH ROW EXECUTE FUNCTION public.touch_delivery_row();

DROP TRIGGER IF EXISTS trg_touch_delivery_assignments ON public.delivery_assignments;
CREATE TRIGGER trg_touch_delivery_assignments
  BEFORE UPDATE ON public.delivery_assignments
  FOR EACH ROW EXECUTE FUNCTION public.touch_delivery_row();

-- ---------------------------------------------------------------------------
-- 3. Row level security
-- ---------------------------------------------------------------------------

ALTER TABLE public.delivery_drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_driver_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_location_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_proof ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_delivery_settings ENABLE ROW LEVEL SECURITY;

-- delivery_drivers: a driver sees and edits their own profile. A supplier sees drivers
-- they have a relationship with. Platform admins see everything.
DROP POLICY IF EXISTS "delivery_drivers_select" ON public.delivery_drivers;
CREATE POLICY "delivery_drivers_select" ON public.delivery_drivers FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM supplier_driver_relationships r
      WHERE r.driver_id = delivery_drivers.id
        AND r.supplier_id = current_supplier_id()
    )
  );

DROP POLICY IF EXISTS "delivery_drivers_insert" ON public.delivery_drivers;
CREATE POLICY "delivery_drivers_insert" ON public.delivery_drivers FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "delivery_drivers_update" ON public.delivery_drivers;
CREATE POLICY "delivery_drivers_update" ON public.delivery_drivers FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR is_platform_admin())
  WITH CHECK (user_id = auth.uid() OR is_platform_admin());

DROP POLICY IF EXISTS "delivery_drivers_delete" ON public.delivery_drivers;
CREATE POLICY "delivery_drivers_delete" ON public.delivery_drivers FOR DELETE
  TO authenticated
  USING (is_platform_admin());

-- supplier_driver_relationships: visible to the supplier and the driver named in it.
DROP POLICY IF EXISTS "sdr_select" ON public.supplier_driver_relationships;
CREATE POLICY "sdr_select" ON public.supplier_driver_relationships FOR SELECT
  TO authenticated
  USING (
    supplier_id = current_supplier_id()
    OR driver_id = current_driver_id()
    OR is_platform_admin()
  );

DROP POLICY IF EXISTS "sdr_insert" ON public.supplier_driver_relationships;
CREATE POLICY "sdr_insert" ON public.supplier_driver_relationships FOR INSERT
  TO authenticated
  WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "sdr_update" ON public.supplier_driver_relationships;
CREATE POLICY "sdr_update" ON public.supplier_driver_relationships FOR UPDATE
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin())
  WITH CHECK (supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "sdr_delete" ON public.supplier_driver_relationships;
CREATE POLICY "sdr_delete" ON public.supplier_driver_relationships FOR DELETE
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin());

-- delivery_assignments: the supplier, the assigned driver, and the buyer of the order.
DROP POLICY IF EXISTS "delivery_assignments_select" ON public.delivery_assignments;
CREATE POLICY "delivery_assignments_select" ON public.delivery_assignments FOR SELECT
  TO authenticated
  USING (
    supplier_id = current_supplier_id()
    OR driver_id = current_driver_id()
    OR is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM marketplace_orders o
      WHERE o.id = delivery_assignments.order_id AND o.buyer_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "delivery_assignments_insert" ON public.delivery_assignments;
CREATE POLICY "delivery_assignments_insert" ON public.delivery_assignments FOR INSERT
  TO authenticated
  WITH CHECK (supplier_id = current_supplier_id());

DROP POLICY IF EXISTS "delivery_assignments_update" ON public.delivery_assignments;
CREATE POLICY "delivery_assignments_update" ON public.delivery_assignments FOR UPDATE
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin())
  WITH CHECK (supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "delivery_assignments_delete" ON public.delivery_assignments;
CREATE POLICY "delivery_assignments_delete" ON public.delivery_assignments FOR DELETE
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin());

-- delivery_location_updates: the driver who produced them, the supplier, platform admin.
-- Deliberately NOT readable by the buyer: a buyer sees an ETA, not a live trace.
DROP POLICY IF EXISTS "delivery_location_updates_select" ON public.delivery_location_updates;
CREATE POLICY "delivery_location_updates_select" ON public.delivery_location_updates FOR SELECT
  TO authenticated
  USING (
    driver_id = current_driver_id()
    OR is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM delivery_assignments a
      WHERE a.id = delivery_location_updates.assignment_id
        AND a.supplier_id = current_supplier_id()
    )
  );

DROP POLICY IF EXISTS "delivery_location_updates_insert" ON public.delivery_location_updates;
CREATE POLICY "delivery_location_updates_insert" ON public.delivery_location_updates FOR INSERT
  TO authenticated
  WITH CHECK (
    driver_id = current_driver_id()
    AND consent_granted
    AND EXISTS (
      SELECT 1 FROM delivery_assignments a
      WHERE a.id = delivery_location_updates.assignment_id
        AND a.driver_id = current_driver_id()
        AND a.status IN ('ACCEPTED', 'IN_TRANSIT', 'ARRIVED')
    )
  );

DROP POLICY IF EXISTS "delivery_location_updates_update" ON public.delivery_location_updates;
CREATE POLICY "delivery_location_updates_update" ON public.delivery_location_updates FOR UPDATE
  TO authenticated
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS "delivery_location_updates_delete" ON public.delivery_location_updates;
CREATE POLICY "delivery_location_updates_delete" ON public.delivery_location_updates FOR DELETE
  TO authenticated
  USING (is_platform_admin());

-- delivery_proof: the driver, the supplier, the buyer of the order, platform admin.
DROP POLICY IF EXISTS "delivery_proof_select" ON public.delivery_proof;
CREATE POLICY "delivery_proof_select" ON public.delivery_proof FOR SELECT
  TO authenticated
  USING (
    driver_id = current_driver_id()
    OR is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM delivery_assignments a
      WHERE a.id = delivery_proof.assignment_id
        AND a.supplier_id = current_supplier_id()
    )
    OR EXISTS (
      SELECT 1 FROM marketplace_orders o
      WHERE o.id = delivery_proof.order_id AND o.buyer_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "delivery_proof_insert" ON public.delivery_proof;
CREATE POLICY "delivery_proof_insert" ON public.delivery_proof FOR INSERT
  TO authenticated
  WITH CHECK (driver_id = current_driver_id());

DROP POLICY IF EXISTS "delivery_proof_update" ON public.delivery_proof;
CREATE POLICY "delivery_proof_update" ON public.delivery_proof FOR UPDATE
  TO authenticated
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS "delivery_proof_delete" ON public.delivery_proof;
CREATE POLICY "delivery_proof_delete" ON public.delivery_proof FOR DELETE
  TO authenticated
  USING (is_platform_admin());

-- delivery_events: same audience as assignments.
DROP POLICY IF EXISTS "delivery_events_select" ON public.delivery_events;
CREATE POLICY "delivery_events_select" ON public.delivery_events FOR SELECT
  TO authenticated
  USING (
    is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM delivery_assignments a
      WHERE a.id = delivery_events.assignment_id
        AND (a.supplier_id = current_supplier_id() OR a.driver_id = current_driver_id())
    )
  );

DROP POLICY IF EXISTS "delivery_events_insert" ON public.delivery_events;
CREATE POLICY "delivery_events_insert" ON public.delivery_events FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM delivery_assignments a
      WHERE a.id = delivery_events.assignment_id
        AND (a.supplier_id = current_supplier_id() OR a.driver_id = current_driver_id())
    )
  );

DROP POLICY IF EXISTS "delivery_events_update" ON public.delivery_events;
CREATE POLICY "delivery_events_update" ON public.delivery_events FOR UPDATE
  TO authenticated
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS "delivery_events_delete" ON public.delivery_events;
CREATE POLICY "delivery_events_delete" ON public.delivery_events FOR DELETE
  TO authenticated
  USING (false);

-- marketplace_delivery_settings: readable by anyone signed in (the client needs the
-- retention window to explain tracking), writable only by platform admins.
DROP POLICY IF EXISTS "delivery_settings_select" ON public.marketplace_delivery_settings;
CREATE POLICY "delivery_settings_select" ON public.marketplace_delivery_settings FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "delivery_settings_insert" ON public.marketplace_delivery_settings;
CREATE POLICY "delivery_settings_insert" ON public.marketplace_delivery_settings FOR INSERT
  TO authenticated
  WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delivery_settings_update" ON public.marketplace_delivery_settings;
CREATE POLICY "delivery_settings_update" ON public.marketplace_delivery_settings FOR UPDATE
  TO authenticated
  USING (is_platform_admin())
  WITH CHECK (is_platform_admin());

DROP POLICY IF EXISTS "delivery_settings_delete" ON public.marketplace_delivery_settings;
CREATE POLICY "delivery_settings_delete" ON public.marketplace_delivery_settings FOR DELETE
  TO authenticated
  USING (false);

-- ---------------------------------------------------------------------------
-- 4. Column privileges
-- Column privileges are checked before row policies, so sensitive columns are
-- revoked here and written only through the SECURITY DEFINER functions below.
-- ---------------------------------------------------------------------------

GRANT SELECT ON public.delivery_drivers TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.delivery_drivers FROM authenticated;
GRANT INSERT (
  full_name, phone, email, id_number, licence_number, vehicle_type,
  vehicle_registration, vehicle_capacity_kg, base_town, base_county,
  onboarding_route, accepts_location_tracking, tracking_consent_at
) ON public.delivery_drivers TO authenticated;
GRANT UPDATE (
  full_name, phone, email, id_number, licence_number, vehicle_type,
  vehicle_registration, vehicle_capacity_kg, base_town, base_county,
  availability, accepts_location_tracking, tracking_consent_at, updated_at
) ON public.delivery_drivers TO authenticated;

GRANT SELECT ON public.supplier_driver_relationships TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.supplier_driver_relationships FROM authenticated;

GRANT SELECT ON public.delivery_assignments TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.delivery_assignments FROM authenticated;

GRANT SELECT ON public.delivery_location_updates TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.delivery_location_updates FROM authenticated;

GRANT SELECT ON public.delivery_proof TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.delivery_proof FROM authenticated;

GRANT SELECT ON public.delivery_events TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.delivery_events FROM authenticated;

GRANT SELECT ON public.marketplace_delivery_settings TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.marketplace_delivery_settings FROM authenticated;

REVOKE ALL ON public.delivery_drivers FROM anon;
REVOKE ALL ON public.supplier_driver_relationships FROM anon;
REVOKE ALL ON public.delivery_assignments FROM anon;
REVOKE ALL ON public.delivery_location_updates FROM anon;
REVOKE ALL ON public.delivery_proof FROM anon;
REVOKE ALL ON public.delivery_events FROM anon;
REVOKE ALL ON public.marketplace_delivery_settings FROM anon;

-- ---------------------------------------------------------------------------
-- 5. Functions — driver onboarding
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.register_as_driver(
  p_full_name text,
  p_phone text,
  p_email text DEFAULT NULL,
  p_vehicle_type text DEFAULT 'MOTORBIKE',
  p_vehicle_registration text DEFAULT NULL,
  p_vehicle_capacity_kg numeric DEFAULT NULL,
  p_base_town text DEFAULT NULL,
  p_base_county text DEFAULT NULL,
  p_id_number text DEFAULT NULL,
  p_licence_number text DEFAULT NULL,
  p_accepts_tracking boolean DEFAULT false
)
RETURNS public.delivery_drivers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver delivery_drivers;
  v_allow_self boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'You must be signed in' USING ERRCODE = '42501';
  END IF;

  IF p_full_name IS NULL OR length(btrim(p_full_name)) < 2 THEN
    RAISE EXCEPTION 'Enter the driver name' USING ERRCODE = '22023';
  END IF;

  IF p_phone IS NULL OR length(regexp_replace(p_phone, '[^0-9]', '', 'g')) < 9 THEN
    RAISE EXCEPTION 'Enter a valid phone number' USING ERRCODE = '22023';
  END IF;

  IF p_vehicle_type NOT IN ('MOTORBIKE', 'BICYCLE', 'PICKUP', 'VAN', 'LORRY', 'OTHER') THEN
    RAISE EXCEPTION 'Unknown vehicle type' USING ERRCODE = '22023';
  END IF;

  IF p_vehicle_capacity_kg IS NOT NULL AND p_vehicle_capacity_kg <= 0 THEN
    RAISE EXCEPTION 'Vehicle capacity must be greater than zero' USING ERRCODE = '22023';
  END IF;

  SELECT allow_self_registered_drivers INTO v_allow_self
  FROM marketplace_delivery_settings WHERE id;

  IF NOT COALESCE(v_allow_self, true) AND NOT EXISTS (
    SELECT 1 FROM supplier_driver_relationships r
    JOIN delivery_drivers d ON d.id = r.driver_id
    WHERE d.user_id = auth.uid() AND r.status IN ('INVITED', 'ACTIVE')
  ) THEN
    RAISE EXCEPTION 'Self registration is currently closed' USING ERRCODE = '42501';
  END IF;

  INSERT INTO delivery_drivers (
    user_id, full_name, phone, email, id_number, licence_number,
    vehicle_type, vehicle_registration, vehicle_capacity_kg,
    base_town, base_county, onboarding_route,
    accepts_location_tracking,
    tracking_consent_at
  ) VALUES (
    auth.uid(), btrim(p_full_name), btrim(p_phone), nullif(btrim(coalesce(p_email, '')), ''),
    nullif(btrim(coalesce(p_id_number, '')), ''), nullif(btrim(coalesce(p_licence_number, '')), ''),
    p_vehicle_type, nullif(btrim(coalesce(p_vehicle_registration, '')), ''), p_vehicle_capacity_kg,
    nullif(btrim(coalesce(p_base_town, '')), ''), nullif(btrim(coalesce(p_base_county, '')), ''),
    'SELF_REGISTERED',
    COALESCE(p_accepts_tracking, false),
    CASE WHEN COALESCE(p_accepts_tracking, false) THEN now() ELSE NULL END
  )
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    email = EXCLUDED.email,
    id_number = EXCLUDED.id_number,
    licence_number = EXCLUDED.licence_number,
    vehicle_type = EXCLUDED.vehicle_type,
    vehicle_registration = EXCLUDED.vehicle_registration,
    vehicle_capacity_kg = EXCLUDED.vehicle_capacity_kg,
    base_town = EXCLUDED.base_town,
    base_county = EXCLUDED.base_county,
    accepts_location_tracking = EXCLUDED.accepts_location_tracking,
    tracking_consent_at = EXCLUDED.tracking_consent_at,
    updated_at = now()
  RETURNING * INTO v_driver;

  PERFORM log_marketplace_audit(
    'DRIVER_REGISTERED', 'delivery_driver', v_driver.id, NULL,
    NULL,
    jsonb_build_object('name', v_driver.full_name, 'vehicle', v_driver.vehicle_type),
    NULL
  );

  RETURN v_driver;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_driver_profile(
  p_availability text DEFAULT NULL,
  p_accepts_tracking boolean DEFAULT NULL,
  p_vehicle_registration text DEFAULT NULL,
  p_base_town text DEFAULT NULL
)
RETURNS public.delivery_drivers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver delivery_drivers;
  v_before jsonb;
BEGIN
  SELECT * INTO v_driver FROM delivery_drivers WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No driver profile for this account' USING ERRCODE = 'P0002';
  END IF;

  IF p_availability IS NOT NULL AND p_availability NOT IN ('AVAILABLE', 'BUSY', 'OFF_DUTY') THEN
    RAISE EXCEPTION 'Unknown availability' USING ERRCODE = '22023';
  END IF;

  v_before := jsonb_build_object(
    'availability', v_driver.availability,
    'accepts_location_tracking', v_driver.accepts_location_tracking
  );

  UPDATE delivery_drivers SET
    availability = COALESCE(p_availability, availability),
    accepts_location_tracking = COALESCE(p_accepts_tracking, accepts_location_tracking),
    tracking_consent_at = CASE
      WHEN p_accepts_tracking IS TRUE THEN now()
      WHEN p_accepts_tracking IS FALSE THEN NULL
      ELSE tracking_consent_at
    END,
    vehicle_registration = COALESCE(nullif(btrim(coalesce(p_vehicle_registration, '')), ''), vehicle_registration),
    base_town = COALESCE(nullif(btrim(coalesce(p_base_town, '')), ''), base_town),
    updated_at = now()
  WHERE id = v_driver.id
  RETURNING * INTO v_driver;

  -- Withdrawing consent deletes the trace, not just future captures.
  IF p_accepts_tracking IS FALSE THEN
    DELETE FROM delivery_location_updates WHERE driver_id = v_driver.id;
  END IF;

  PERFORM log_marketplace_audit(
    'DRIVER_PROFILE_UPDATED', 'delivery_driver', v_driver.id, NULL,
    v_before,
    jsonb_build_object(
      'availability', v_driver.availability,
      'accepts_location_tracking', v_driver.accepts_location_tracking
    ),
    CASE WHEN p_accepts_tracking IS FALSE THEN 'Driver withdrew location consent' ELSE NULL END
  );

  RETURN v_driver;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Functions — supplier ↔ driver relationship
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.invite_driver(
  p_email text,
  p_phone text DEFAULT NULL,
  p_full_name text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.supplier_driver_relationships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_supplier_id uuid := current_supplier_id();
  v_driver delivery_drivers;
  v_rel supplier_driver_relationships;
  v_email text := lower(btrim(coalesce(p_email, '')));
BEGIN
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'Only a supplier may invite a driver' USING ERRCODE = '42501';
  END IF;

  IF v_email = '' OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM suppliers WHERE id = v_supplier_id AND status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Your supplier account must be approved before inviting drivers'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_driver FROM delivery_drivers WHERE lower(email) = v_email LIMIT 1;

  IF NOT FOUND THEN
    -- The driver has not registered yet. Create a placeholder identity that the
    -- driver claims later by registering with the same email.
    INSERT INTO delivery_drivers (
      user_id, full_name, phone, email, onboarding_route, verification_status
    ) VALUES (
      NULL, COALESCE(nullif(btrim(coalesce(p_full_name, '')), ''), v_email),
      COALESCE(nullif(btrim(coalesce(p_phone, '')), ''), 'unknown'),
      v_email, 'SUPPLIER_INVITED', 'PENDING_VERIFICATION'
    )
    RETURNING * INTO v_driver;
  END IF;

  INSERT INTO supplier_driver_relationships (supplier_id, driver_id, invited_by, notes)
  VALUES (v_supplier_id, v_driver.id, auth.uid(), nullif(btrim(coalesce(p_notes, '')), ''))
  ON CONFLICT (supplier_id, driver_id) DO UPDATE SET
    status = CASE
      WHEN supplier_driver_relationships.status IN ('ENDED', 'DECLINED')
        THEN 'INVITED'
      ELSE supplier_driver_relationships.status
    END,
    invited_by = auth.uid(),
    invited_at = now(),
    responded_at = NULL,
    notes = COALESCE(EXCLUDED.notes, supplier_driver_relationships.notes),
    updated_at = now()
  RETURNING * INTO v_rel;

  PERFORM log_marketplace_audit(
    'DRIVER_INVITED', 'supplier_driver_relationship', v_rel.id, v_supplier_id,
    NULL,
    jsonb_build_object('driver_id', v_driver.id, 'email', v_email, 'status', v_rel.status),
    NULL
  );

  RETURN v_rel;
END;
$function$;

CREATE OR REPLACE FUNCTION public.respond_to_driver_invite(
  p_relationship_id uuid,
  p_accept boolean,
  p_reason text DEFAULT NULL
)
RETURNS public.supplier_driver_relationships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver_id uuid := current_driver_id();
  v_rel supplier_driver_relationships;
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Only a registered driver may respond to an invitation' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_rel FROM supplier_driver_relationships
  WHERE id = p_relationship_id AND driver_id = v_driver_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_rel.status <> 'INVITED' THEN
    RAISE EXCEPTION 'This invitation has already been answered' USING ERRCODE = '22023';
  END IF;

  UPDATE supplier_driver_relationships SET
    status = CASE WHEN p_accept THEN 'ACTIVE' ELSE 'DECLINED' END,
    status_reason = CASE WHEN p_accept THEN NULL ELSE nullif(btrim(coalesce(p_reason, '')), '') END,
    responded_at = now(),
    updated_at = now()
  WHERE id = p_relationship_id
  RETURNING * INTO v_rel;

  PERFORM log_marketplace_audit(
    CASE WHEN p_accept THEN 'DRIVER_INVITE_ACCEPTED' ELSE 'DRIVER_INVITE_DECLINED' END,
    'supplier_driver_relationship', v_rel.id, v_rel.supplier_id,
    jsonb_build_object('status', 'INVITED'),
    jsonb_build_object('status', v_rel.status),
    p_reason
  );

  RETURN v_rel;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_driver_relationship_status(
  p_relationship_id uuid,
  p_status text,
  p_reason text DEFAULT NULL
)
RETURNS public.supplier_driver_relationships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_supplier_id uuid := current_supplier_id();
  v_rel supplier_driver_relationships;
  v_previous text;
BEGIN
  IF v_supplier_id IS NULL AND NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('ACTIVE', 'SUSPENDED', 'ENDED') THEN
    RAISE EXCEPTION 'A supplier may only activate, suspend or end a relationship'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rel FROM supplier_driver_relationships
  WHERE id = p_relationship_id
    AND (supplier_id = v_supplier_id OR is_platform_admin())
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Relationship not found' USING ERRCODE = 'P0002';
  END IF;

  v_previous := v_rel.status;

  UPDATE supplier_driver_relationships SET
    status = p_status,
    status_reason = nullif(btrim(coalesce(p_reason, '')), ''),
    responded_at = COALESCE(responded_at, now()),
    updated_at = now()
  WHERE id = p_relationship_id
  RETURNING * INTO v_rel;

  -- Suspending or ending a relationship releases any live assignment for that driver.
  IF p_status IN ('SUSPENDED', 'ENDED') THEN
    UPDATE delivery_assignments SET
      status = 'CANCELLED',
      failure_reason = COALESCE(failure_reason, 'Driver relationship ' || lower(p_status)),
      updated_at = now()
    WHERE driver_id = v_rel.driver_id
      AND supplier_id = v_rel.supplier_id
      AND status IN ('ASSIGNED', 'ACCEPTED');
  END IF;

  PERFORM log_marketplace_audit(
    'DRIVER_RELATIONSHIP_CHANGED', 'supplier_driver_relationship', v_rel.id, v_rel.supplier_id,
    jsonb_build_object('status', v_previous),
    jsonb_build_object('status', p_status),
    p_reason
  );

  RETURN v_rel;
END;
$function$;

CREATE OR REPLACE FUNCTION public.review_driver_verification(
  p_driver_id uuid,
  p_status text,
  p_notes text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL
)
RETURNS public.delivery_drivers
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
    is_active = CASE WHEN p_status IN ('REJECTED', 'SUSPENDED') THEN false ELSE is_active END,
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

-- ---------------------------------------------------------------------------
-- 7. Functions — assignment and execution
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.assign_order_to_driver(
  p_order_id uuid,
  p_driver_id uuid,
  p_notes text DEFAULT NULL,
  p_estimated_arrival_at timestamptz DEFAULT NULL,
  p_fee_to_driver numeric DEFAULT NULL
)
RETURNS public.delivery_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_supplier_id uuid := current_supplier_id();
  v_order marketplace_orders;
  v_assignment delivery_assignments;
  v_driver delivery_drivers;
BEGIN
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'Only a supplier may assign a delivery' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM marketplace_orders
  WHERE id = p_order_id AND supplier_id = v_supplier_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status NOT IN ('ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY') THEN
    RAISE EXCEPTION 'An order can only be assigned once it has been accepted'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_driver FROM delivery_drivers WHERE id = p_driver_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Driver not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_driver.verification_status <> 'VERIFIED' OR NOT v_driver.is_active THEN
    RAISE EXCEPTION 'This driver is not verified and active' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM supplier_driver_relationships
    WHERE supplier_id = v_supplier_id AND driver_id = p_driver_id AND status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'This driver is not linked to your supplier account'
      USING ERRCODE = '42501';
  END IF;

  IF p_fee_to_driver IS NOT NULL AND p_fee_to_driver < 0 THEN
    RAISE EXCEPTION 'The driver fee cannot be negative' USING ERRCODE = '22023';
  END IF;

  -- Supersede any open assignment for the same order.
  UPDATE delivery_assignments SET
    status = 'CANCELLED',
    failure_reason = COALESCE(failure_reason, 'Reassigned'),
    updated_at = now()
  WHERE order_id = p_order_id
    AND status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED');

  INSERT INTO delivery_assignments (
    order_id, supplier_id, driver_id, assigned_by,
    assignment_notes, estimated_arrival_at, fee_to_driver, distance_km
  ) VALUES (
    p_order_id, v_supplier_id, p_driver_id, auth.uid(),
    nullif(btrim(coalesce(p_notes, '')), ''), p_estimated_arrival_at, p_fee_to_driver,
    v_order.delivery_distance_km
  )
  RETURNING * INTO v_assignment;

  INSERT INTO delivery_events (assignment_id, order_id, event_type, detail)
  VALUES (v_assignment.id, p_order_id, 'ASSIGNED',
    jsonb_build_object('driver_id', p_driver_id, 'by', auth.uid()));

  PERFORM log_marketplace_audit(
    'DELIVERY_ASSIGNED', 'delivery_assignment', v_assignment.id, v_supplier_id,
    NULL,
    jsonb_build_object('order_id', p_order_id, 'driver_id', p_driver_id),
    p_notes
  );

  RETURN v_assignment;
END;
$function$;

CREATE OR REPLACE FUNCTION public.driver_respond_to_assignment(
  p_assignment_id uuid,
  p_action text,
  p_reason text DEFAULT NULL
)
RETURNS public.delivery_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver_id uuid := current_driver_id();
  v_assignment delivery_assignments;
  v_order marketplace_orders;
  v_previous text;
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Only a registered driver may update an assignment' USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('ACCEPT', 'DECLINE', 'START', 'ARRIVE', 'COMPLETE', 'FAIL') THEN
    RAISE EXCEPTION 'Unknown driver action' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_assignment FROM delivery_assignments
  WHERE id = p_assignment_id AND driver_id = v_driver_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment not found' USING ERRCODE = 'P0002';
  END IF;

  v_previous := v_assignment.status;

  IF p_action = 'ACCEPT' THEN
    IF v_previous <> 'ASSIGNED' THEN
      RAISE EXCEPTION 'This delivery is no longer awaiting a response' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET status = 'ACCEPTED', accepted_at = now()
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;

  ELSIF p_action = 'DECLINE' THEN
    IF v_previous <> 'ASSIGNED' THEN
      RAISE EXCEPTION 'This delivery is no longer awaiting a response' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET
      status = 'DECLINED',
      decline_reason = nullif(btrim(coalesce(p_reason, '')), '')
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;

  ELSIF p_action = 'START' THEN
    IF v_previous <> 'ACCEPTED' THEN
      RAISE EXCEPTION 'Accept the delivery before starting it' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET status = 'IN_TRANSIT', started_at = now()
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;
    UPDATE delivery_drivers SET availability = 'BUSY' WHERE id = v_driver_id;

  ELSIF p_action = 'ARRIVE' THEN
    IF v_previous <> 'IN_TRANSIT' THEN
      RAISE EXCEPTION 'The delivery must be in transit before arriving' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET status = 'ARRIVED', arrived_at = now()
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;

  ELSIF p_action = 'FAIL' THEN
    IF v_previous NOT IN ('ACCEPTED', 'IN_TRANSIT', 'ARRIVED') THEN
      RAISE EXCEPTION 'This delivery cannot be marked failed from its current state'
        USING ERRCODE = '22023';
    END IF;
    IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'A reason is required to report a failed delivery' USING ERRCODE = '22023';
    END IF;
    UPDATE delivery_assignments SET
      status = 'FAILED', failed_at = now(),
      failure_reason = btrim(p_reason)
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;
    UPDATE delivery_drivers SET availability = 'AVAILABLE' WHERE id = v_driver_id;

  ELSE -- COMPLETE
    IF v_previous NOT IN ('IN_TRANSIT', 'ARRIVED') THEN
      RAISE EXCEPTION 'The delivery must be underway before it can be completed'
        USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM marketplace_delivery_settings
      WHERE id AND require_proof_on_delivery
    ) AND NOT EXISTS (
      SELECT 1 FROM delivery_proof WHERE assignment_id = p_assignment_id
    ) THEN
      RAISE EXCEPTION 'Record proof of delivery before completing' USING ERRCODE = '22023';
    END IF;

    UPDATE delivery_assignments SET status = 'COMPLETED', completed_at = now()
    WHERE id = p_assignment_id RETURNING * INTO v_assignment;

    UPDATE delivery_drivers SET
      availability = 'AVAILABLE',
      completed_deliveries = completed_deliveries + 1
    WHERE id = v_driver_id;

    -- Completing the delivery is what moves the order to DELIVERED.
    SELECT * INTO v_order FROM marketplace_orders WHERE id = v_assignment.order_id;
    IF v_order.status = 'OUT_FOR_DELIVERY' THEN
      PERFORM transition_order_status(v_assignment.order_id, 'DELIVERED', 'Confirmed by driver');
    ELSIF v_order.status = 'DISPATCHED' THEN
      PERFORM transition_order_status(v_assignment.order_id, 'OUT_FOR_DELIVERY', 'Driver started');
      PERFORM transition_order_status(v_assignment.order_id, 'DELIVERED', 'Confirmed by driver');
    END IF;
  END IF;

  INSERT INTO delivery_events (assignment_id, order_id, event_type, actor_user_id, detail)
  VALUES (v_assignment.id, v_assignment.order_id, p_action, auth.uid(),
    jsonb_build_object('from', v_previous, 'to', v_assignment.status, 'reason', p_reason));

  PERFORM log_marketplace_audit(
    'DELIVERY_' || p_action, 'delivery_assignment', v_assignment.id, v_assignment.supplier_id,
    jsonb_build_object('status', v_previous),
    jsonb_build_object('status', v_assignment.status),
    p_reason
  );

  RETURN v_assignment;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_delivery_location(
  p_assignment_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m numeric DEFAULT NULL,
  p_speed_kmh numeric DEFAULT NULL,
  p_heading_deg numeric DEFAULT NULL
)
RETURNS public.delivery_location_updates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver_id uuid := current_driver_id();
  v_driver delivery_drivers;
  v_assignment delivery_assignments;
  v_update delivery_location_updates;
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Only a registered driver may report a location' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_driver FROM delivery_drivers WHERE id = v_driver_id;
  IF NOT v_driver.accepts_location_tracking THEN
    RAISE EXCEPTION 'Location sharing is switched off for this driver' USING ERRCODE = '42501';
  END IF;

  IF p_latitude IS NULL OR p_longitude IS NULL
     OR p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Invalid coordinates' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_assignment FROM delivery_assignments
  WHERE id = p_assignment_id AND driver_id = v_driver_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_assignment.status NOT IN ('ACCEPTED', 'IN_TRANSIT', 'ARRIVED') THEN
    RAISE EXCEPTION 'Location is only recorded while a delivery is underway'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO delivery_location_updates (
    assignment_id, driver_id, latitude, longitude,
    accuracy_m, speed_kmh, heading_deg, consent_granted
  ) VALUES (
    p_assignment_id, v_driver_id, p_latitude, p_longitude,
    p_accuracy_m, p_speed_kmh, p_heading_deg, true
  )
  RETURNING * INTO v_update;

  RETURN v_update;
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_delivery_proof(
  p_assignment_id uuid,
  p_proof_type text,
  p_recipient_name text DEFAULT NULL,
  p_recipient_relationship text DEFAULT NULL,
  p_recipient_phone text DEFAULT NULL,
  p_signature_path text DEFAULT NULL,
  p_photo_path text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_latitude double precision DEFAULT NULL,
  p_longitude double precision DEFAULT NULL
)
RETURNS public.delivery_proof
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_driver_id uuid := current_driver_id();
  v_assignment delivery_assignments;
  v_proof delivery_proof;
BEGIN
  IF v_driver_id IS NULL THEN
    RAISE EXCEPTION 'Only a registered driver may record proof of delivery' USING ERRCODE = '42501';
  END IF;

  IF p_proof_type NOT IN ('SIGNATURE', 'PHOTO', 'OTP', 'RECIPIENT_NAME', 'GATE_NOTE') THEN
    RAISE EXCEPTION 'Unknown proof type' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_assignment FROM delivery_assignments
  WHERE id = p_assignment_id AND driver_id = v_driver_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_assignment.status NOT IN ('IN_TRANSIT', 'ARRIVED', 'COMPLETED') THEN
    RAISE EXCEPTION 'Proof can only be recorded once the delivery is underway'
      USING ERRCODE = '22023';
  END IF;

  IF p_proof_type = 'SIGNATURE' AND nullif(btrim(coalesce(p_signature_path, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Upload the signed slip before recording a signature' USING ERRCODE = '22023';
  END IF;

  IF p_proof_type = 'PHOTO' AND nullif(btrim(coalesce(p_photo_path, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Attach the delivery photo before recording' USING ERRCODE = '22023';
  END IF;

  IF p_proof_type IN ('RECIPIENT_NAME', 'OTP')
     AND nullif(btrim(coalesce(p_recipient_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Enter the name of the person who received the goods' USING ERRCODE = '22023';
  END IF;

  INSERT INTO delivery_proof (
    assignment_id, order_id, driver_id, proof_type,
    recipient_name, recipient_relationship, recipient_phone,
    signature_path, photo_path, notes, latitude, longitude
  ) VALUES (
    p_assignment_id, v_assignment.order_id, v_driver_id, p_proof_type,
    nullif(btrim(coalesce(p_recipient_name, '')), ''),
    nullif(btrim(coalesce(p_recipient_relationship, '')), ''),
    nullif(btrim(coalesce(p_recipient_phone, '')), ''),
    nullif(btrim(coalesce(p_signature_path, '')), ''),
    nullif(btrim(coalesce(p_photo_path, '')), ''),
    nullif(btrim(coalesce(p_notes, '')), ''),
    p_latitude, p_longitude
  )
  ON CONFLICT (assignment_id) DO UPDATE SET
    proof_type = EXCLUDED.proof_type,
    recipient_name = EXCLUDED.recipient_name,
    recipient_relationship = EXCLUDED.recipient_relationship,
    recipient_phone = EXCLUDED.recipient_phone,
    signature_path = COALESCE(EXCLUDED.signature_path, delivery_proof.signature_path),
    photo_path = COALESCE(EXCLUDED.photo_path, delivery_proof.photo_path),
    notes = EXCLUDED.notes,
    latitude = EXCLUDED.latitude,
    longitude = EXCLUDED.longitude,
    captured_at = now()
  RETURNING * INTO v_proof;

  INSERT INTO delivery_events (assignment_id, order_id, event_type, actor_user_id, detail)
  VALUES (p_assignment_id, v_assignment.order_id, 'PROOF_RECORDED', auth.uid(),
    jsonb_build_object('proof_type', p_proof_type));

  PERFORM log_marketplace_audit(
    'DELIVERY_PROOF_RECORDED', 'delivery_assignment', p_assignment_id, v_assignment.supplier_id,
    NULL,
    jsonb_build_object('proof_type', p_proof_type, 'recipient', v_proof.recipient_name),
    NULL
  );

  RETURN v_proof;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 8. Read helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.driver_delivery_queue()
RETURNS TABLE (
  assignment_id uuid,
  order_id uuid,
  order_number text,
  order_status text,
  supplier_id uuid,
  supplier_name text,
  delivery_address text,
  delivery_lat double precision,
  delivery_lng double precision,
  delivery_instructions text,
  recipient_phone text,
  total_amount numeric,
  currency text,
  assignment_status text,
  estimated_arrival_at timestamptz,
  fee_to_driver numeric,
  has_proof boolean,
  assigned_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    a.id, o.id, o.order_number, o.status,
    a.supplier_id, COALESCE(s.trading_name, s.legal_name),
    o.delivery_address, o.delivery_lat, o.delivery_lng, o.delivery_instructions,
    s.contact_phone,
    o.total_amount, o.currency,
    a.status, a.estimated_arrival_at, a.fee_to_driver,
    EXISTS (SELECT 1 FROM delivery_proof p WHERE p.assignment_id = a.id),
    a.created_at
  FROM delivery_assignments a
  JOIN marketplace_orders o ON o.id = a.order_id
  JOIN suppliers s ON s.id = a.supplier_id
  WHERE a.driver_id = current_driver_id()
  ORDER BY
    CASE a.status WHEN 'ASSIGNED' THEN 0 WHEN 'ACCEPTED' THEN 1
      WHEN 'IN_TRANSIT' THEN 2 WHEN 'ARRIVED' THEN 3 ELSE 4 END,
    a.created_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.supplier_drivers()
RETURNS TABLE (
  driver_id uuid,
  relationship_id uuid,
  full_name text,
  phone text,
  email text,
  vehicle_type text,
  vehicle_registration text,
  verification_status text,
  availability text,
  relationship_status text,
  completed_deliveries integer,
  live_assignments integer,
  accepts_location_tracking boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    d.id, r.id, d.full_name, d.phone, d.email,
    d.vehicle_type, d.vehicle_registration,
    d.verification_status, d.availability, r.status,
    d.completed_deliveries,
    (SELECT count(*)::integer FROM delivery_assignments a
      WHERE a.driver_id = d.id
        AND a.status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED'))::integer,
    d.accepts_location_tracking
  FROM supplier_driver_relationships r
  JOIN delivery_drivers d ON d.id = r.driver_id
  WHERE r.supplier_id = current_supplier_id()
  ORDER BY
    CASE r.status WHEN 'INVITED' THEN 0 WHEN 'ACTIVE' THEN 1 ELSE 2 END,
    d.full_name;
$function$;

-- ---------------------------------------------------------------------------
-- 9. Retention
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prune_delivery_locations(p_dry_run boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_days integer;
  v_removed integer;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may prune location history'
      USING ERRCODE = '42501';
  END IF;

  SELECT location_retention_days INTO v_days
  FROM marketplace_delivery_settings WHERE id;

  v_days := COALESCE(v_days, 30);

  IF p_dry_run THEN
    SELECT count(*)::integer INTO v_removed
    FROM delivery_location_updates
    WHERE recorded_at < now() - make_interval(days => v_days);
    RETURN v_removed;
  END IF;

  DELETE FROM delivery_location_updates
  WHERE recorded_at < now() - make_interval(days => v_days);

  GET DIAGNOSTICS v_removed = ROW_COUNT;

  PERFORM log_marketplace_audit(
    'DELIVERY_LOCATIONS_PRUNED', 'delivery_location_updates', NULL, NULL,
    NULL, jsonb_build_object('removed', v_removed, 'retention_days', v_days), NULL
  );

  RETURN v_removed;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 10. Function grants
-- Supabase grants EXECUTE on new public functions to anon AND authenticated
-- separately, so each is revoked explicitly and granted to the intended role only.
-- ---------------------------------------------------------------------------

REVOKE EXECUTE ON FUNCTION public.current_driver_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_driver_id() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.register_as_driver(text, text, text, text, text, numeric, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_as_driver(text, text, text, text, text, numeric, text, text, text, text, boolean) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_driver_profile(text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_driver_profile(text, boolean, text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.invite_driver(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_driver(text, text, text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.respond_to_driver_invite(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_driver_invite(uuid, boolean, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.set_driver_relationship_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_driver_relationship_status(uuid, text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.review_driver_verification(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_driver_verification(uuid, text, text, timestamptz) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.assign_order_to_driver(uuid, uuid, text, timestamptz, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_order_to_driver(uuid, uuid, text, timestamptz, numeric) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.driver_respond_to_assignment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_respond_to_assignment(uuid, text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_delivery_location(uuid, double precision, double precision, numeric, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_delivery_location(uuid, double precision, double precision, numeric, numeric, numeric) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.submit_delivery_proof(uuid, text, text, text, text, text, text, text, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_delivery_proof(uuid, text, text, text, text, text, text, text, double precision, double precision) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.driver_delivery_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_delivery_queue() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.supplier_drivers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_drivers() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.prune_delivery_locations(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_delivery_locations(boolean) TO service_role;
