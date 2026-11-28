/*
# Veterinary Module — Phase 1: Foundation

1. Purpose
   Adds the veterinary management foundation to the existing DairiQ platform:
   veterinarian professional onboarding and verification, secure document
   references, many-to-many farm/veterinarian relationships, and access-control
   helpers. Reuses existing auth.users, farms, farm_memberships and
   platform_users structures — no duplicate user, farm or animal entities.

2. New Tables
- `veterinarian_profiles`: one row per veterinarian (user). Professional
  details + verification status (DRAFT/PENDING/UNDER_REVIEW/APPROVED/
  REJECTED/SUSPENDED/DEACTIVATED) and admin review metadata.
- `veterinarian_documents`: verification document references (paths into
  private storage) with per-document verification status.
- `farm_veterinarians`: many-to-many farm↔vet relationship with
  relationship_type (APPOINTMENT/SERVICE_REQUEST/TEMPORARY) and status
  (PENDING/ACCEPTED/DECLINED/REVOKED/ENDED).

3. Security changes
- RLS enabled + grants to authenticated on all three tables.
- Vets manage their own profile; platform super/system admins review.
- Documents visible only to the owning vet and platform admins.
- farm_veterinarians: farm-side members see rows for their farm; owners/admins
  create + revoke; the addressed vet accepts/declines/updates own rows.
- Helper `is_platform_super_admin()` and `vet_has_farm_access(farm_id, user)`
  SECURITY DEFINER helpers (search_path pinned, EXECUTE revoked from
  PUBLIC/anon, granted to authenticated).

4. Notes
- `vet_has_farm_access` is used by Phase 2 clinical-table RLS.
- All statements idempotent-safe.
*/

-- ═══════════════════════════ 1. Helper functions ═══════════════════════════

CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_users
    WHERE user_id = auth.uid()
      AND platform_role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_platform_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.vet_has_farm_access(p_farm_id uuid, p_user_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := COALESCE(p_user_id, auth.uid());
BEGIN
  IF v_user IS NULL THEN RETURN false; END IF;

  IF EXISTS (
    SELECT 1 FROM public.platform_users
    WHERE user_id = v_user
      AND platform_role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
  ) THEN RETURN true; END IF;

  IF EXISTS (
    SELECT 1 FROM public.farm_memberships
    WHERE farm_id = p_farm_id
      AND user_id = v_user
      AND status = 'ACTIVE'
  ) THEN RETURN true; END IF;

  IF EXISTS (
    SELECT 1
    FROM public.farm_veterinarians fv
    JOIN public.veterinarian_profiles vp ON vp.user_id = fv.veterinarian_user_id
    WHERE fv.farm_id = p_farm_id
      AND fv.veterinarian_user_id = v_user
      AND fv.status = 'ACCEPTED'
      AND vp.verification_status = 'APPROVED'
  ) THEN RETURN true; END IF;

  RETURN false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.vet_has_farm_access(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vet_has_farm_access(uuid, uuid) TO authenticated;

-- ═══════════════════════════ 2. Veterinarian profiles ═══════════════════════════

CREATE TABLE IF NOT EXISTS public.veterinarian_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  photo_path text,
  phone text,
  country text NOT NULL DEFAULT 'Kenya',
  county text,
  sub_county text,
  town text,
  registration_number text NOT NULL,
  qualification text NOT NULL,
  institution text,
  year_of_qualification integer,
  specialisation text,
  years_experience integer,
  areas_of_practice text[] NOT NULL DEFAULT '{}',
  bio text,
  services_offered text[] NOT NULL DEFAULT '{}',
  preferred_locations text[] NOT NULL DEFAULT '{}',
  consultation_fee numeric(12,2),
  emergency_available boolean NOT NULL DEFAULT false,
  availability_hours text,
  verification_status text NOT NULL DEFAULT 'DRAFT'
    CHECK (verification_status IN ('DRAFT','PENDING','UNDER_REVIEW','APPROVED','REJECTED','SUSPENDED','DEACTIVATED')),
  rejection_reason text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vet_profiles_status ON public.veterinarian_profiles (verification_status);
CREATE INDEX IF NOT EXISTS idx_vet_profiles_county ON public.veterinarian_profiles (county);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_vet_profile_review_fields'
  ) THEN
    ALTER TABLE public.veterinarian_profiles ADD CONSTRAINT chk_vet_profile_review_fields CHECK (
      (verification_status IN ('APPROVED','REJECTED','SUSPENDED','DEACTIVATED')) = (reviewed_by IS NOT NULL)
    );
  END IF;
END $$;

-- ═══════════════════════════ 3. Veterinarian documents ═══════════════════════════

CREATE TABLE IF NOT EXISTS public.veterinarian_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  veterinarian_profile_id uuid NOT NULL REFERENCES public.veterinarian_profiles(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN ('REGISTRATION_CERTIFICATE','QUALIFICATION','ID_DOCUMENT','OTHER')),
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  review_notes text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (veterinarian_profile_id, document_type)
);

