-- Reuse a real, server-bound platform OTP verification for Super Admin staff
-- management. Ordinary staff access and native AAL2 remain unchanged.
CREATE TABLE staff_acquisition.platform_admin_otp_bindings (
  challenge_id uuid PRIMARY KEY REFERENCES public.two_factor_challenges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES auth.sessions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE staff_acquisition.platform_admin_session_proofs (
  session_id uuid PRIMARY KEY REFERENCES auth.sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  challenge_id uuid NOT NULL,
  verification_id uuid NOT NULL REFERENCES public.two_factor_session_verifications(id) ON DELETE CASCADE,
  verified_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > verified_at)
);
ALTER TABLE staff_acquisition.platform_admin_otp_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.platform_admin_session_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_acquisition.platform_admin_otp_bindings,staff_acquisition.platform_admin_session_proofs FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION staff_acquisition.valid_platform_admin_session(p_user uuid,p_session uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
    JOIN public.platform_users p ON p.user_id=u.id AND p.platform_role='SUPER_ADMIN'
    WHERE s.id=p_session AND s.user_id=p_user AND s.created_at IS NOT NULL
      AND (s.not_after IS NULL OR s.not_after>now())
      AND u.deleted_at IS NULL AND u.email_confirmed_at IS NOT NULL
      AND NOT coalesce(u.is_anonymous,false) AND (u.banned_until IS NULL OR u.banned_until<=now())
  );
