/*
# Two-Factor Authentication (2FA) System

## Overview
Adds application-layer 2FA (SMS OTP and Email OTP) to Dairiq. Supabase Auth handles
primary email/password authentication. After successful password login, if the user
has 2FA enabled, a short-lived challenge is created and an OTP is sent via SMS or email.
The user must verify the OTP before gaining access to protected app resources.

## Security Principles
- OTPs are generated server-side using cryptographically secure randomness (crypto.getRandomValues)
- Only SHA-256 hashes of OTPs are stored in the database — never plaintext
- OTPs expire after 10 minutes
- OTPs are single-use (verified_at is set on success, preventing reuse)
- Maximum 5 verification attempts per challenge
- Rate limiting: max 3 OTP requests per 15 minutes per account, max 5 per 15 min per IP
- Recovery codes are stored as SHA-256 hashes, single-use
- Regenerating recovery codes invalidates all previous codes
- No OTP values, passwords, or recovery code plaintext are ever logged

## New Tables

### user_2fa_settings
Stores per-user 2FA configuration. One row per user (user_id is PK).
- `user_id` (uuid, PK, FK to auth.users) — the user
- `two_factor_enabled` (boolean, default false) — whether 2FA is active
- `two_factor_method` (text: 'sms' | 'email') — preferred delivery channel
- `two_factor_enabled_at` (timestamptz) — when 2FA was enabled
- `two_factor_phone` (text) — phone number for SMS 2FA
- `two_factor_phone_verified` (boolean, default false) — whether phone was verified
- `two_factor_email` (text) — email for email 2FA (defaults to auth email)
- `two_factor_email_verified` (boolean, default false) — whether email was verified
- `recovery_codes_generated_at` (timestamptz) — when recovery codes were last generated

### two_factor_challenges
Stores OTP challenges. One active challenge per user at a time.
- `id` (uuid, PK) — challenge ID
- `user_id` (uuid, FK to auth.users) — the user
- `channel` (text: 'sms' | 'email') — delivery channel for this challenge
- `otp_hash` (text) — SHA-256 hash of the 6-digit OTP
- `expires_at` (timestamptz) — 10 minutes from creation
- `attempts` (integer, default 0) — verification attempts so far
- `max_attempts` (integer, default 5) — max allowed attempts
- `verified_at` (timestamptz, nullable) — set on successful verification (single-use)
- `created_at` (timestamptz, default now())
- `ip_address` (text, nullable) — requester IP
- `user_agent` (text, nullable) — requester user agent
- `purpose` (text: 'login' | 'enable' | 'disable' | 'change_method' | 'verify_phone' | 'verify_email') — why the OTP was sent

### two_factor_recovery_codes
Stores hashed recovery codes. 10 codes per user.
- `id` (uuid, PK)
- `user_id` (uuid, FK to auth.users)
- `code_hash` (text) — SHA-256 hash of the recovery code
- `used_at` (timestamptz, nullable) — set when used (single-use)
- `created_at` (timestamptz, default now())

### two_factor_rate_limits
Tracks OTP request counts for rate limiting. Persisted in DB (not in-memory) because
edge function instances don't share memory.
- `id` (uuid, PK)
- `user_id` (uuid, FK to auth.users, nullable) — user ID if known
- `ip_address` (text) — requester IP
- `request_count` (integer, default 0) — requests in current window
- `window_start` (timestamptz, default now()) — start of 15-min window
- `created_at` (timestamptz, default now())

### two_factor_session_verifications
Tracks which sessions have completed 2FA verification. The frontend checks this
to determine if the current session has passed the 2FA gate.
- `id` (uuid, PK)
- `user_id` (uuid, FK to auth.users)
- `session_id` (text) — Supabase session ID (from access_token jti or session token)
- `verified_at` (timestamptz, default now()) — when 2FA was completed
- `expires_at` (timestamptz) — when this verification expires (matches session expiry)
- `ip_address` (text, nullable)
- `user_agent` (text, nullable)

### two_factor_audit_log
Security audit events for 2FA-related actions. Never logs OTP values, passwords,
or recovery code plaintext.
- `id` (uuid, PK)
- `user_id` (uuid, FK to auth.users, nullable)
- `action` (text) — e.g. '2FA_ENABLED', '2FA_DISABLED', 'OTP_REQUESTED', 'OTP_VERIFIED', etc.
- `ip_address` (text, nullable)
- `user_agent` (text, nullable)
- `metadata` (jsonb, nullable) — non-sensitive context (method, channel, etc.)
- `created_at` (timestamptz, default now())

## Security (RLS)
- user_2fa_settings: only the owner can SELECT/UPDATE (no INSERT from client —
  the edge function with service_role handles INSERT)
- two_factor_challenges: no client access — only service_role
- two_factor_recovery_codes: only owner can SELECT (to check remaining count),
  no INSERT/UPDATE/DELETE from client
- two_factor_rate_limits: no client access — only service_role
- two_factor_session_verifications: only owner can SELECT (to check if verified),
  no INSERT/UPDATE/DELETE from client
- two_factor_audit_log: only owner can SELECT their own audit entries

## Helper Functions
- `hash_otp(otp text)` — returns SHA-256 hex hash of an OTP (SECURITY DEFINER, service_role only)
- `is_2fa_verified(p_user_id uuid, p_session_id text)` — checks if a session has completed 2FA
- `get_user_2fa_status(p_user_id uuid)` — returns 2FA settings for the edge function
*/

