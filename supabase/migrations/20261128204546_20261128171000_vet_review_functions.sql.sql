/*
# Veterinarian verification review functions

## Purpose
Server-side enforcement for the vet verification workflow. All decisions happen in
SECURITY DEFINER functions that re-check authority inside the function body, never by
trusting the client: a vet can only move their own application DRAFT -> PENDING (or
resubmit a REJECTED one), and only a platform administrator can start a review, APPROVE,
REJECT, SUSPEND, DEACTIVATE or reinstate a vet.

## 1. `log_vet_audit(...)` (internal)
Writes an `audit_log` row with farm_id NULL (platform-level actions have no farm) and
user_id = auth.uid(). Called by the other functions in this migration. EXECUTE is revoked
from every role including authenticated: it is not a public RPC.

## 2. `submit_vet_application(p_vet_user_id uuid DEFAULT NULL) RETURNS veterinarian_profiles`
Owned by the vet (default = caller). A platform admin may submit on behalf of a vet.
Validates the application is complete (full name, registration number, county,
qualification) and that at least one document is uploaded, then moves the status to
PENDING, clears any rejection reason and stamps submitted_at (via review fields).
Allowed from DRAFT and REJECTED only.

## 3. `start_vet_review(p_vet_user_id uuid) RETURNS veterinarian_profiles`
Platform-admin only. Moves a PENDING application to UNDER_REVIEW and stamps reviewed_by /
reviewed_at so the admin team can see who picked it up.

## 4. `review_vet_application(p_vet_user_id uuid, p_status text, p_reason text)
RETURNS veterinarian_profiles`
Platform-admin only. Transitions:
- PENDING / UNDER_REVIEW -> APPROVED or REJECTED (reason required for REJECTED).
- APPROVED -> SUSPENDED or DEACTIVATED (reason required).
- REJECTED / SUSPENDED / DEACTIVATED -> APPROVED (reinstatement, reason optional).
Also cascades document rows: on APPROVED every PENDING/REJECTED document becomes APPROVED
(the reviewer has seen them all); on REJECTED pending documents become REJECTED.

## Security
- All functions SECURITY DEFINER with `SET search_path = public`.
- Every decision function re-checks authority in the body, so the RLS bypass cannot be
  abused: vets cannot self-approve, non-admins cannot review.
- EXECUTE revoked from PUBLIC and anon; granted only to authenticated
  (log_vet_audit keeps no EXECUTE at all).

## Idempotency
All statements are CREATE OR REPLACE / plain REVOKE+GRANT, so the migration is safe to
re-run. No transaction control statements are used.
*/

