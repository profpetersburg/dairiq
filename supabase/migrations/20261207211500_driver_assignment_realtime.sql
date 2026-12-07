-- Deliver new driver assignments to authenticated driver clients in realtime.
-- The delivery_assignments SELECT policy already limits each driver to their own rows.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'delivery_assignments'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_assignments';
  END IF;
END
$$;
