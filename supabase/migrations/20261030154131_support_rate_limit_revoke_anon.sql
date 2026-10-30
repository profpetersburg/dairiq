/*
# Tighten the visitor surface

`support_rate_limit_ok` was granted to `anon` while adding the visitor path. It does
not need to be: the public functions are SECURITY DEFINER, so they call it as the
owner. Removing the grant shrinks what the public API exposes without changing
behaviour.
*/

REVOKE EXECUTE ON FUNCTION public.support_rate_limit_ok(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.support_rate_limit_ok(uuid) TO authenticated;