CREATE OR REPLACE FUNCTION log_vet_audit(
  p_action text,
  p_table text,
  p_record uuid,
  p_prev jsonb DEFAULT NULL,
  p_new jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO audit_log (farm_id, user_id, table_name, record_id, action, previous_value, new_value, reason)
  VALUES (NULL, auth.uid(), p_table, p_record, p_action, p_prev, p_new, p_reason);
END;
$$;

REVOKE ALL ON FUNCTION log_vet_audit(text, text, uuid, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION submit_vet_application(p_vet_user_id uuid DEFAULT NULL)
RETURNS veterinarian_profiles
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row veterinarian_profiles;
  v_missing text[] := ARRAY[]::text[];
BEGIN
  -- Default to the caller; a platform admin may submit on behalf of a vet.
  IF p_vet_user_id IS NULL OR p_vet_user_id = auth.uid() THEN
    p_vet_user_id := auth.uid();
    IF p_vet_user_id IS NULL THEN
      RAISE EXCEPTION 'You must be signed in to submit an application' USING ERRCODE = '28000';
    END IF;
  ELSIF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'You do not own this veterinarian application' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM veterinarian_profiles WHERE user_id = p_vet_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Veterinarian profile not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.verification_status NOT IN ('DRAFT', 'REJECTED') THEN
    RAISE EXCEPTION 'An application in status % cannot be submitted', v_row.verification_status
      USING ERRCODE = '22023';
  END IF;

  IF v_row.full_name IS NULL OR btrim(v_row.full_name) = '' THEN
    v_missing := v_missing || 'full name';
  END IF;
  IF v_row.registration_number IS NULL OR btrim(v_row.registration_number) = '' THEN
    v_missing := v_missing || 'registration number';
  END IF;
  IF v_row.county IS NULL OR btrim(v_row.county) = '' THEN
    v_missing := v_missing || 'county';
  END IF;
  IF v_row.qualification IS NULL OR btrim(v_row.qualification) = '' THEN
    v_missing := v_missing || 'qualification';
  END IF;

  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'Complete these fields before submitting: %', array_to_string(v_missing, ', ')
      USING ERRCODE = '22023';
  END IF;

  -- At least one verification document must be on file.
  IF NOT EXISTS (
    SELECT 1 FROM veterinarian_documents
    WHERE veterinarian_profile_id = (SELECT id FROM veterinarian_profiles WHERE user_id = p_vet_user_id)
  ) THEN
    RAISE EXCEPTION 'Upload at least one verification document before submitting'
      USING ERRCODE = '22023';
  END IF;

  UPDATE veterinarian_profiles SET
    verification_status = 'PENDING',
    rejection_reason = NULL,
    reviewed_by = NULL,
    reviewed_at = NULL,
    review_notes = NULL,
    updated_at = now()
  WHERE user_id = p_vet_user_id
  RETURNING * INTO v_row;

  PERFORM log_vet_audit(
    'VET_APPLICATION_SUBMIT', 'veterinarian_profiles', v_row.id,
    NULL, jsonb_build_object('verification_status', v_row.verification_status), NULL
  );

  RETURN v_row;
END;
$$;

REVOKE EXECUTE ON FUNCTION submit_vet_application(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION submit_vet_application(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION start_vet_review(p_vet_user_id uuid)
RETURNS veterinarian_profiles
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row veterinarian_profiles;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may start a vet review'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM veterinarian_profiles WHERE user_id = p_vet_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Veterinarian profile not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.verification_status <> 'PENDING' THEN
    RAISE EXCEPTION 'Only a pending application can move to under review' USING ERRCODE = '22023';
  END IF;

  UPDATE veterinarian_profiles SET
    verification_status = 'UNDER_REVIEW',
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    updated_at = now()
  WHERE user_id = p_vet_user_id
  RETURNING * INTO v_row;

  PERFORM log_vet_audit(
    'VET_APPLICATION_UNDER_REVIEW', 'veterinarian_profiles', v_row.id,
    jsonb_build_object('verification_status', 'PENDING'),
    jsonb_build_object('verification_status', v_row.verification_status),
    NULL
  );

  RETURN v_row;
END;
$$;

REVOKE EXECUTE ON FUNCTION start_vet_review(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION start_vet_review(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION review_vet_application(
  p_vet_user_id uuid,
  p_status text,
  p_reason text DEFAULT NULL
) RETURNS veterinarian_profiles
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_before veterinarian_profiles;
  v_after veterinarian_profiles;
  v_profile_id uuid;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may review veterinarian applications'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('APPROVED', 'REJECTED', 'SUSPENDED', 'DEACTIVATED') THEN
    RAISE EXCEPTION 'A review decision must be APPROVED, REJECTED, SUSPENDED or DEACTIVATED'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM veterinarian_profiles WHERE user_id = p_vet_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Veterinarian profile not found' USING ERRCODE = 'P0002';
  END IF;
  v_profile_id := v_before.id;

  -- Legal transitions:
  --   PENDING / UNDER_REVIEW -> APPROVED | REJECTED
  --   APPROVED               -> SUSPENDED | DEACTIVATED
  --   REJECTED / SUSPENDED / DEACTIVATED -> APPROVED (reinstatement)
  IF p_status IN ('APPROVED', 'REJECTED')
     AND v_before.verification_status NOT IN ('PENDING', 'UNDER_REVIEW') THEN
    RAISE EXCEPTION 'An application in status % cannot receive decision %',
      v_before.verification_status, p_status USING ERRCODE = '22023';
  END IF;

  IF p_status IN ('SUSPENDED', 'DEACTIVATED')
     AND v_before.verification_status <> 'APPROVED' THEN
    RAISE EXCEPTION 'Only an approved veterinarian can be suspended or deactivated'
      USING ERRCODE = '22023';
  END IF;

  IF p_status = 'APPROVED'
     AND v_before.verification_status IN ('APPROVED') THEN
    RAISE EXCEPTION 'This veterinarian is already approved' USING ERRCODE = '22023';
  END IF;

  IF p_status IN ('REJECTED', 'SUSPENDED', 'DEACTIVATED')
     AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'A reason is required so the decision is auditable' USING ERRCODE = '22023';
  END IF;

  UPDATE veterinarian_profiles SET
    verification_status = p_status,
    rejection_reason = CASE WHEN p_status IN ('REJECTED', 'SUSPENDED', 'DEACTIVATED')
      THEN btrim(p_reason) ELSE NULL END,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    review_notes = CASE WHEN p_status IN ('REJECTED', 'SUSPENDED', 'DEACTIVATED')
      THEN btrim(p_reason) ELSE v_before.review_notes END,
    updated_at = now()
  WHERE user_id = p_vet_user_id
  RETURNING * INTO v_after;

  -- Cascade the reviewer's decision onto the documents: approving the application
  -- means every submitted document was seen; rejecting marks them rejected.
  IF p_status = 'APPROVED' THEN
    UPDATE veterinarian_documents SET
      status = 'APPROVED',
      review_notes = NULL,
      reviewed_by = auth.uid(),
      reviewed_at = now()
    WHERE veterinarian_profile_id = v_profile_id
      AND status IN ('PENDING', 'REJECTED');
  ELSIF p_status = 'REJECTED' THEN
    UPDATE veterinarian_documents SET
      status = 'REJECTED',
      review_notes = btrim(p_reason),
      reviewed_by = auth.uid(),
      reviewed_at = now()
    WHERE veterinarian_profile_id = v_profile_id
      AND status = 'PENDING';
  END IF;

  PERFORM log_vet_audit(
    CASE p_status
      WHEN 'APPROVED' THEN 'VET_APPLICATION_APPROVED'
      WHEN 'REJECTED' THEN 'VET_APPLICATION_REJECTED'
      WHEN 'SUSPENDED' THEN 'VET_SUSPENDED'
      ELSE 'VET_DEACTIVATED'
    END,
    'veterinarian_profiles', v_profile_id,
    jsonb_build_object('verification_status', v_before.verification_status),
    jsonb_build_object('verification_status', v_after.verification_status),
    p_reason
  );

  RETURN v_after;
END;
$$;

REVOKE EXECUTE ON FUNCTION review_vet_application(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION review_vet_application(uuid, text, text) TO authenticated;
