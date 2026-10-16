/*
# Fix hash_otp function search_path

The pgcrypto extension is installed in the `extensions` schema, not `public`.
The hash_otp function had `SET search_path = public` which meant `digest()`
could not be found. This migration updates the function to include
`extensions` in its search_path so `digest()` resolves correctly.
*/

CREATE OR REPLACE FUNCTION public.hash_otp(p_otp text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
BEGIN
  RETURN encode(digest(p_otp, 'sha256'), 'hex');
END;
$function$;

GRANT EXECUTE ON FUNCTION public.hash_otp(text) TO service_role;
