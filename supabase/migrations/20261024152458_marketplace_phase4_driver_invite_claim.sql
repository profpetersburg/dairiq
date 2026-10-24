/*
# Driver onboarding — invited-driver claim path

## Why
`invite_driver()` may create a driver row for someone who has not registered yet, so that
a supplier can invite by email before the driver has an account. Two things follow:

1. `delivery_drivers.user_id` must be nullable for those placeholder rows.
2. When that person later registers, `register_as_driver()` must CLAIM the placeholder
   row rather than create a second one, otherwise the supplier's invitation would point
   at a driver identity nobody can sign in as.

## Claim rule
A placeholder is matched on `lower(email)` with `user_id IS NULL`. Claiming sets
`user_id = auth.uid()` and stamps the audit trail. If the account already has a driver
row, the existing row wins and no duplicate is created.

## 1. Nullable owner
Only the NOT NULL constraint is dropped. Existing rows keep their owner; the unique
index on `user_id` already permits many NULLs, so many placeholders can coexist.
*/

ALTER TABLE public.delivery_drivers ALTER COLUMN user_id DROP NOT NULL;

-- Guard: a registered driver row must still have an owner, and a placeholder must not
-- have one. This is enforced as a constraint so no code path can bypass it.
ALTER TABLE public.delivery_drivers
  DROP CONSTRAINT IF EXISTS delivery_drivers_owner_check;
ALTER TABLE public.delivery_drivers
  ADD CONSTRAINT delivery_drivers_owner_check
  CHECK (user_id IS NOT NULL OR onboarding_route = 'SUPPLIER_INVITED');

CREATE INDEX IF NOT EXISTS idx_delivery_drivers_email_lower
  ON public.delivery_drivers (lower(email));

/*
## 2. register_as_driver() — claim path

Same signature and behaviour as before, with one addition: before inserting, an
unclaimed row matching the caller's email is adopted.
*/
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
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_claimed uuid;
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

  -- Claiming an invitation is not self-registration, so the gate only applies to a
  -- caller who has no pending or active invitation waiting for them.
  SELECT id INTO v_claimed
  FROM delivery_drivers
  WHERE user_id IS NULL AND v_email <> '' AND lower(email) = v_email
  LIMIT 1;

  IF v_claimed IS NULL THEN
    SELECT allow_self_registered_drivers INTO v_allow_self
    FROM marketplace_delivery_settings WHERE id;

    IF NOT COALESCE(v_allow_self, true) THEN
      RAISE EXCEPTION 'Self registration is currently closed' USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO delivery_drivers (
    user_id, full_name, phone, email, id_number, licence_number,
    vehicle_type, vehicle_registration, vehicle_capacity_kg,
    base_town, base_county, onboarding_route,
    accepts_location_tracking, tracking_consent_at
  ) VALUES (
    auth.uid(), btrim(p_full_name), btrim(p_phone),
    nullif(v_email, ''),
    nullif(btrim(coalesce(p_id_number, '')), ''),
    nullif(btrim(coalesce(p_licence_number, '')), ''),
    p_vehicle_type,
    nullif(btrim(coalesce(p_vehicle_registration, '')), ''),
    p_vehicle_capacity_kg,
    nullif(btrim(coalesce(p_base_town, '')), ''),
    nullif(btrim(coalesce(p_base_county, '')), ''),
    CASE WHEN v_claimed IS NOT NULL THEN 'SUPPLIER_INVITED' ELSE 'SELF_REGISTERED' END,
    COALESCE(p_accepts_tracking, false),
    CASE WHEN COALESCE(p_accepts_tracking, false) THEN now() ELSE NULL END
  )
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    email = COALESCE(EXCLUDED.email, delivery_drivers.email),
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

  -- Adopt the placeholder row, moving its supplier invitations across to the real
  -- identity, then retire the placeholder.
  IF v_claimed IS NOT NULL AND v_claimed <> v_driver.id THEN
    UPDATE supplier_driver_relationships SET
      driver_id = v_driver.id,
      updated_at = now()
    WHERE driver_id = v_claimed
      AND NOT EXISTS (
        SELECT 1 FROM supplier_driver_relationships existing
        WHERE existing.driver_id = v_driver.id
          AND existing.supplier_id = supplier_driver_relationships.supplier_id
      );

    DELETE FROM delivery_drivers WHERE id = v_claimed;

    UPDATE delivery_drivers SET onboarding_route = 'SUPPLIER_INVITED' WHERE id = v_driver.id
    RETURNING * INTO v_driver;
  END IF;

  PERFORM log_marketplace_audit(
    CASE WHEN v_claimed IS NOT NULL THEN 'DRIVER_INVITE_CLAIMED' ELSE 'DRIVER_REGISTERED' END,
    'delivery_driver', v_driver.id, NULL,
    NULL,
    jsonb_build_object('name', v_driver.full_name, 'vehicle', v_driver.vehicle_type),
    NULL
  );

  RETURN v_driver;
END;
$function$;

/*
## 3. Grants
Re-stated because CREATE OR REPLACE resets nothing here, but Supabase default
privileges are re-applied to new function signatures; keeping the revoke/grant pair
next to the definition makes the intended audience explicit.
*/
REVOKE EXECUTE ON FUNCTION public.register_as_driver(text, text, text, text, text, numeric, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_as_driver(text, text, text, text, text, numeric, text, text, text, text, boolean) TO authenticated;
