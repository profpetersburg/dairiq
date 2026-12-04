/*
# Veterinary practice and clinic organisation foundation

Supports independent vets and multi-user clinics without changing existing
veterinarian_profiles or farm_veterinarians relationships. A vet profile may
belong to multiple clinics through membership rows. Branches belong to clinics.
This migration adds the data foundation only; invitations, billing and screens
are delivered in later implementation steps.
*/

CREATE TABLE IF NOT EXISTS public.vet_clinics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name text NOT NULL,
  display_name text NOT NULL,
  registration_number text,
  country text NOT NULL DEFAULT 'Kenya',
  county text,
  town text,
  address text,
  phone text,
  email text,
  website text,
  logo_path text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','CLOSED')),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vet_clinic_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES public.vet_clinics(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'VETERINARIAN'
    CHECK (role IN ('OWNER','CLINIC_ADMIN','VETERINARIAN','NURSE','RECEPTIONIST')),
  status text NOT NULL DEFAULT 'INVITED'
    CHECK (status IN ('INVITED','ACTIVE','SUSPENDED','LEFT')),
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.vet_clinic_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES public.vet_clinics(id) ON DELETE CASCADE,
  name text NOT NULL,
  country text NOT NULL DEFAULT 'Kenya',
  county text,
  town text,
  address text,
  phone text,
  email text,
  is_primary boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vet_clinic_memberships_user
  ON public.vet_clinic_memberships(user_id, status);
CREATE INDEX IF NOT EXISTS idx_vet_clinic_branches_clinic
  ON public.vet_clinic_branches(clinic_id, is_active);

ALTER TABLE public.vet_clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_clinic_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_clinic_branches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.vet_clinics FROM anon, authenticated;
REVOKE ALL ON public.vet_clinic_memberships FROM anon, authenticated;
REVOKE ALL ON public.vet_clinic_branches FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.vet_clinics TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.vet_clinic_memberships TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.vet_clinic_branches TO authenticated;

-- SECURITY DEFINER membership predicates avoid recursive RLS evaluation.
CREATE OR REPLACE FUNCTION public.vet_is_clinic_member(p_clinic_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.vet_clinic_memberships m
    WHERE m.clinic_id = p_clinic_id
      AND m.user_id = p_user_id
      AND m.status = 'ACTIVE'
  );
$$;

CREATE OR REPLACE FUNCTION public.vet_is_clinic_admin(p_clinic_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.vet_clinic_memberships m
    WHERE m.clinic_id = p_clinic_id
      AND m.user_id = p_user_id
      AND m.status = 'ACTIVE'
      AND m.role IN ('OWNER','CLINIC_ADMIN')
  );
$$;

REVOKE EXECUTE ON FUNCTION public.vet_is_clinic_member(uuid,uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.vet_is_clinic_admin(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vet_is_clinic_member(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vet_is_clinic_admin(uuid,uuid) TO authenticated;

-- Clinic members can read their own clinic and membership roster. Only owners
-- and clinic admins may manage membership/branch data. Membership creation is
-- intentionally RPC-only: clients cannot self-appoint as clinic owner.
DROP POLICY IF EXISTS vet_clinics_select_member ON public.vet_clinics;
CREATE POLICY vet_clinics_select_member
  ON public.vet_clinics FOR SELECT TO authenticated
  USING (public.vet_is_clinic_member(id) OR public.is_platform_super_admin());

DROP POLICY IF EXISTS vet_clinics_insert_creator ON public.vet_clinics;
CREATE POLICY vet_clinics_insert_creator
  ON public.vet_clinics FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS vet_clinics_update_admin ON public.vet_clinics;
CREATE POLICY vet_clinics_update_admin
  ON public.vet_clinics FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin() OR public.vet_is_clinic_admin(id))
  WITH CHECK (public.is_platform_super_admin() OR public.vet_is_clinic_admin(id));

DROP POLICY IF EXISTS vet_clinic_memberships_select_member ON public.vet_clinic_memberships;
CREATE POLICY vet_clinic_memberships_select_member
  ON public.vet_clinic_memberships FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_platform_super_admin()
    OR public.vet_is_clinic_admin(clinic_id)
  );

DROP POLICY IF EXISTS vet_clinic_memberships_insert_admin ON public.vet_clinic_memberships;
-- Membership invitations and role assignment are controlled by a future
-- server-side invitation RPC. The initial OWNER row is created only inside
-- create_vet_clinic() (SECURITY DEFINER).
CREATE POLICY vet_clinic_memberships_insert_admin
  ON public.vet_clinic_memberships FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

DROP POLICY IF EXISTS vet_clinic_memberships_update_admin ON public.vet_clinic_memberships;
CREATE POLICY vet_clinic_memberships_update_admin
  ON public.vet_clinic_memberships FOR UPDATE TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.vet_is_clinic_admin(clinic_id)
    OR user_id = auth.uid()
  )
  WITH CHECK (
    public.is_platform_super_admin()
    OR public.vet_is_clinic_admin(clinic_id)
    OR (user_id = auth.uid() AND status = 'LEFT')
  );

DROP POLICY IF EXISTS vet_clinic_branches_select_member ON public.vet_clinic_branches;
CREATE POLICY vet_clinic_branches_select_member
  ON public.vet_clinic_branches FOR SELECT TO authenticated
  USING (public.vet_is_clinic_member(clinic_id) OR public.is_platform_super_admin());