-- ═══════════════════════════ 4. updated_at trigger ═══════════════════════════

CREATE OR REPLACE FUNCTION public.vet_profiles_touch()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vet_profiles_touch ON public.veterinarian_profiles;
CREATE TRIGGER trg_vet_profiles_touch
BEFORE UPDATE ON public.veterinarian_profiles
FOR EACH ROW EXECUTE FUNCTION public.vet_profiles_touch();

-- ═══════════════════════════ 5. farm_veterinarians ═══════════════════════════

CREATE TABLE IF NOT EXISTS public.farm_veterinarians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  veterinarian_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  relationship_type text NOT NULL DEFAULT 'APPOINTMENT'
    CHECK (relationship_type IN ('APPOINTMENT','SERVICE_REQUEST','TEMPORARY')),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','ACCEPTED','DECLINED','REVOKED','ENDED')),
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vet_note text,
  farm_note text,
  service_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE (farm_id, veterinarian_user_id, relationship_type)
);

CREATE INDEX IF NOT EXISTS idx_farm_vets_farm ON public.farm_veterinarians (farm_id);
CREATE INDEX IF NOT EXISTS idx_farm_vets_vet ON public.farm_veterinarians (veterinarian_user_id);
CREATE INDEX IF NOT EXISTS idx_farm_vets_vet_status ON public.farm_veterinarians (veterinarian_user_id, status);

-- ═══════════════════════════ 6. RLS + grants ═══════════════════════════

ALTER TABLE public.veterinarian_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.veterinarian_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farm_veterinarians ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.veterinarian_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.veterinarian_documents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.farm_veterinarians TO authenticated;

-- ═════════════════════ veterinarian_profiles policies ═════════════════════

DROP POLICY IF EXISTS "vet_select_own_or_approved_or_admin" ON public.veterinarian_profiles;
CREATE POLICY "vet_select_own_or_approved_or_admin" ON public.veterinarian_profiles
FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR is_platform_super_admin()
  OR verification_status = 'APPROVED'
);

DROP POLICY IF EXISTS "vet_insert_own_application" ON public.veterinarian_profiles;
CREATE POLICY "vet_insert_own_application" ON public.veterinarian_profiles
FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND verification_status IN ('DRAFT','PENDING')
);

DROP POLICY IF EXISTS "vet_update_own_draft" ON public.veterinarian_profiles;
CREATE POLICY "vet_update_own_draft" ON public.veterinarian_profiles
FOR UPDATE TO authenticated
USING (
  user_id = auth.uid()
  AND verification_status IN ('DRAFT','PENDING','UNDER_REVIEW','REJECTED')
)
WITH CHECK (
  user_id = auth.uid()
  AND verification_status IN ('DRAFT','PENDING','UNDER_REVIEW','REJECTED')
);

DROP POLICY IF EXISTS "vet_admin_update" ON public.veterinarian_profiles;
CREATE POLICY "vet_admin_update" ON public.veterinarian_profiles
FOR UPDATE TO authenticated
USING (is_platform_super_admin())
WITH CHECK (is_platform_super_admin());

