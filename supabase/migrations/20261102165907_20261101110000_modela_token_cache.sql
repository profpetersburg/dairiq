/*
# Modela token cache table
Stores the Modela API access token between requests so we don't authenticate on
every call. A singleton row keyed by a boolean PK. Only the edge function
(service_role) reads and writes it.
*/
CREATE TABLE IF NOT EXISTS public.modela_token_cache (
  id boolean PRIMARY KEY DEFAULT true,
  token text NOT NULL,
  expires_at timestamptz NOT NULL,
  CONSTRAINT modela_token_cache_singleton CHECK (id)
);

ALTER TABLE public.modela_token_cache ENABLE ROW LEVEL SECURITY;

-- No client policy: deny-by-default. Only service_role (which bypasses RLS) can access.
DROP POLICY IF EXISTS "modela_token_cache_select" ON public.modela_token_cache;
CREATE POLICY "modela_token_cache_select" ON public.modela_token_cache FOR SELECT
  TO authenticated USING (false);
DROP POLICY IF EXISTS "modela_token_cache_insert" ON public.modela_token_cache;
CREATE POLICY "modela_token_cache_insert" ON public.modela_token_cache FOR INSERT
  TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "modela_token_cache_update" ON public.modela_token_cache;
CREATE POLICY "modela_token_cache_update" ON public.modela_token_cache FOR UPDATE
  TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "modela_token_cache_delete" ON public.modela_token_cache;
CREATE POLICY "modela_token_cache_delete" ON public.modela_token_cache FOR DELETE
  TO authenticated USING (false);

REVOKE ALL ON public.modela_token_cache FROM authenticated, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.modela_token_cache TO service_role;