DROP POLICY IF EXISTS vet_clinic_branches_insert_admin ON public.vet_clinic_branches;
CREATE POLICY vet_clinic_branches_insert_admin
  ON public.vet_clinic_branches FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin() OR public.vet_is_clinic_admin(clinic_id));

DROP POLICY IF EXISTS vet_clinic_branches_update_admin ON public.vet_clinic_branches;
CREATE POLICY vet_clinic_branches_update_admin
  ON public.vet_clinic_branches FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin() OR public.vet_is_clinic_admin(clinic_id))
  WITH CHECK (public.is_platform_super_admin() OR public.vet_is_clinic_admin(clinic_id));


-- Prevent privilege escalation through direct membership writes. Clinic OWNER
-- creation is allowed only as the first membership by the clinic creator.
CREATE OR REPLACE FUNCTION public.guard_vet_clinic_membership_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_is_owner boolean := false;
  v_creator uuid;
BEGIN
  IF public.is_platform_super_admin() THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT created_by INTO v_creator
    FROM public.vet_clinics WHERE id = NEW.clinic_id;

    IF NEW.role = 'OWNER' THEN
      IF v_creator IS DISTINCT FROM auth.uid()
         OR EXISTS (
           SELECT 1 FROM public.vet_clinic_memberships m
           WHERE m.clinic_id = NEW.clinic_id
         ) THEN
        RAISE EXCEPTION 'Only the clinic creator may establish the initial owner'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'Clinic membership must be created through an authorised invitation'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Clinic membership deletion is not permitted; change its status instead'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.clinic_id IS DISTINCT FROM OLD.clinic_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Clinic membership identity fields cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  -- A member may only leave their own membership. They cannot edit role,
  -- invitation metadata, identity or another member's status through this path.
  IF NOT public.vet_is_clinic_admin(OLD.clinic_id) THEN
    IF OLD.user_id <> auth.uid()
       OR NEW.status <> 'LEFT'
       OR NEW.role IS DISTINCT FROM OLD.role
       OR NEW.invited_by IS DISTINCT FROM OLD.invited_by
       OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Members may only mark their own membership as LEFT'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.role = 'OWNER' OR NEW.role = 'OWNER' THEN
    RAISE EXCEPTION 'Clinic ownership cannot be changed through direct membership updates'
      USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.vet_clinic_memberships m
    WHERE m.clinic_id = OLD.clinic_id
      AND m.user_id = auth.uid()
      AND m.status = 'ACTIVE'
      AND m.role = 'OWNER'
  ) INTO v_actor_is_owner;

  IF (OLD.role = 'CLINIC_ADMIN' OR NEW.role = 'CLINIC_ADMIN')
     AND NOT v_actor_is_owner THEN
    RAISE EXCEPTION 'Only the clinic owner may assign or change clinic administrator roles'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_vet_clinic_membership_changes
  ON public.vet_clinic_memberships;
CREATE TRIGGER trg_guard_vet_clinic_membership_changes
  BEFORE INSERT OR UPDATE OR DELETE ON public.vet_clinic_memberships
  FOR EACH ROW EXECUTE FUNCTION public.guard_vet_clinic_membership_changes();

REVOKE ALL ON FUNCTION public.guard_vet_clinic_membership_changes() FROM PUBLIC, anon, authenticated;

-- Create clinic + owner membership atomically. Direct self-promotion to OWNER
-- after creation is not permitted by the membership UPDATE policy.
CREATE OR REPLACE FUNCTION public.create_vet_clinic(
  p_legal_name text,
  p_display_name text,
  p_registration_number text DEFAULT NULL,
  p_country text DEFAULT 'Kenya',
  p_county text DEFAULT NULL,
  p_town text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clinic_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_platform_super_admin() AND NOT EXISTS (
    SELECT 1 FROM public.veterinarian_profiles vp
    WHERE vp.user_id = auth.uid()
      AND vp.verification_status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'An approved veterinary professional is required to register a clinic'
      USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_legal_name,''))) < 2
     OR length(btrim(coalesce(p_display_name,''))) < 2 THEN
    RAISE EXCEPTION 'Clinic legal and display names are required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.vet_clinics (
    legal_name, display_name, registration_number, country,
    county, town, phone, email, created_by
  )
  VALUES (
    btrim(p_legal_name), btrim(p_display_name), nullif(btrim(p_registration_number),''),
    COALESCE(nullif(btrim(p_country),''),'Kenya'), nullif(btrim(p_county),''),
    nullif(btrim(p_town),''), nullif(btrim(p_phone),''), nullif(btrim(p_email),''),
    auth.uid()
  )
  RETURNING id INTO v_clinic_id;

  INSERT INTO public.vet_clinic_memberships (
    clinic_id, user_id, role, status, invited_by, joined_at
  )
  VALUES (v_clinic_id, auth.uid(), 'OWNER', 'ACTIVE', auth.uid(), now());

  RETURN v_clinic_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_vet_clinic(text,text,text,text,text,text,text,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_vet_clinic(text,text,text,text,text,text,text,text)
  TO authenticated;

COMMENT ON TABLE public.vet_clinics IS 'Veterinary clinic/practice organisations; individual vets continue to use veterinarian_profiles.';
COMMENT ON TABLE public.vet_clinic_memberships IS 'Role-based membership of veterinary clinic organisations.';
COMMENT ON TABLE public.vet_clinic_branches IS 'Physical or service branches belonging to a veterinary clinic.';
