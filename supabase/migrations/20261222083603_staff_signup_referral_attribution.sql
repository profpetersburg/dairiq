-- Issue #216: new-signup referral capture and real-subject attribution.
-- Attribution is NOT commission approval. Existing profiles are not backfilled.
CREATE TABLE staff_acquisition.signup_referrals (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  acquisition_type text NOT NULL CHECK (acquisition_type IN ('farmer','driver','vet','supplier')),
  staff_id uuid NOT NULL,
  referral_code text NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  consumed_subject_id uuid,
  consumed_at timestamptz,
  FOREIGN KEY (staff_id,referral_code) REFERENCES staff_acquisition.referral_codes(staff_id,code) ON DELETE RESTRICT,
  CHECK ((consumed_subject_id IS NULL) = (consumed_at IS NULL))
);
ALTER TABLE staff_acquisition.signup_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.signup_referrals FROM PUBLIC,anon,authenticated,service_role;
REVOKE INSERT ON staff_acquisition.attributions FROM service_role;

-- Public validation returns only true/false; the referral code is a shareable identifier.
CREATE FUNCTION public.staff_validate_referral(p_code text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce(length(btrim(p_code)) BETWEEN 8 AND 32 AND EXISTS (
    SELECT FROM staff_acquisition.referral_codes r JOIN staff_acquisition.staff_directory s ON s.id=r.staff_id
    WHERE r.code=upper(btrim(p_code)) AND r.revoked_at IS NULL AND s.status='active'
  ),false);
$$;
REVOKE ALL ON FUNCTION public.staff_validate_referral(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_validate_referral(text) TO anon,authenticated;

-- Only the initial Auth INSERT can capture the untrusted signup input.
-- User-editable metadata never confers a role and later updates cannot create or change a referral.
CREATE FUNCTION staff_acquisition.capture_signup_referral() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ref_code text:=upper(btrim(NEW.raw_user_meta_data->'dairiq_staff_referral'->>'code'));
  kind text:=NEW.raw_user_meta_data->'dairiq_staff_referral'->>'type';
BEGIN
  IF ref_code IS NULL OR length(ref_code) NOT BETWEEN 8 AND 32 OR ref_code !~ '^[A-Z0-9]+$'
    OR kind IS NULL OR kind NOT IN ('farmer','driver','vet','supplier')
    OR coalesce(NEW.is_anonymous,false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
  IF EXISTS(SELECT FROM staff_acquisition.invitations i JOIN staff_acquisition.staff_directory s ON s.id=i.staff_id
    WHERE i.email=lower(NEW.email) AND s.status='invited' AND i.revoked_at IS NULL AND i.consumed_at IS NULL)
  THEN RETURN NEW; END IF;
  INSERT INTO staff_acquisition.signup_referrals(auth_user_id,acquisition_type,staff_id,referral_code)
    SELECT NEW.id,kind,s.id,r.code
    FROM staff_acquisition.referral_codes r JOIN staff_acquisition.staff_directory s ON s.id=r.staff_id
    WHERE r.code=ref_code AND r.revoked_at IS NULL AND s.status='active' AND s.auth_user_id IS DISTINCT FROM NEW.id
    ON CONFLICT (auth_user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.capture_signup_referral() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER staff_capture_signup_referral AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.capture_signup_referral();

-- Only a genuine, owned profile INSERT can consume the captured referral.
-- Farmer subject = organisation ID, matching org_subscriptions. Other IDs are partner profile IDs.
CREATE FUNCTION staff_acquisition.attribute_new_subject() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE kind text:=TG_ARGV[0]; owner_id uuid:=NEW.user_id; subject uuid:=NEW.id;
  pending staff_acquisition.signup_referrals;
BEGIN
  IF owner_id IS NULL OR auth.uid() IS DISTINCT FROM owner_id THEN RETURN NEW; END IF;
  SELECT * INTO pending FROM staff_acquisition.signup_referrals
    WHERE auth_user_id=owner_id AND acquisition_type=kind AND consumed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE auth_user_id=owner_id)
    OR EXISTS(SELECT FROM public.platform_users WHERE user_id=owner_id)
    OR EXISTS(SELECT FROM auth.users u JOIN staff_acquisition.invitations i ON i.email=lower(u.email)
      JOIN staff_acquisition.staff_directory s ON s.id=i.staff_id
      WHERE u.id=owner_id AND s.status='invited' AND i.revoked_at IS NULL AND i.consumed_at IS NULL)
    OR NOT EXISTS(SELECT FROM auth.users WHERE id=owner_id AND deleted_at IS NULL AND email_confirmed_at IS NOT NULL
      AND NOT coalesce(is_anonymous,false) AND (banned_until IS NULL OR banned_until<=now()))
  THEN RETURN NEW; END IF;
  IF kind='farmer' THEN
    subject:=NEW.org_id;
    IF subject IS NULL OR NOT EXISTS(SELECT FROM public.organisations WHERE id=subject AND owner_user_id=owner_id)
    THEN RETURN NEW; END IF;
  END IF;
  -- Lock in the same order as staff deactivation. Revoked codes cannot be consumed.
  PERFORM 1 FROM staff_acquisition.staff_directory WHERE id=pending.staff_id AND status='active'
    AND auth_user_id IS DISTINCT FROM owner_id FOR SHARE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  PERFORM 1 FROM staff_acquisition.referral_codes WHERE staff_id=pending.staff_id
    AND code=pending.referral_code AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  INSERT INTO staff_acquisition.attributions(acquisition_type,subject_id,staff_id,referral_code)
    VALUES(kind,subject,pending.staff_id,pending.referral_code)
    ON CONFLICT (acquisition_type,subject_id) DO NOTHING;
  IF FOUND THEN
    UPDATE staff_acquisition.signup_referrals SET consumed_subject_id=subject,consumed_at=now()
      WHERE auth_user_id=owner_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.attribute_new_subject() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER staff_attribute_farmer AFTER INSERT ON public.farms
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.attribute_new_subject('farmer');
CREATE TRIGGER staff_attribute_driver AFTER INSERT ON public.delivery_drivers
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.attribute_new_subject('driver');
CREATE TRIGGER staff_attribute_vet AFTER INSERT ON public.veterinarian_profiles
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.attribute_new_subject('vet');
CREATE TRIGGER staff_attribute_supplier AFTER INSERT ON public.suppliers
FOR EACH ROW EXECUTE FUNCTION staff_acquisition.attribute_new_subject('supplier');

CREATE OR REPLACE FUNCTION public.get_my_staff_workspace() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_id uuid := auth.uid();
  staff staff_acquisition.staff_directory;
  session_key text := auth.jwt()->>'session_id';
  session_started timestamptz;
  assurance text;
  cutoff time;
  local_now timestamp := pg_catalog.timezone('Africa/Nairobi', pg_catalog.now());
  cutoff_at timestamp;
BEGIN
  IF actor_id IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false'
    OR session_key IS NULL
    OR session_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN RETURN jsonb_build_object('status','sign_in'); END IF;

  SELECT sess.created_at, sess.aal::text INTO session_started, assurance
  FROM auth.sessions AS sess JOIN auth.users AS u ON u.id = sess.user_id
  WHERE sess.id = session_key::uuid AND sess.user_id = actor_id
    AND (sess.not_after IS NULL OR sess.not_after > now())
    AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous, false)
    AND (u.banned_until IS NULL OR u.banned_until <= now())
    AND u.email_confirmed_at IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','sign_in'); END IF;

  SELECT * INTO staff FROM staff_acquisition.staff_directory
  WHERE auth_user_id = actor_id AND status = 'active';
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_authorized'); END IF;

  SELECT cutoff_nairobi INTO cutoff FROM staff_acquisition.session_settings WHERE id;
  IF cutoff IS NULL THEN RETURN jsonb_build_object('status','not_authorized'); END IF;
  cutoff_at := local_now::date + cutoff;
  IF local_now < cutoff_at THEN cutoff_at := cutoff_at - interval '1 day'; END IF;
  IF session_started < pg_catalog.timezone('Africa/Nairobi', cutoff_at)
  THEN RETURN jsonb_build_object('status','reauthenticate'); END IF;

  IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR assurance IS DISTINCT FROM 'aal2'
  THEN RETURN jsonb_build_object('status','mfa_required'); END IF;

  RETURN jsonb_build_object('status','ready','staff',jsonb_build_object(
    'staffCode', staff.staff_code, 'displayName', staff.display_name,
    'workspaceRole', staff.workspace_role,
    'referralCode',(SELECT code FROM staff_acquisition.referral_codes WHERE staff_id=staff.id AND revoked_at IS NULL),
    'acquisitionCounts',jsonb_build_object(
      'farmer',(SELECT count(*) FROM staff_acquisition.attributions WHERE staff_id=staff.id AND acquisition_type='farmer'),
      'driver',(SELECT count(*) FROM staff_acquisition.attributions WHERE staff_id=staff.id AND acquisition_type='driver'),
      'vet',(SELECT count(*) FROM staff_acquisition.attributions WHERE staff_id=staff.id AND acquisition_type='vet'),
      'supplier',(SELECT count(*) FROM staff_acquisition.attributions WHERE staff_id=staff.id AND acquisition_type='supplier'))
  ), 'expiresAt', pg_catalog.timezone('Africa/Nairobi', cutoff_at + interval '1 day'));
END;
$$;