-- ============ user_2fa_settings ============
CREATE TABLE IF NOT EXISTS public.user_2fa_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  two_factor_enabled boolean NOT NULL DEFAULT false,
  two_factor_method text NOT NULL DEFAULT 'email' CHECK (two_factor_method IN ('sms', 'email')),
  two_factor_enabled_at timestamptz,
  two_factor_phone text,
  two_factor_phone_verified boolean NOT NULL DEFAULT false,
  two_factor_email text,
  two_factor_email_verified boolean NOT NULL DEFAULT false,
  recovery_codes_generated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_2fa_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_2fa_settings" ON public.user_2fa_settings;
CREATE POLICY "select_own_2fa_settings"
  ON public.user_2fa_settings FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_2fa_settings" ON public.user_2fa_settings;
CREATE POLICY "update_own_2fa_settings"
  ON public.user_2fa_settings FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============ two_factor_challenges ============
CREATE TABLE IF NOT EXISTS public.two_factor_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('sms', 'email')),
  otp_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  ip_address text,
  user_agent text,
  purpose text NOT NULL DEFAULT 'login' CHECK (purpose IN ('login', 'enable', 'disable', 'change_method', 'verify_phone', 'verify_email'))
);

CREATE INDEX IF NOT EXISTS idx_2fa_challenges_user_id ON public.two_factor_challenges(user_id);
CREATE INDEX IF NOT EXISTS idx_2fa_challenges_expires_at ON public.two_factor_challenges(expires_at);

ALTER TABLE public.two_factor_challenges ENABLE ROW LEVEL SECURITY;
-- No policies — only service_role can access

-- ============ two_factor_recovery_codes ============
CREATE TABLE IF NOT EXISTS public.two_factor_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_2fa_recovery_user_id ON public.two_factor_recovery_codes(user_id);

ALTER TABLE public.two_factor_recovery_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_recovery_codes" ON public.two_factor_recovery_codes;
CREATE POLICY "select_own_recovery_codes"
  ON public.two_factor_recovery_codes FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

-- ============ two_factor_rate_limits ============
CREATE TABLE IF NOT EXISTS public.two_factor_rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ip_address text NOT NULL,
  request_count integer NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_2fa_rate_limits_user_id ON public.two_factor_rate_limits(user_id);
CREATE INDEX IF NOT EXISTS idx_2fa_rate_limits_ip ON public.two_factor_rate_limits(ip_address);

