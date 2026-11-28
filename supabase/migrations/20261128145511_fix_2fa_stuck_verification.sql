/*
# Fix 2FA verification stuck after token refresh

## Problem
Two overloads of `is_2fa_verified` exist in the database:
1. `is_2fa_verified(p_session_id text)` — original, exact session_id match only, no fallback.
2. `is_2fa_verified(p_session_id text, p_user_id uuid DEFAULT NULL)` — fixed version with
   jti-rotation fallback (if exact match fails, checks for any unexpired verification).

The frontend calls `supabase.rpc('is_2fa_verified', { p_session_id: sessionId })`.
Supabase's PostgREST RPC resolver picks the single-arg overload (1) because it matches
the call signature exactly. That version has no fallback, so when Supabase refreshes
the JWT (rotating the jti), the session_id no longer matches and verification returns
false forever — the user is stuck on the 2FA page even after entering a correct code.

## Fix
Drop the old single-arg overload `is_2fa_verified(p_session_id text)` so only the
two-arg version with the DEFAULT NULL parameter remains. PostgREST will then resolve
the RPC call to that version, which includes the fallback for jti rotation.

## Security
No security changes — the remaining function is already SECURITY DEFINER with
search_path = public. Its grants remain unchanged.
*/

DROP FUNCTION IF EXISTS public.is_2fa_verified(p_session_id text);
