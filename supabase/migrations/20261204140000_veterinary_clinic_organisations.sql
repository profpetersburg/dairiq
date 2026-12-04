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

-- Clinic members can read their own clinic and membership roster. Only owners
-- and clinic admins may manage membership/branch data.
DROP POLICY IF EXISTS vet_clinics_select_member ON public.vet_clinics;
CREATE POLICY vet_clinics_select_member
  ON public.vet_clinics FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships m
      WHERE m.clinic_id = vet_clinics.id
        AND m.user_id = auth.uid()
        AND m.status = 'ACTIVE'
    )
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS vet_clinics_insert_creator ON public.vet_clinics;
CREATE POLICY vet_clinics_insert_creator
  ON public.vet_clinics FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS vet_clinics_update_admin ON public.vet_clinics;
CREATE POLICY vet_clinics_update_admin
  ON public.vet_clinics FOR UPDATE TO authenticated
  USING (
    public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships m
      WHERE m.clinic_id = vet_clinics.id
        AND m.user_id = auth.uid()
        AND m.status = 'ACTIVE'
        AND m.role IN ('OWNER','CLINIC_ADMIN')
    )
  )
  WITH CHECK (
    public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships m
      WHERE m.clinic_id = vet_clinics.id
        AND m.user_id = auth.uid()
        AND m.status = 'ACTIVE'
        AND m.role IN ('OWNER','CLINIC_ADMIN')
    )
  );

DROP POLICY IF EXISTS vet_clinic_memberships_select_member ON public.vet_clinic_memberships;
CREATE POLICY vet_clinic_memberships_select_member
  ON public.vet_clinic_memberships FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships own
      WHERE own.clinic_id = vet_clinic_memberships.clinic_id
        AND own.user_id = auth.uid()
        AND own.status = 'ACTIVE'
        AND own.role IN ('OWNER','CLINIC_ADMIN')
    )
  );

DROP POLICY IF EXISTS vet_clinic_memberships_insert_admin ON public.vet_clinic_memberships;
CREATE POLICY vet_clinic_memberships_insert_admin
  ON public.vet_clinic_memberships FOR INSERT TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND role = 'OWNER' AND status = 'ACTIVE')
    OR public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships own
      WHERE own.clinic_id = vet_clinic_memberships.clinic_id
        AND own.user_id = auth.uid()
        AND own.status = 'ACTIVE'
        AND own.role IN ('OWNER','CLINIC_ADMIN')
    )
  );

DROP POLICY IF EXISTS vet_clinic_memberships_update_admin ON public.vet_clinic_memberships;
CREATE POLICY vet_clinic_memberships_update_admin
  ON public.vet_clinic_memberships FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships own
      WHERE own.clinic_id = vet_clinic_memberships.clinic_id
        AND own.user_id = auth.uid()
        AND own.status = 'ACTIVE'
        AND own.role IN ('OWNER','CLINIC_ADMIN')
    )
  )
  WITH CHECK (
    public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships own
      WHERE own.clinic_id = vet_clinic_memberships.clinic_id
        AND own.user_id = auth.uid()
        AND own.status = 'ACTIVE'
        AND own.role IN ('OWNER','CLINIC_ADMIN')
    )
    OR (user_id = auth.uid() AND status = 'LEFT')
  );

DROP POLICY IF EXISTS vet_clinic_branches_select_member ON public.vet_clinic_branches;
CREATE POLICY vet_clinic_branches_select_member
  ON public.vet_clinic_branches FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships m
      WHERE m.clinic_id = vet_clinic_branches.clinic_id
        AND m.user_id = auth.uid()
        AND m.status = 'ACTIVE'
    )
    OR public.is_platform_super_admin()
  );

DROP POLICY IF EXISTS vet_clinic_branches_insert_admin ON public.vet_clinic_branches;
CREATE POLICY vet_clinic_branches_insert_admin
  ON public.vet_clinic_branches FOR INSERT TO authenticated
  WITH CHECK (
    public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships m
      WHERE m.clinic_id = vet_clinic_branches.clinic_id
        AND m.user_id = auth.uid()
        AND m.status = 'ACTIVE'
        AND m.role IN ('OWNER','CLINIC_ADMIN')
    )
  );

DROP POLICY IF EXISTS vet_clinic_branches_update_admin ON public.vet_clinic_branches;
CREATE POLICY vet_clinic_branches_update_admin
  ON public.vet_clinic_branches FOR UPDATE TO authenticated
  USING (
    public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships m
      WHERE m.clinic_id = vet_clinic_branches.clinic_id
        AND m.user_id = auth.uid()
        AND m.status = 'ACTIVE'
        AND m.role IN ('OWNER','CLINIC_ADMIN')
    )
  )
  WITH CHECK (
    public.is_platform_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.vet_clinic_memberships m
      WHERE m.clinic_id = vet_clinic_branches.clinic_id
        AND m.user_id = auth.uid()
        AND m.status = 'ACTIVE'
        AND m.role IN ('OWNER','CLINIC_ADMIN')
    )
  );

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
