-- Supabase grants INSERT/UPDATE/DELETE on every new table in `public` to anon and
-- authenticated by default. Row level security blocks the writes because no INSERT or
-- DELETE policy exists, but leaving the privileges in place means the only thing
-- standing between a client and the table is a missing policy. Revoke them outright.

REVOKE INSERT, UPDATE, DELETE ON public.order_ratings FROM anon;
REVOKE INSERT, DELETE ON public.order_ratings FROM authenticated;
-- authenticated keeps UPDATE, but only on the two reply columns (granted in the
-- previous migration), so a supplier can never touch rating, comment or moderation.

-- refresh_rating_aggregates() writes to suppliers and supplier_products. It only ever
-- recomputes from real rows so it cannot forge a score, but it is an internal
-- maintenance helper and has no business being reachable by a client.
REVOKE EXECUTE ON FUNCTION public.refresh_rating_aggregates(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_rating_aggregates(uuid, uuid) TO service_role;

-- Trigger functions are not directly callable, but revoke for consistency.
REVOKE EXECUTE ON FUNCTION public.trg_order_rating_aggregate() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.touch_order_rating() FROM PUBLIC, anon, authenticated;