$$;
REVOKE ALL ON FUNCTION staff_acquisition.valid_platform_admin_session(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Only the Edge Function's service client can bind a newly issued challenge
-- after getUser has verified the bearer and its actual session_id.
CREATE FUNCTION public.staff_admin_bind_platform_challenge(p_challenge uuid,p_actor uuid,p_session uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING ERRCODE='42501';
  END IF;
  IF NOT staff_acquisition.valid_platform_admin_session(p_actor,p_session)
    OR NOT EXISTS (SELECT 1 FROM public.two_factor_challenges c JOIN auth.sessions s ON s.id=p_session
      WHERE c.id=p_challenge AND c.user_id=p_actor AND c.purpose='login' AND c.verified_at IS NULL
      AND c.created_at>=s.created_at AND c.expires_at>now())
  THEN RETURN false; END IF;
  INSERT INTO staff_acquisition.platform_admin_otp_bindings(challenge_id,user_id,session_id)
  VALUES(p_challenge,p_actor,p_session) ON CONFLICT(challenge_id) DO NOTHING;
  RETURN EXISTS(SELECT 1 FROM staff_acquisition.platform_admin_otp_bindings
    WHERE challenge_id=p_challenge AND user_id=p_actor AND session_id=p_session);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_bind_platform_challenge(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_bind_platform_challenge(uuid,uuid,uuid) TO service_role;

-- Consume the OTP atomically. The verified bearer, not a client-chosen session
-- identifier, determines the private proof and the ordinary platform verification.
CREATE FUNCTION public.staff_admin_verify_platform_challenge(
  p_challenge uuid,p_actor uuid,p_session uuid,p_otp_hash text,
  p_token_expires timestamptz,p_legacy_session_key text,p_ip text,p_agent text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  c public.two_factor_challenges;
  checked_at timestamptz := pg_catalog.now();
  proof_expires timestamptz;
  verification uuid;
BEGIN
  IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING ERRCODE='42501';
  END IF;
  IF NOT staff_acquisition.valid_platform_admin_session(p_actor,p_session)
    OR p_token_expires IS NULL OR p_token_expires<=checked_at
    OR p_legacy_session_key IS NULL OR length(p_legacy_session_key) NOT BETWEEN 1 AND 256
  THEN RETURN jsonb_build_object('ok',false,'reason','binding'); END IF;
  SELECT ch.* INTO c FROM public.two_factor_challenges ch
    JOIN staff_acquisition.platform_admin_otp_bindings b ON b.challenge_id=ch.id
    WHERE ch.id=p_challenge AND ch.user_id=p_actor AND ch.purpose='login'
      AND b.user_id=p_actor AND b.session_id=p_session FOR UPDATE OF ch;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','binding'); END IF;
  IF c.verified_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'reason','used'); END IF;
  IF c.expires_at<=checked_at THEN RETURN jsonb_build_object('ok',false,'reason','expired'); END IF;
  IF c.attempts>=c.max_attempts THEN RETURN jsonb_build_object('ok',false,'reason','too_many'); END IF;
  UPDATE public.two_factor_challenges SET attempts=c.attempts+1 WHERE id=c.id;
  IF p_otp_hash IS NULL OR p_otp_hash IS DISTINCT FROM c.otp_hash THEN
    RETURN jsonb_build_object('ok',false,'reason','invalid','remainingAttempts',c.max_attempts-c.attempts-1);
  END IF;
  SELECT least(p_token_expires,checked_at+interval '1 hour',coalesce(s.not_after,'infinity'::timestamptz))
    INTO proof_expires FROM auth.sessions s WHERE s.id=p_session AND s.user_id=p_actor;
  IF proof_expires IS NULL OR proof_expires<=checked_at THEN
    RETURN jsonb_build_object('ok',false,'reason','binding');
  END IF;
  UPDATE public.two_factor_challenges SET verified_at=checked_at WHERE id=c.id;
  INSERT INTO public.two_factor_session_verifications(user_id,session_id,verified_at,expires_at,ip_address,user_agent)
    VALUES(p_actor,p_legacy_session_key,checked_at,proof_expires,p_ip,p_agent) RETURNING id INTO verification;
  INSERT INTO staff_acquisition.platform_admin_session_proofs(session_id,user_id,challenge_id,verification_id,verified_at,expires_at)
    VALUES(p_session,p_actor,c.id,verification,checked_at,proof_expires)
    ON CONFLICT(session_id) DO UPDATE SET challenge_id=excluded.challenge_id,verification_id=excluded.verification_id,verified_at=excluded.verified_at,expires_at=excluded.expires_at
    WHERE staff_acquisition.platform_admin_session_proofs.user_id=excluded.user_id;
  RETURN jsonb_build_object('ok',true,'expiresAt',proof_expires);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_admin_verify_platform_challenge(uuid,uuid,uuid,text,timestamptz,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_admin_verify_platform_challenge(uuid,uuid,uuid,text,timestamptz,text,text,text) TO service_role;

-- This alternate proof is only for the existing platform Super Admin, and
-- expires no later than the original platform verification and real session.
CREATE OR REPLACE FUNCTION staff_acquisition.require_staff_admin()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  actor uuid := auth.uid();
  sid text := auth.jwt()->>'session_id';
BEGIN
  IF actor IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR sid IS NULL OR sid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR NOT public.is_super_admin()
  THEN RAISE EXCEPTION 'Verified Super Admin session required' USING ERRCODE='42501'; END IF;
  IF NOT staff_acquisition.valid_platform_admin_session(actor,sid::uuid)
  THEN RAISE EXCEPTION 'Verified Super Admin session required' USING ERRCODE='42501'; END IF;
  IF EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id=sid::uuid AND s.user_id=actor AND s.aal::text='aal2'
    AND auth.jwt()->>'aal'='aal2') THEN RETURN actor; END IF;
  IF EXISTS (SELECT 1 FROM staff_acquisition.platform_admin_session_proofs p
    JOIN auth.sessions s ON s.id=p.session_id AND s.user_id=p.user_id
    JOIN public.two_factor_session_verifications v ON v.id=p.verification_id AND v.user_id=p.user_id AND v.expires_at>now()
    WHERE p.session_id=sid::uuid AND p.user_id=actor AND p.expires_at>now()
      AND p.verified_at>=s.created_at) THEN RETURN actor; END IF;
  RAISE EXCEPTION 'Verified Super Admin session required' USING ERRCODE='42501';
END;
$$;