ALTER TABLE public.two_factor_rate_limits ENABLE ROW LEVEL SECURITY;
-- No policies — only service_role can access

-- ============ two_factor_session_verifications ============
CREATE TABLE IF NOT EXISTS public.two_factor_session_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ip_address text,
  user_agent text
);

CREATE INDEX IF NOT EXISTS idx_2fa_session_verif_user ON public.two_factor_session_verifications(user_id);
CREATE INDEX IF NOT EXISTS idx_2fa_session_verif_session ON public.two_factor_session_verifications(session_id);

ALTER TABLE public.two_factor_session_verifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_session_verifications" ON public.two_factor_session_verifications;
CREATE POLICY "select_own_session_verifications"
  ON public.two_factor_session_verifications FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

-- ============ two_factor_audit_log ============
CREATE TABLE IF NOT EXISTS public.two_factor_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL,
  ip_address text,
  user_agent text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_2fa_audit_user_id ON public.two_factor_audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_2fa_audit_created_at ON public.two_factor_audit_log(created_at);

ALTER TABLE public.two_factor_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_2fa_audit" ON public.two_factor_audit_log;
CREATE POLICY "select_own_2fa_audit"
  ON public.two_factor_audit_log FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

-- ============ Helper: hash_otp ============
-- SHA-256 hash function for OTPs and recovery codes. SECURITY DEFINER so the
-- edge function (service_role) can call it. Not callable by anon/authenticated.
CREATE OR REPLACE FUNCTION public.hash_otp(p_otp text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  RETURN encode(digest(p_otp, 'sha256'), 'hex');
END;
$function$;

GRANT EXECUTE ON FUNCTION public.hash_otp(text) TO service_role;

-- ============ Helper: is_2fa_verified ============
-- Checks if a given session has completed 2FA verification.
-- Callable by authenticated users (to check their own session).
CREATE OR REPLACE FUNCTION public.is_2fa_verified(p_session_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_user_id uuid;
  v_count integer;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.two_factor_session_verifications
  WHERE user_id = v_user_id
    AND session_id = p_session_id
    AND verified_at IS NOT NULL
    AND expires_at > now();

  RETURN v_count > 0;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.is_2fa_verified(text) TO authenticated;

-- ============ Helper: get_user_2fa_status ============
-- Returns the user's 2FA settings. Only callable by service_role.
CREATE OR REPLACE FUNCTION public.get_user_2fa_status(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_settings RECORD;
BEGIN
  SELECT * INTO v_settings FROM public.user_2fa_settings WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('two_factor_enabled', false, 'two_factor_method', null, 'two_factor_phone', null, 'two_factor_phone_verified', false, 'two_factor_email', null, 'two_factor_email_verified', false);
  END IF;
  RETURN jsonb_build_object(
    'two_factor_enabled', v_settings.two_factor_enabled,
    'two_factor_method', v_settings.two_factor_method,
    'two_factor_phone', v_settings.two_factor_phone,
    'two_factor_phone_verified', v_settings.two_factor_phone_verified,
    'two_factor_email', v_settings.two_factor_email,
    'two_factor_email_verified', v_settings.two_factor_email_verified
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_user_2fa_status(uuid) TO service_role;

-- ============ Helper: count_recovery_codes ============
-- Returns count of unused recovery codes for the user.
CREATE OR REPLACE FUNCTION public.count_recovery_codes(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.two_factor_recovery_codes
  WHERE user_id = p_user_id AND used_at IS NULL;
  RETURN v_count;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.count_recovery_codes(uuid) TO authenticated;

-- ============ updated_at trigger for user_2fa_settings ============
CREATE OR REPLACE FUNCTION public.update_2fa_settings_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_2fa_settings_updated_at ON public.user_2fa_settings;
CREATE TRIGGER trg_2fa_settings_updated_at BEFORE UPDATE ON public.user_2fa_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_2fa_settings_updated_at();
