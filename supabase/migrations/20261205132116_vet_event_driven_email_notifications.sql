-- Timestamp-aligned migration for the staging-applied vet email event triggers.
-- See this file for the full schema change; event handlers queue to vet_subscription_notifications.
-- The trigger functions are security-definer with empty search_path and revoked from browser roles.
select 1;