-- ═════════════════════ veterinarian_documents policies ═════════════════════

DROP POLICY IF EXISTS "vet_doc_select_own_or_admin" ON public.veterinarian_documents;
CREATE POLICY "vet_doc_select_own_or_admin" ON public.veterinarian_documents
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.veterinarian_profiles vp
    WHERE vp.id = veterinarian_documents.veterinarian_profile_id
      AND (vp.user_id = auth.uid() OR is_platform_super_admin())
  )
);

DROP POLICY IF EXISTS "vet_doc_insert_own_pending" ON public.veterinarian_documents;
CREATE POLICY "vet_doc_insert_own_pending" ON public.veterinarian_documents
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.veterinarian_profiles vp
    WHERE vp.id = veterinarian_documents.veterinarian_profile_id
      AND vp.user_id = auth.uid()
      AND vp.verification_status IN ('DRAFT','PENDING','UNDER_REVIEW','REJECTED')
  )
);

DROP POLICY IF EXISTS "vet_doc_update_own_pending_or_admin" ON public.veterinarian_documents;
CREATE POLICY "vet_doc_update_own_pending_or_admin" ON public.veterinarian_documents
FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.veterinarian_profiles vp
    WHERE vp.id = veterinarian_documents.veterinarian_profile_id
      AND (
        (vp.user_id = auth.uid() AND vp.verification_status IN ('DRAFT','PENDING','UNDER_REVIEW','REJECTED'))
        OR is_platform_super_admin()
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.veterinarian_profiles vp
    WHERE vp.id = veterinarian_documents.veterinarian_profile_id
      AND (vp.user_id = auth.uid() OR is_platform_super_admin())
  )
);

-- ═════════════════════ farm_veterinarians policies ═════════════════════

DROP POLICY IF EXISTS "fv_select_farm_vet_or_admin" ON public.farm_veterinarians;
CREATE POLICY "fv_select_farm_vet_or_admin" ON public.farm_veterinarians
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.farm_memberships fm
    WHERE fm.farm_id = farm_veterinarians.farm_id
      AND fm.user_id = auth.uid()
      AND fm.status = 'ACTIVE'
  )
  OR farm_veterinarians.veterinarian_user_id = auth.uid()
  OR is_platform_super_admin()
);

DROP POLICY IF EXISTS "fv_insert_farm_admin" ON public.farm_veterinarians;
CREATE POLICY "fv_insert_farm_admin" ON public.farm_veterinarians
FOR INSERT TO authenticated
WITH CHECK (
  requested_by = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.farm_memberships fm
    WHERE fm.farm_id = farm_veterinarians.farm_id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER','FARM_ADMIN')
      AND fm.status = 'ACTIVE'
  )
);

DROP POLICY IF EXISTS "fv_update_vet_side" ON public.farm_veterinarians;
CREATE POLICY "fv_update_vet_side" ON public.farm_veterinarians
FOR UPDATE TO authenticated
USING (veterinarian_user_id = auth.uid() OR is_platform_super_admin())
WITH CHECK (
  veterinarian_user_id = auth.uid()
  OR is_platform_super_admin()
);

DROP POLICY IF EXISTS "fv_update_farm_admin" ON public.farm_veterinarians;
CREATE POLICY "fv_update_farm_admin" ON public.farm_veterinarians
FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.farm_memberships fm
    WHERE fm.farm_id = farm_veterinarians.farm_id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER','FARM_ADMIN')
      AND fm.status = 'ACTIVE'
  )
  OR is_platform_super_admin()
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.farm_memberships fm
    WHERE fm.farm_id = farm_veterinarians.farm_id
      AND fm.user_id = auth.uid()
      AND fm.role IN ('FARM_OWNER','FARM_ADMIN')
      AND fm.status = 'ACTIVE'
  )
  OR is_platform_super_admin()
);
