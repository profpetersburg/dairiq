-- Do not credit existing supplier-invited drivers when registration creates a replacement row.
ALTER TABLE staff_acquisition.signup_referrals ADD COLUMN excluded_at timestamptz;
ALTER TABLE staff_acquisition.signup_referrals ADD CONSTRAINT signup_referral_exclusion_check
  CHECK (num_nonnulls(consumed_at,excluded_at)<=1);
CREATE OR REPLACE FUNCTION staff_acquisition.attribute_new_subject() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE kind text:=TG_ARGV[0]; owner_id uuid:=NEW.user_id; subject uuid:=NEW.id;
  pending staff_acquisition.signup_referrals;
BEGIN
  IF owner_id IS NULL OR auth.uid() IS DISTINCT FROM owner_id THEN RETURN NEW; END IF;
  SELECT * INTO pending FROM staff_acquisition.signup_referrals
    WHERE auth_user_id=owner_id AND acquisition_type=kind AND consumed_at IS NULL AND excluded_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF EXISTS(SELECT FROM staff_acquisition.staff_directory WHERE auth_user_id=owner_id)
    OR EXISTS(SELECT FROM public.platform_users WHERE user_id=owner_id)
    OR EXISTS(SELECT FROM auth.users u JOIN staff_acquisition.invitations i ON i.email=lower(u.email)
      JOIN staff_acquisition.staff_directory s ON s.id=i.staff_id
      WHERE u.id=owner_id AND s.status='invited' AND i.revoked_at IS NULL AND i.consumed_at IS NULL)
    OR NOT EXISTS(SELECT FROM auth.users WHERE id=owner_id AND deleted_at IS NULL AND email_confirmed_at IS NOT NULL
      AND NOT coalesce(is_anonymous,false) AND (banned_until IS NULL OR banned_until<=now()))
  THEN RETURN NEW; END IF;
  IF kind='driver' THEN
    -- register_as_driver creates a replacement row when claiming an existing
    -- supplier invitation. Also check the Auth email rather than trusting the
    -- form's email; a pending placeholder for that person is not a new lead.
    IF NEW.onboarding_route IS DISTINCT FROM 'SELF_REGISTERED'
      OR EXISTS(SELECT FROM public.delivery_drivers d JOIN auth.users u ON u.id=owner_id
        WHERE d.user_id IS NULL AND lower(d.email)=lower(u.email) AND d.onboarding_route='SUPPLIER_INVITED')
    THEN
      UPDATE staff_acquisition.signup_referrals SET excluded_at=now() WHERE auth_user_id=owner_id;
      RETURN NEW;
    END IF;
  END IF;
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
