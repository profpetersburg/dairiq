-- The marketplace notification outbox is drained by the marketplace-notifications
-- edge function. pg_cron is already present; pg_net gives it the ability to make the
-- outbound HTTP call. Both live outside the public schema and expose nothing to the API.
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
